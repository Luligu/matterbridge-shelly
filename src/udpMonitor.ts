/**
 * @file src/udpMonitor.ts
 * @description Standalone Shelly UDP RPC traffic monitor.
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

import { LogLevel } from 'matterbridge/logger';
import { getErrorMessage } from 'matterbridge/utils';

import { UdpServer } from './udpServer.js';
import { UDP_RPC_PORT } from './udpTypes.js';

/** Default automatic shutdown timeout in ms (10 minutes). */
export const UDP_MONITOR_DEFAULT_TIMEOUT_MS = 600000;

// Node.js limits a timer delay to a signed 32-bit millisecond value.
const MAX_TIMEOUT_SECONDS = 2_147_483_647 / 1000;

/** The help text of the `shelly-udp` bin. */
export const UDP_MONITOR_HELP = `Usage: shelly-udp [options]

Listens for Shelly RPC over UDP messages and logs decoded updates, events and responses.
Stop it with Ctrl+C.

Options:
  --port <port>           UDP listening port in 1..65535 (default: ${UDP_RPC_PORT})
  --password <password>   Device password for digest authentication on outbound RPCs
  --filter <id>           Raw Shelly device ID to accept; repeatable or comma-separated (default: all devices)
  --timeout <seconds>     Automatic shutdown after 0 to ${MAX_TIMEOUT_SECONDS} seconds (default: ${UDP_MONITOR_DEFAULT_TIMEOUT_MS / 1000}s, 0 disables it)
  --no-timeout            Disable the automatic timeout
  -d, --debug             Log at debug level
  -v, --verbose           Log at debug level with full payload inspection
  -s, --silent            Log only notices, warnings and errors
  -h, --help              Show this help

Examples:
  shelly-udp --port 8585
  shelly-udp --filter shelly2pmg4-98a316721128 --no-timeout
  shelly-udp --password secret --debug
`;

/**
 * Prints a command line error and sets exit code 2.
 *
 * @param {string} message - The error message.
 * @returns {undefined} Nothing, so callers can return early.
 */
function commandLineError(message: string): undefined {
  // oxlint-disable-next-line eslint/no-console
  console.error(`shelly-udp: ${message}\nRun shelly-udp --help to see the options.`);
  process.exitCode = 2;
}

/**
 * Runs the Shelly UDP RPC monitor from a terminal until SIGINT, SIGTERM or timeout.
 * It is the `shelly-udp` bin: see {@link UDP_MONITOR_HELP} for the options.
 *
 * @param {string[]} argv - The arguments after the script name.
 * @returns {UdpServer | undefined} The running monitor, or undefined after `--help` or a command line error.
 */
export function runUdpMonitor(argv: string[]): UdpServer | undefined {
  const config = {
    args: argv,
    options: {
      'port': { type: 'string' },
      'password': { type: 'string' },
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
    console.log(UDP_MONITOR_HELP);
    return undefined;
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
  const server = new UdpServer(port ?? UDP_RPC_PORT, values.password, logLevel);

  const filters = (values.filter ?? [])
    .flatMap((entry) => entry.split(','))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  if (filters.length > 0) server.setFilter(filters);

  const inspectOptions = { colors: true, depth: 10, breakLength: values.verbose === true ? 1 : 80 };
  server.on('udpupdate', (shellyId, params) => {
    server.log.info(`UDP update from ${shellyId}:\n${inspect(params, inspectOptions)}`);
  });
  server.on('udpevent', (shellyId, params) => {
    server.log.info(`UDP event from ${shellyId}:\n${inspect(params, inspectOptions)}`);
  });
  server.on('udpresponse', (shellyId, result) => {
    server.log.info(`UDP response from ${shellyId}:\n${inspect(result, inspectOptions)}`);
  });

  const timeoutMs = values['no-timeout'] === true ? 0 : timeout === undefined ? UDP_MONITOR_DEFAULT_TIMEOUT_MS : timeout * 1000;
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
