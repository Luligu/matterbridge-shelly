/**
 * @file src/lnmMonitor.ts
 * @description Standalone Shelly LNM multicast traffic monitor.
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

import { isIPv4 } from 'node:net';
import { inspect, parseArgs } from 'node:util';

import { LogLevel } from 'matterbridge/logger';
import { getErrorMessage } from 'matterbridge/utils';

import { LnmServer } from './lnmServer.js';
import { LNM_MULTICAST_ADDRESS, LNM_MULTICAST_PORT } from './lnmTypes.js';

/** Default automatic shutdown timeout in ms (10 minutes). */
export const LNM_MONITOR_DEFAULT_TIMEOUT_MS = 600000;

// Node.js limits a timer delay to a signed 32-bit millisecond value.
const MAX_TIMEOUT_SECONDS = 2_147_483_647 / 1000;

/** The help text of the `shelly-lnm` bin. */
export const LNM_MONITOR_HELP = `Usage: shelly-lnm [options]

Listens for Shelly Local Network Messaging (LNM) UDP multicast messages and logs decoded status and event payloads.
Stop it with Ctrl+C.

Options:
  --address <address>     IPv4 multicast group address (default: ${LNM_MULTICAST_ADDRESS})
  --port <port>           UDP multicast port in 1..65535 (default: ${LNM_MULTICAST_PORT})
  --interface <name>      Network interface name to join on (default: all interfaces)
  --filter <id>           Raw Shelly device ID to accept; repeatable or comma-separated (default: all devices)
  --timeout <seconds>     Automatic shutdown after 0 to ${MAX_TIMEOUT_SECONDS} seconds (default: ${LNM_MONITOR_DEFAULT_TIMEOUT_MS / 1000}s, 0 disables it)
  --no-timeout            Disable the automatic timeout
  -d, --debug             Log at debug level
  -v, --verbose           Log at debug level with full payload inspection
  -s, --silent            Log only notices, warnings and errors
  -h, --help              Show this help

Examples:
  shelly-lnm --interface eth0
  shelly-lnm --address 239.255.0.1 --port 3333
  shelly-lnm --filter shelly1pmg4-a085e3bd0544 --no-timeout
`;

/**
 * Prints a command line error and sets exit code 2.
 *
 * @param {string} message - The error message.
 * @returns {undefined} Nothing, so callers can return early.
 */
function commandLineError(message: string): undefined {
  // oxlint-disable-next-line eslint/no-console
  console.error(`shelly-lnm: ${message}\nRun shelly-lnm --help to see the options.`);
  process.exitCode = 2;
}

/**
 * Checks whether an address is a valid IPv4 multicast address (224.0.0.0/4).
 *
 * @param {string} address - The IPv4 address string.
 * @returns {boolean} True if the address is a valid IPv4 multicast address.
 */
function isMulticastIpv4(address: string): boolean {
  if (!isIPv4(address)) return false;
  const firstOctet = Number(address.split('.')[0]);
  return firstOctet >= 224 && firstOctet <= 239;
}

/**
 * Runs the Shelly LNM monitor from a terminal until SIGINT, SIGTERM or timeout.
 * It is the `shelly-lnm` bin: see {@link LNM_MONITOR_HELP} for the options.
 *
 * @param {string[]} argv - The arguments after the script name.
 * @returns {LnmServer | undefined} The running monitor, or undefined after `--help` or a command line error.
 */
export function runLnmMonitor(argv: string[]): LnmServer | undefined {
  const config = {
    args: argv,
    options: {
      'address': { type: 'string' },
      'port': { type: 'string' },
      'interface': { type: 'string' },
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
    console.log(LNM_MONITOR_HELP);
    return undefined;
  }

  if (values.address !== undefined && !isMulticastIpv4(values.address)) {
    return commandLineError(`invalid --address ${values.address}`);
  }

  const port = values.port === undefined ? undefined : Number(values.port);
  if (port !== undefined && (values.port === '' || !Number.isInteger(port) || port < 1 || port > 65535)) {
    return commandLineError(`invalid --port ${values.port}`);
  }

  const timeout = values.timeout === undefined ? undefined : Number(values.timeout);
  if (timeout !== undefined && (values.timeout === '' || !Number.isFinite(timeout) || timeout < 0 || timeout > MAX_TIMEOUT_SECONDS)) {
    return commandLineError(`invalid --timeout ${values.timeout} (expected 0 to ${MAX_TIMEOUT_SECONDS} seconds)`);
  }

  const logLevel = values.debug === true || values.verbose === true ? LogLevel.DEBUG : values.silent === true ? LogLevel.NOTICE : LogLevel.INFO;
  const server = new LnmServer(values.address ?? LNM_MULTICAST_ADDRESS, port ?? LNM_MULTICAST_PORT, logLevel, values.interface);

  const filters = (values.filter ?? [])
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (filters.length > 0) server.setFilter(filters);

  const inspectOptions = { colors: true, depth: 10, breakLength: values.verbose === true ? 1 : 80 };
  server.on('lnmupdate', (shellyId, status, timestamp) => {
    server.log.info(`LNM status from ${shellyId} at ${timestamp}:\n${inspect(status, inspectOptions)}`);
  });
  server.on('lnmevent', (shellyId, events, timestamp) => {
    server.log.info(`LNM events from ${shellyId} at ${timestamp}:\n${inspect(events, inspectOptions)}`);
  });
  server.on('lnmcall', (src, method, params) => {
    server.log.info(`LNM call from ${src}: ${method}${params ? `\n${inspect(params, inspectOptions)}` : ''}`);
  });

  const timeoutMs = values['no-timeout'] === true ? 0 : timeout === undefined ? LNM_MONITOR_DEFAULT_TIMEOUT_MS : timeout * 1000;
  let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
  const shutdown = (): void => {
    if (timeoutTimer) {
      clearTimeout(timeoutTimer);
      timeoutTimer = undefined;
    }
    server.stop();
  };
  if (timeoutMs > 0) {
    timeoutTimer = setTimeout(shutdown, timeoutMs).unref();
  }

  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  server.on('error', () => {
    process.exitCode = 1;
    shutdown();
  });
  server.once('stopped', () => {
    if (timeoutTimer) {
      clearTimeout(timeoutTimer);
      timeoutTimer = undefined;
    }
    process.removeListener('SIGINT', shutdown);
    process.removeListener('SIGTERM', shutdown);
  });

  server.start();
  return server;
}
