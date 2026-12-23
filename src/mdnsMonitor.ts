/**
 * @file src/mdnsMonitor.ts
 * @description Standalone Shelly mDNS discovery monitor.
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

import { parseArgs } from 'node:util';

import { CYAN, hk, LogLevel, nf, zb } from 'matterbridge/logger';
import { getErrorMessage } from 'matterbridge/utils';

import { MdnsScanner } from './mdnsScanner.js';

/** Default automatic shutdown timeout in ms (10 minutes). */
export const MDNS_MONITOR_DEFAULT_TIMEOUT_MS = 600000;

// Node.js limits a timer delay to a signed 32-bit millisecond value.
const MAX_TIMEOUT_SECONDS = 2_147_483_647 / 1000;

/** The help text of the `shelly-mdns` bin. */
export const MDNS_MONITOR_HELP = `Usage: shelly-mdns [options]

Listens for the mDNS messages of the Shelly devices and logs every device discovered with its generation, host and port.
With --query it also queries the network (_http._tcp, _shelly._tcp) every 60 seconds.
On shutdown it logs the list of the discovered devices. Stop it with Ctrl+C.

Options:
  --interface <name>      Network interface name to join on (default: all interfaces)
  --ipv6                  Use IPv6 (ff02::fb) instead of IPv4 (224.0.0.251); requires --interface
  --query                 Send the mDNS queries for the Shelly devices (default: only listen to the spontaneous mDNS messages)
  --filter <id>           Shelly device ID to log; repeatable or comma-separated, case-insensitive (default: all devices)
  --timeout <seconds>     Automatic shutdown after 0 to ${MAX_TIMEOUT_SECONDS} seconds (default: ${MDNS_MONITOR_DEFAULT_TIMEOUT_MS / 1000}s, 0 disables it)
  --no-timeout            Disable the automatic timeout
  -d, --debug             Log at debug level
  -v, --verbose           Log at debug level and log every mDNS query and response
  -s, --silent            Log only notices, warnings and errors
  -h, --help              Show this help

Examples:
  shelly-mdns --interface eth0
  shelly-mdns --interface eth0 --ipv6
  shelly-mdns --interface eth0 --query
  shelly-mdns --filter shelly1pmg4-A085E3BD0544 --no-timeout
`;

/**
 * Prints a command line error and sets exit code 2.
 *
 * @param {string} message - The error message.
 * @returns {undefined} Nothing, so callers can return early.
 */
function commandLineError(message: string): undefined {
  // oxlint-disable-next-line eslint/no-console
  console.error(`shelly-mdns: ${message}\nRun shelly-mdns --help to see the options.`);
  process.exitCode = 2;
}

/**
 * Runs the Shelly mDNS monitor from a terminal until SIGINT, SIGTERM or timeout.
 * It is the `shelly-mdns` bin: see {@link MDNS_MONITOR_HELP} for the options.
 *
 * @param {string[]} argv - The arguments after the script name.
 * @returns {MdnsScanner | undefined} The running scanner, or undefined after `--help` or a command line error.
 */
export function runMdnsMonitor(argv: string[]): MdnsScanner | undefined {
  const config = {
    args: argv,
    options: {
      'interface': { type: 'string' },
      'ipv6': { type: 'boolean' },
      'query': { type: 'boolean' },
      'filter': { type: 'string', multiple: true },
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
    console.log(MDNS_MONITOR_HELP);
    return undefined;
  }

  if (values.interface?.trim() === '') {
    return commandLineError(`invalid --interface ${values.interface}`);
  }

  if (values.ipv6 === true && values.interface === undefined) {
    return commandLineError('--ipv6 requires --interface');
  }

  const timeout = values.timeout === undefined ? undefined : Number(values.timeout);
  if (timeout !== undefined && (values.timeout === '' || !Number.isFinite(timeout) || timeout < 0 || timeout > MAX_TIMEOUT_SECONDS)) {
    return commandLineError(`invalid --timeout ${values.timeout} (expected 0 to ${MAX_TIMEOUT_SECONDS} seconds)`);
  }

  const logLevel = values.debug === true || values.verbose === true ? LogLevel.DEBUG : values.silent === true ? LogLevel.NOTICE : LogLevel.INFO;
  const scanner = new MdnsScanner(logLevel);
  scanner.sendQueries = values.query === true;

  const filters = (values.filter ?? [])
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0);

  scanner.on('discovered', ({ id, host, port, gen }) => {
    if (filters.length > 0 && !filters.includes(id.toLowerCase())) return;
    scanner.log.info(`Discovered shelly gen: ${CYAN}${gen}${nf} id: ${hk}${id}${nf} host: ${zb}${host}${nf} port: ${zb}${port}${nf}`);
  });

  const timeoutMs = values['no-timeout'] === true ? 0 : timeout === undefined ? MDNS_MONITOR_DEFAULT_TIMEOUT_MS : timeout * 1000;
  let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
  const shutdown = (): void => {
    if (timeoutTimer) {
      clearTimeout(timeoutTimer);
      timeoutTimer = undefined;
    }
    process.removeListener('SIGINT', shutdown);
    process.removeListener('SIGTERM', shutdown);
    if (scanner.isScanning) scanner.stop();
  };
  if (timeoutMs > 0) {
    timeoutTimer = setTimeout(shutdown, timeoutMs).unref();
  }

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);

  // The monitor never saves the responses: --verbose only logs the mDNS messages of the Shelly devices.
  scanner.start(0, 0, values.interface, values.ipv6 === true ? 'udp6' : 'udp4', values.verbose === true, false);
  return scanner;
}
