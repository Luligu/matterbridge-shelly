/**
 * @file vitest/lnmMonitor.test.ts
 * @description Tests for the standalone LNM command.
 * @author Luca Liguori
 */

import { LogLevel } from 'matterbridge/logger';
import { consoleErrorSpy, consoleLogSpy, resetTest, setupTest } from 'matterbridge/test-utils/vitest';

import { LNM_MONITOR_HELP, runLnmMonitor } from '../src/lnmMonitor.js';
import { LnmServer } from '../src/lnmServer.js';
import { LNM_MULTICAST_ADDRESS, LNM_MULTICAST_PORT } from '../src/lnmTypes.js';

await setupTest('LnmMonitor', false);

describe('LNM command', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    const { start, stop, setFilter } = LnmServer.prototype;
    if (vi.isMockFunction(start)) start.mockRestore();
    if (vi.isMockFunction(stop)) stop.mockRestore();
    if (vi.isMockFunction(setFilter)) setFilter.mockRestore();
  });

  afterAll(() => resetTest());

  test('should print help and exit without starting the listener', () => {
    const start = vi.spyOn(LnmServer.prototype, 'start').mockImplementation(() => {});

    expect(runLnmMonitor(['--help'])).toBeUndefined();
    expect(runLnmMonitor(['-h'])).toBeUndefined();
    expect(consoleLogSpy).toHaveBeenCalledTimes(2);
    expect(consoleLogSpy).toHaveBeenCalledWith(LNM_MONITOR_HELP);
    expect(start).not.toHaveBeenCalled();
  });

  test('should reject invalid CLI arguments with exit code 2', () => {
    const start = vi.spyOn(LnmServer.prototype, 'start').mockImplementation(() => {});
    const previousExitCode = process.exitCode;

    try {
      for (const argv of [
        ['--unknown'],
        ['--address', 'not-an-ip'],
        ['--address', '192.168.1.10'],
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
        expect(runLnmMonitor(argv)).toBeUndefined();
        expect(process.exitCode).toBe(2);
      }
      expect(consoleErrorSpy).toHaveBeenCalledTimes(11);
      expect(start).not.toHaveBeenCalled();
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  test('should start with defaults, log messages, and stop on signals or error', () => {
    const start = vi.spyOn(LnmServer.prototype, 'start').mockImplementation(() => {});
    const stop = vi.spyOn(LnmServer.prototype, 'stop').mockImplementation(() => {});
    const previousExitCode = process.exitCode;

    const server = runLnmMonitor([]);
    expect(server).toBeInstanceOf(LnmServer);
    if (!server) throw new Error('LNM listener was not constructed');

    try {
      expect(start).toHaveBeenCalledOnce();
      expect(server.log.logLevel).toBe(LogLevel.INFO);

      const info = vi.spyOn(server.log, 'info');
      server.emit('lnmupdate', 'shelly1-AABBCCDDEEFF', { 'switch:0': { output: true } }, 42);
      server.emit('lnmevent', 'shelly1-AABBCCDDEEFF', [{ component: 'input:0', id: 0, event: 'single_push', ts: 43 }], 43);
      server.emit('lnmcall', 'shelly1-AABBCCDDEEFF', 'Switch.Set', { id: 0, on: true });
      server.emit('lnmcall', 'shelly1-AABBCCDDEEFF', 'Shelly.Reboot');
      expect(info).toHaveBeenCalledWith(expect.stringContaining('LNM status from shelly1-AABBCCDDEEFF at 42'));
      expect(info).toHaveBeenCalledWith(expect.stringContaining('LNM events from shelly1-AABBCCDDEEFF at 43'));
      expect(info).toHaveBeenCalledWith(expect.stringContaining('LNM call from shelly1-AABBCCDDEEFF: Switch.Set'));
      expect(info).toHaveBeenCalledWith('LNM call from shelly1-AABBCCDDEEFF: Shelly.Reboot');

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

  test('should apply address, port, interface, filter, log level, and timeout options', () => {
    vi.useFakeTimers();
    const start = vi.spyOn(LnmServer.prototype, 'start').mockImplementation(() => {});
    const stop = vi.spyOn(LnmServer.prototype, 'stop').mockImplementation(() => {});
    const setFilter = vi.spyOn(LnmServer.prototype, 'setFilter');

    const server = runLnmMonitor([
      '--address',
      '239.255.0.1',
      '--port',
      '3333',
      '--interface',
      'eth0',
      '--filter',
      'shelly1-aabbccddeeff, shelly2-112233445566',
      '--filter',
      'shelly3-001122334455',
      '--verbose',
      '--timeout',
      '2147483.647',
    ]);
    expect(server).toBeInstanceOf(LnmServer);
    if (!server) throw new Error('LNM listener was not constructed');

    expect(start).toHaveBeenCalledOnce();
    expect(setFilter).toHaveBeenCalledWith(['shelly1-aabbccddeeff', 'shelly2-112233445566', 'shelly3-001122334455']);
    expect(server.log.logLevel).toBe(LogLevel.DEBUG);
    server.emit('lnmupdate', 'shelly1-AABBCCDDEEFF', { 'switch:0': { output: true } }, 44);

    vi.advanceTimersByTime(2_147_483_646);
    expect(stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stop).toHaveBeenCalledOnce();
    server.emit('stopped');

    const silentServer = runLnmMonitor(['--silent', '--no-timeout']);
    expect(silentServer).toBeInstanceOf(LnmServer);
    expect(silentServer?.log.logLevel).toBe(LogLevel.NOTICE);
    silentServer?.emit('stopped');

    const debugServer = runLnmMonitor(['--debug', '--timeout', '0']);
    expect(debugServer).toBeInstanceOf(LnmServer);
    expect(debugServer?.log.logLevel).toBe(LogLevel.DEBUG);
    debugServer?.emit('stopped');

    const stoppedEarly = runLnmMonitor(['--timeout', '10']);
    expect(stoppedEarly).toBeInstanceOf(LnmServer);
    stoppedEarly?.emit('stopped');
    vi.advanceTimersByTime(10000);

    expect(LNM_MONITOR_HELP).toContain(LNM_MULTICAST_ADDRESS);
    expect(LNM_MONITOR_HELP).toContain(String(LNM_MULTICAST_PORT));
  });
});
