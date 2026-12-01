/**
 * @file vitest/udpMonitor.test.ts
 * @description Tests for the standalone UDP RPC monitor command.
 * @author Luca Liguori
 */

import { LogLevel } from 'matterbridge/logger';

import { runUdpMonitor, UDP_MONITOR_HELP } from '../src/udpMonitor.js';
import { UdpServer } from '../src/udpServer.js';
import { UDP_RPC_PORT } from '../src/udpTypes.js';

describe('UDP monitor command', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  test('should print help and exit without starting the listener', () => {
    const start = vi.spyOn(UdpServer.prototype, 'start').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});

    expect(runUdpMonitor(['--help'])).toBeUndefined();
    expect(runUdpMonitor(['-h'])).toBeUndefined();
    expect(log).toHaveBeenCalledTimes(2);
    expect(log).toHaveBeenCalledWith(UDP_MONITOR_HELP);
    expect(start).not.toHaveBeenCalled();
  });

  test('should reject invalid CLI arguments with exit code 2', () => {
    const start = vi.spyOn(UdpServer.prototype, 'start').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const previousExitCode = process.exitCode;

    try {
      for (const argv of [
        ['--unknown'],
        ['--port', ''],
        ['--port', '0'],
        ['--port', '65536'],
        ['--port', 'abc'],
        ['--timeout', ''],
        ['--timeout', '-1'],
        ['--timeout', 'abc'],
        ['--timeout', '2147483.648'],
      ]) {
        process.exitCode = undefined;
        expect(runUdpMonitor(argv)).toBeUndefined();
        expect(process.exitCode).toBe(2);
      }
      expect(error).toHaveBeenCalledTimes(9);
      expect(start).not.toHaveBeenCalled();
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  test('should start with defaults, log messages, and stop on signals or error', () => {
    const start = vi.spyOn(UdpServer.prototype, 'start').mockImplementation(() => {});
    const stop = vi.spyOn(UdpServer.prototype, 'stop').mockImplementation(() => {});
    const previousExitCode = process.exitCode;

    const server = runUdpMonitor([]);
    expect(server).toBeInstanceOf(UdpServer);
    if (!server) throw new Error('UDP monitor was not constructed');

    try {
      expect(start).toHaveBeenCalledOnce();
      expect(server.log.logLevel).toBe(LogLevel.INFO);

      const info = vi.spyOn(server.log, 'info');
      server.emit('udpupdate', 'shelly1-AABBCCDDEEFF', { 'switch:0': { output: true } });
      server.emit('udpevent', 'shelly1-AABBCCDDEEFF', { events: [{ component: 'input:0', id: 0, event: 'single_push', ts: 43 }] });
      server.emit('udpresponse', 'shelly1-AABBCCDDEEFF', { sys: { mac: 'AABBCCDDEEFF' } });
      expect(info).toHaveBeenCalledWith(expect.stringContaining('UDP update from shelly1-AABBCCDDEEFF'));
      expect(info).toHaveBeenCalledWith(expect.stringContaining('UDP event from shelly1-AABBCCDDEEFF'));
      expect(info).toHaveBeenCalledWith(expect.stringContaining('UDP response from shelly1-AABBCCDDEEFF'));

      const sigint = process.listeners('SIGINT').at(-1);
      expect(sigint).toBeDefined();
      sigint?.('SIGINT');
      expect(stop).toHaveBeenCalledTimes(1);

      const sigterm = process.listeners('SIGTERM').at(-1);
      expect(sigterm).toBeDefined();
      sigterm?.('SIGTERM');
      expect(stop).toHaveBeenCalledTimes(2);

      server.emit('error', new Error('listener failure'));
      expect(process.exitCode).toBe(1);
      expect(stop).toHaveBeenCalledTimes(3);

      server.emit('stopped');
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  test('should apply port, password, filter, log level, and timeout options', () => {
    vi.useFakeTimers();
    const start = vi.spyOn(UdpServer.prototype, 'start').mockImplementation(() => {});
    const stop = vi.spyOn(UdpServer.prototype, 'stop').mockImplementation(() => {});
    const setFilter = vi.spyOn(UdpServer.prototype, 'setFilter');

    const server = runUdpMonitor([
      '--port',
      '8586',
      '--password',
      'secret',
      '--filter',
      'shelly1-aabbccddeeff, shelly2-112233445566',
      '--filter',
      'shelly3-001122334455',
      '--verbose',
      '--timeout',
      '2147483.647',
    ]);
    expect(server).toBeInstanceOf(UdpServer);
    if (!server) throw new Error('UDP monitor was not constructed');

    expect(start).toHaveBeenCalledOnce();
    expect(setFilter).toHaveBeenCalledWith(['shelly1-aabbccddeeff', 'shelly2-112233445566', 'shelly3-001122334455']);
    expect(server.log.logLevel).toBe(LogLevel.DEBUG);
    server.emit('udpupdate', 'shelly1-AABBCCDDEEFF', { 'switch:0': { output: true } });

    vi.advanceTimersByTime(2_147_483_646);
    expect(stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stop).toHaveBeenCalledOnce();
    server.emit('stopped');

    const silentServer = runUdpMonitor(['--silent', '--no-timeout']);
    expect(silentServer).toBeInstanceOf(UdpServer);
    expect(silentServer?.log.logLevel).toBe(LogLevel.NOTICE);
    silentServer?.emit('stopped');

    const debugServer = runUdpMonitor(['--debug', '--timeout', '0']);
    expect(debugServer).toBeInstanceOf(UdpServer);
    expect(debugServer?.log.logLevel).toBe(LogLevel.DEBUG);
    debugServer?.emit('stopped');

    const stoppedEarly = runUdpMonitor(['--timeout', '10']);
    expect(stoppedEarly).toBeInstanceOf(UdpServer);
    stoppedEarly?.emit('stopped');
    vi.advanceTimersByTime(10000);

    expect(UDP_MONITOR_HELP).toContain(String(UDP_RPC_PORT));
  });
});
