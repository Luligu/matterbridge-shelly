/**
 * @file vitest/mdnsMonitor.test.ts
 * @description Tests for the standalone mDNS command.
 * @author Luca Liguori
 */

import { LogLevel } from 'matterbridge/logger';
import { consoleErrorSpy, consoleLogSpy, resetTest, setupTest } from 'matterbridge/test-utils/vitest';

import { MDNS_MONITOR_HELP, runMdnsMonitor } from '../src/mdnsMonitor.js';
import { MdnsScanner } from '../src/mdnsScanner.js';

await setupTest('MdnsMonitor', false);

describe('mDNS command', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    const { start, stop } = MdnsScanner.prototype;
    if (vi.isMockFunction(start)) start.mockRestore();
    if (vi.isMockFunction(stop)) stop.mockRestore();
  });

  afterAll(() => resetTest());

  test('should print help and exit without starting the scanner', () => {
    const start = vi.spyOn(MdnsScanner.prototype, 'start').mockImplementation(() => {});

    expect(runMdnsMonitor(['--help'])).toBeUndefined();
    expect(runMdnsMonitor(['-h'])).toBeUndefined();
    expect(consoleLogSpy).toHaveBeenCalledTimes(2);
    expect(consoleLogSpy).toHaveBeenCalledWith(MDNS_MONITOR_HELP);
    expect(start).not.toHaveBeenCalled();
  });

  test('should reject invalid CLI arguments with exit code 2', () => {
    const start = vi.spyOn(MdnsScanner.prototype, 'start').mockImplementation(() => {});
    const previousExitCode = process.exitCode;

    try {
      for (const argv of [['--unknown'], ['--interface', ' '], ['--ipv6'], ['--timeout', ''], ['--timeout', '-1'], ['--timeout', 'abc'], ['--timeout', '2147483.648']]) {
        process.exitCode = undefined;
        expect(runMdnsMonitor(argv)).toBeUndefined();
        expect(process.exitCode).toBe(2);
      }
      expect(consoleErrorSpy).toHaveBeenCalledTimes(7);
      expect(start).not.toHaveBeenCalled();
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  test('should start with defaults, log discovered devices, and stop on signals', () => {
    const start = vi.spyOn(MdnsScanner.prototype, 'start').mockImplementation(() => {});
    const stop = vi.spyOn(MdnsScanner.prototype, 'stop').mockImplementation(() => {});

    const scanner = runMdnsMonitor([]);
    expect(scanner).toBeInstanceOf(MdnsScanner);
    if (!scanner) throw new Error('mDNS scanner was not constructed');

    expect(start).toHaveBeenCalledWith(0, 0, undefined, 'udp4', false, false);
    expect(scanner.log.logLevel).toBe(LogLevel.INFO);
    expect(scanner.sendQueries).toBe(false);

    const info = vi.spyOn(scanner.log, 'info');
    scanner.emit('discovered', { id: 'shelly1-34945472A643', host: '192.168.1.10', port: 80, gen: 1 });
    expect(info).toHaveBeenCalledWith(expect.stringContaining('Discovered shelly gen:'));
    expect(info).toHaveBeenCalledWith(expect.stringContaining('shelly1-34945472A643'));

    // SIGINT stops the scanner and removes both signal listeners
    vi.spyOn(scanner, 'isScanning', 'get').mockReturnValue(true);
    const sigint = process.listeners('SIGINT').at(-1);
    expect(sigint).toBeDefined();
    sigint?.('SIGINT');
    expect(stop).toHaveBeenCalledTimes(1);
    expect(process.listeners('SIGTERM')).not.toContain(sigint);

    // SIGTERM on a new monitor, when the scanner already stopped, does not stop it again
    const scanner2 = runMdnsMonitor(['--no-timeout']);
    if (!scanner2) throw new Error('mDNS scanner was not constructed');
    vi.spyOn(scanner2, 'isScanning', 'get').mockReturnValue(false);
    const sigterm = process.listeners('SIGTERM').at(-1);
    expect(sigterm).toBeDefined();
    sigterm?.('SIGTERM');
    expect(stop).toHaveBeenCalledTimes(1);
  });

  test('should apply interface, ipv6, filter, log level, and timeout options', () => {
    vi.useFakeTimers();
    const start = vi.spyOn(MdnsScanner.prototype, 'start').mockImplementation(() => {});
    const stop = vi.spyOn(MdnsScanner.prototype, 'stop').mockImplementation(() => {});

    const scanner = runMdnsMonitor([
      '--interface',
      'eth0',
      '--ipv6',
      '--filter',
      'shelly1-34945472a643, shellyplus2pm-30C92286CB68',
      '--filter',
      'shellypro3-C8F09E894168',
      '--verbose',
      '--timeout',
      '2147483.647',
    ]);
    expect(scanner).toBeInstanceOf(MdnsScanner);
    if (!scanner) throw new Error('mDNS scanner was not constructed');

    expect(start).toHaveBeenCalledWith(0, 0, 'eth0', 'udp6', true, false);
    expect(scanner.log.logLevel).toBe(LogLevel.DEBUG);

    // Only the filtered devices are logged (case-insensitive)
    const info = vi.spyOn(scanner.log, 'info');
    scanner.emit('discovered', { id: 'shelly1-34945472A643', host: '192.168.1.10', port: 80, gen: 1 });
    scanner.emit('discovered', { id: 'shellypro3-C8F09E894168', host: '192.168.1.11', port: 80, gen: 2 });
    scanner.emit('discovered', { id: 'shellyplus1-E465B8F3028C', host: '192.168.1.12', port: 80, gen: 2 });
    expect(info).toHaveBeenCalledTimes(2);
    expect(info).not.toHaveBeenCalledWith(expect.stringContaining('shellyplus1-E465B8F3028C'));

    // The timeout stops the scanner
    vi.spyOn(scanner, 'isScanning', 'get').mockReturnValue(true);
    vi.advanceTimersByTime(2_147_483_646);
    expect(stop).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(stop).toHaveBeenCalledOnce();

    expect(runMdnsMonitor(['--query', '--timeout', '0'])?.sendQueries).toBe(true);
    const silentScanner = runMdnsMonitor(['--silent', '--no-timeout']);
    expect(silentScanner?.log.logLevel).toBe(LogLevel.NOTICE);
    process.listeners('SIGINT').at(-1)?.('SIGINT');

    const debugScanner = runMdnsMonitor(['--debug', '--timeout', '0']);
    expect(debugScanner?.log.logLevel).toBe(LogLevel.DEBUG);
    expect(start).toHaveBeenLastCalledWith(0, 0, undefined, 'udp4', false, false);
    process.listeners('SIGINT').at(-1)?.('SIGINT');

    // A signal before the timeout clears the timer
    const stoppedEarly = runMdnsMonitor(['--timeout', '10']);
    expect(stoppedEarly).toBeInstanceOf(MdnsScanner);
    process.listeners('SIGINT').at(-1)?.('SIGINT');
    stop.mockClear();
    vi.advanceTimersByTime(10000);
    expect(stop).not.toHaveBeenCalled();
  });
});
