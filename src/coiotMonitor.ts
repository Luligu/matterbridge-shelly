/**
 * @file src/coiotMonitor.ts
 * @description Standalone Shelly CoIoT traffic monitor.
 * @author Luca Liguori
 * @created 2026-12-01
 * @version 1.0.0
 * @license Apache-2.0
 *
 * Copyright 2026 Luca Liguori.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import { inspect, parseArgs } from 'node:util';

import {
  type CoapMessage,
  CoapMonitor,
  COAP_MONITOR_DEFAULT_REQUEST_INTERVAL_MS,
  COAP_MONITOR_REQUEST_PATHS,
  COAP_MULTICAST_IPV4_ADDRESS,
  COAP_MULTICAST_PORT,
  COAP_OPTION_URI_PATH,
  COIOT_OPTION_DEVID,
  COIOT_OPTION_SERIAL,
  COIOT_OPTION_VALIDITY,
} from 'matterbridge/dgram';
import { LogLevel } from 'matterbridge/logger';
import { getErrorMessage } from 'matterbridge/utils';

/** Default automatic shutdown timeout in ms (10 minutes). */
export const COIOT_MONITOR_DEFAULT_TIMEOUT_MS = 600000;

// Node.js limits a timer delay to a signed 32-bit millisecond value.
const MAX_TIMEOUT_SECONDS = 2_147_483_647 / 1000;

/** The help text of the `shelly-coiot` bin. */
export const COIOT_MONITOR_HELP = `Usage: shelly-coiot [options]

Listens for Shelly Gen 1 CoIoT (CoAP) messages on ${COAP_MULTICAST_IPV4_ADDRESS}:${COAP_MULTICAST_PORT} and logs decoded packets and payloads.
Stop it with Ctrl+C.

Options:
  --interface <name>      Network interface name to join on (default: all interfaces)
  --filter <id>           Shelly device ID, MAC, or CoIoT ID; repeatable or comma-separated (default: all devices)
  --request [seconds]     Send multicast requests to ${COAP_MONITOR_REQUEST_PATHS.map((path) => `/${path.join('/')}`).join(' and ')} every <seconds>, 0 sends once on ready (default: ${COAP_MONITOR_DEFAULT_REQUEST_INTERVAL_MS / 1000}s when omitted)
  --timeout <seconds>     Automatic shutdown after 0 to ${MAX_TIMEOUT_SECONDS} seconds (default: ${COIOT_MONITOR_DEFAULT_TIMEOUT_MS / 1000}s, 0 disables it)
  --no-timeout            Disable the automatic timeout
  -d, --debug             Log at debug level
  -v, --verbose           Log at debug level with network interfaces and full payload inspection
  -s, --silent            Log only notices, warnings and errors
  -h, --help              Show this help

Examples:
  shelly-coiot --interface eth0
  shelly-coiot --request 30
  shelly-coiot --filter shellydimmer2-98CDAC0D01BB --no-timeout
`;

/**
 * Prints a command line error and sets exit code 2.
 *
 * @param {string} message - The error message.
 * @returns {undefined} Nothing, so callers can return early.
 */
function commandLineError(message: string): undefined {
  // oxlint-disable-next-line eslint/no-console
  console.error(`shelly-coiot: ${message}\nRun shelly-coiot --help to see the options.`);
  process.exitCode = 2;
}

/**
 * Formats the Shelly CoIoT options (device ID, validity and serial) of a CoAP packet.
 * Shelly Gen 1 firmware sends the numeric options in little-endian byte order, as decoded by CoiotServer.
 *
 * @param {CoapMessage['options']} options - The decoded CoAP options.
 * @returns {string} The decoded Shelly options, or an empty string when the packet carries none.
 */
export function formatShellyOptions(options: CoapMessage['options']): string {
  const parts: string[] = [];
  for (const { number, value } of options) {
    if (number === COIOT_OPTION_DEVID) {
      const [model, mac, protocol] = value.toString().split('#');
      parts.push(`model ${model}`, `mac ${mac ?? 'unknown'}`, `protocol ${protocol ?? 'unknown'}`);
    } else if (number === COIOT_OPTION_VALIDITY) {
      if (value.length !== 2) {
        parts.push(`validity 0x${value.toString('hex')}`);
        continue;
      }
      const validity = value.readUInt16LE();
      // oxlint-disable-next-line no-bitwise
      const validFor = (validity & 1) === 0 ? Math.floor(validity / 10) : validity * 4;
      parts.push(`valid for ${validFor}s`);
    } else if (number === COIOT_OPTION_SERIAL) {
      parts.push(value.length === 2 ? `serial ${value.readUInt16LE()}` : `serial 0x${value.toString('hex')}`);
    }
  }
  return parts.join(', ');
}

/**
 * Runs the Shelly CoIoT monitor until SIGINT, SIGTERM or timeout.
 *
 * @param {string[]} argv - The arguments after the script name.
 * @returns {CoapMonitor | undefined} The running monitor, or undefined after help or a command line error.
 */
export function runCoiotMonitor(argv: string[]): CoapMonitor | undefined {
  // parseArgs() has no options with an optional value: extract the seconds of --request first
  const args: string[] = [];
  let requestSeconds: string | undefined;
  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (arg.startsWith('--request=')) requestSeconds = arg.slice('--request='.length);
    else if (arg === '--request' && index + 1 < argv.length && !argv[index + 1].startsWith('-')) requestSeconds = argv[++index];
    args.push(arg.startsWith('--request=') ? '--request' : arg);
  }
  const config = {
    args,
    options: {
      'interface': { type: 'string' },
      'filter': { type: 'string', multiple: true },
      'request': { type: 'boolean' },
      'timeout': { type: 'string' },
      'no-timeout': { type: 'boolean' },
      'debug': { type: 'boolean', short: 'd' },
      'verbose': { type: 'boolean', short: 'v' },
      'silent': { type: 'boolean', short: 's' },
      'help': { type: 'boolean', short: 'h' },
    },
  } as const;

  let values: ReturnType<typeof parseArgs<typeof config>>['values'];
  try {
    ({ values } = parseArgs(config));
  } catch (error) {
    return commandLineError(getErrorMessage(error));
  }

  if (values.help) {
    // oxlint-disable-next-line eslint/no-console
    console.log(COIOT_MONITOR_HELP);
    return undefined;
  }

  const requestInterval = requestSeconds === undefined ? undefined : Number(requestSeconds);
  if (requestInterval !== undefined && (!requestSeconds?.trim() || !Number.isFinite(requestInterval) || requestInterval < 0 || requestInterval > MAX_TIMEOUT_SECONDS)) {
    return commandLineError(`invalid --request ${requestSeconds} (expected 0 to ${MAX_TIMEOUT_SECONDS} seconds)`);
  }
  const timeout = values.timeout === undefined ? undefined : Number(values.timeout);
  if (timeout !== undefined && (!values.timeout?.trim() || !Number.isFinite(timeout) || timeout < 0 || timeout > MAX_TIMEOUT_SECONDS)) {
    return commandLineError(`invalid --timeout ${values.timeout} (expected 0 to ${MAX_TIMEOUT_SECONDS} seconds)`);
  }

  const monitor = new CoapMonitor({
    interfaceName: values.interface,
    enableIpv6: false,
    request: values.request === true,
    requestIntervalMs: requestInterval === undefined ? undefined : requestInterval * 1000,
    timeoutMs: values['no-timeout'] === true ? 0 : timeout === undefined ? COIOT_MONITOR_DEFAULT_TIMEOUT_MS : timeout * 1000,
    verbose: values.verbose === true,
  });
  // v8 ignore next - IPv4 is always enabled
  if (!monitor.sockets.ipv4) return undefined;
  const socket = monitor.sockets.ipv4;
  monitor.setLogLevel(values.debug === true || values.verbose === true ? LogLevel.DEBUG : values.silent === true ? LogLevel.NOTICE : LogLevel.INFO);
  const filters = new Set(
    (values.filter ?? [])
      .flatMap((entry) => entry.split(','))
      .map((entry) => entry.trim().toUpperCase())
      .filter((entry) => entry.length > 0)
      .map((entry) => (entry.startsWith('SHELLY') ? entry.slice(entry.lastIndexOf('-') + 1) : entry)),
  );
  const inspectOptions = { colors: true, depth: 10, breakLength: values.verbose === true ? 1 : 80 };
  socket.onMessage = (packet, remote): void => {
    const source = `${remote.address}:${remote.port}`;
    let message;
    try {
      message = socket.decodeCoapMessage(packet);
      if (message.version !== 1 || message.tokenLength > 8) throw new Error('Invalid CoAP version or token length');
    } catch (error) {
      socket.log.warn(`Invalid CoAP packet from ${source}: ${getErrorMessage(error)}`);
      return;
    }

    const deviceId = message.options.find((option) => option.number === COIOT_OPTION_DEVID)?.value.toString();
    const deviceMac = deviceId?.split('#')[1];
    if (filters.size && !filters.has(deviceId?.toUpperCase() ?? '') && !filters.has(deviceMac?.toUpperCase() ?? '')) return;

    const path = message.options
      .filter((option) => option.number === COAP_OPTION_URI_PATH)
      .map((option) => option.value.toString())
      .join('/');
    const shellyOptions = formatShellyOptions(message.options);
    const description = `CoIoT ${socket.coapCodeToString(message.code)}${path ? ` /${path}` : ''} from ${deviceId ? `${deviceId} at ` : ''}${source}${shellyOptions ? ` (${shellyOptions})` : ''}`;
    socket.log.debug(`CoAP ${socket.coapTypeToString(message.type)} message ${message.messageId}, options ${inspect(message.options, inspectOptions)}`);
    const text = message.payload?.toString();
    let payload: unknown = text;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        // CoAP packets can carry text as well as CoIoT JSON.
      }
    }
    socket.log.info(text ? `${description}:\n${inspect(payload, inspectOptions)}` : description);
  };

  const shutdown = (): void => monitor.stop();
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  socket.once('close', () => {
    monitor.stop();
    process.removeListener('SIGINT', shutdown);
    process.removeListener('SIGTERM', shutdown);
  });

  const onError = (error: unknown): void => {
    socket.log.error(`CoIoT monitor error: ${getErrorMessage(error)}`);
    process.exitCode = 1;
    shutdown();
  };
  socket.on('error', onError);
  // Registered before CoapMonitor.start(), so it runs before the monitor sends any request.
  socket.once('ready', () => {
    if (socket.joinedInterfacesAddress.length === 0) {
      if (values.interface !== undefined) {
        onError(new Error(`Unable to join CoAP multicast group ${COAP_MULTICAST_IPV4_ADDRESS} on ${values.interface}`));
        return;
      }
      socket.log.warn(`Unable to join CoAP multicast group ${COAP_MULTICAST_IPV4_ADDRESS}. Listening for unicast packets.`);
    }
    socket.log.info(`CoIoT monitor listening on UDP port ${COAP_MULTICAST_PORT} for CoIoT messages on ${COAP_MULTICAST_IPV4_ADDRESS}`);
  });

  try {
    monitor.start();
  } catch (error) {
    onError(error);
  }
  return monitor;
}
