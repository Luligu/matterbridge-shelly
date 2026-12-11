/**
 * @file vitest/coiotMonitor.test.ts
 * @description Tests for the standalone CoIoT command.
 * @author Luca Liguori
 */

import {
  Coap,
  CoapMonitor,
  COAP_MULTICAST_IPV4_ADDRESS,
  COAP_MULTICAST_PORT,
  COAP_OPTION_URI_PATH,
  COIOT_OPTION_DEVID,
  COIOT_OPTION_SERIAL,
  COIOT_OPTION_VALIDITY,
} from 'matterbridge/dgram';
import { LogLevel } from 'matterbridge/logger';
import { consoleErrorSpy, consoleLogSpy, resetTest, setupTest } from 'matterbridge/test-utils/vitest';

import { COIOT_MONITOR_DEFAULT_TIMEOUT_MS, COIOT_MONITOR_HELP, formatShellyOptions, runCoiotMonitor } from '../src/coiotMonitor.js';

await setupTest('CoiotMonitor', false);

describe('CoIoT command', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    const { start, stop, sendRequest } = Coap.prototype;
    if (vi.isMockFunction(start)) start.mockRestore();
    if (vi.isMockFunction(stop)) stop.mockRestore();
    if (vi.isMockFunction(sendRequest)) sendRequest.mockRestore();
  });

  afterAll(() => resetTest());

  test('should print help without starting a listener', () => {
    const start = vi.spyOn(Coap.prototype, 'start').mockImplementation(() => {});
    expect(runCoiotMonitor(['-h'])).toBeUndefined();
    expect(consoleLogSpy).toHaveBeenCalledWith(COIOT_MONITOR_HELP);
    expect(COIOT_MONITOR_HELP).toContain(`${COAP_MULTICAST_IPV4_ADDRESS}:${COAP_MULTICAST_PORT}`);
    expect(COIOT_MONITOR_HELP).not.toMatch(/--address|--port/);
    expect(start).not.toHaveBeenCalled();
  });

  test('should exit with code 2 when CLI arguments are invalid', () => {
    const start = vi.spyOn(Coap.prototype, 'start').mockImplementation(() => {});
    const previousExitCode = process.exitCode;
    const invalidArgs = [
      ['--unknown'],
      ['--address', '239.255.0.1'],
      ['--port', '5684'],
      ['--timeout', ''],
      ['--timeout', '-1'],
      ['--timeout', '2147483.648'],
      ['--request=x'],
      ['--request='],
      ['--request', '2147483.648'],
    ];

    try {
      for (const argv of invalidArgs) {
        process.exitCode = undefined;
        expect(runCoiotMonitor(argv)).toBeUndefined();
        expect(process.exitCode).toBe(2);
      }
      expect(consoleErrorSpy).toHaveBeenCalledTimes(invalidArgs.length);
      expect(start).not.toHaveBeenCalled();
    } finally {
      process.exitCode = previousExitCode;
    }
  });

  test('should log bare packets and reject unsupported CoAP versions', () => {
    vi.spyOn(Coap.prototype, 'start').mockImplementation(() => {});
    vi.spyOn(Coap.prototype, 'stop').mockImplementation(() => {});
    const monitor = runCoiotMonitor([]);
    const socket = monitor?.sockets.ipv4;
    if (!monitor || !socket) throw new Error('CoIoT monitor was not constructed');

    try {
      const info = vi.spyOn(socket.log, 'info');
      const warn = vi.spyOn(socket.log, 'warn');
      const remote = { address: '127.0.0.1', port: 5683, family: 'IPv4' as const };
      const bare = socket.encodeCoapMessage({ version: 1, type: 1, code: 69, tokenLength: 0, messageId: 3, token: Buffer.alloc(0), options: [] });
      socket.onMessage(bare, { ...remote, size: bare.length });
      expect(info).toHaveBeenCalledWith('CoIoT 2.05 from 127.0.0.1:5683');

      const version2 = Buffer.from([0x80, 0x45, 0x00, 0x04]);
      socket.onMessage(version2, { ...remote, size: version2.length });
      expect(warn).toHaveBeenCalledWith('Invalid CoAP packet from 127.0.0.1:5683: Invalid CoAP version or token length');
      expect(info).toHaveBeenCalledOnce();
    } finally {
      socket.emit('close');
    }
  });

  test('should decode CoIoT packets and apply the interface, filter and timeout options', () => {
    vi.useFakeTimers();
    const start = vi.spyOn(Coap.prototype, 'start').mockImplementation(() => {});
    const stop = vi.spyOn(Coap.prototype, 'stop').mockImplementation(() => {});
    const monitor = runCoiotMonitor([
      '--interface',
      'eth0',
      '--verbose',
      '--timeout',
      '2147483.647',
      '--filter',
      'shellydimmer2-aabbccddeeff, 001122334455',
      '--filter',
      'shsw-1#223344556677#2',
    ]);
    const socket = monitor?.sockets.ipv4;
    if (!monitor || !socket) throw new Error('CoIoT monitor was not constructed');

    try {
      expect(monitor).toBeInstanceOf(CoapMonitor);
      expect(monitor.sockets.ipv6).toBeUndefined();
      expect(start).toHaveBeenCalledOnce();
      expect(socket.interfaceName).toBe('eth0');
      expect(socket.log.logLevel).toBe(LogLevel.DEBUG);

      const info = vi.spyOn(socket.log, 'info');
      const warn = vi.spyOn(socket.log, 'warn');
      const remote = { address: '127.0.0.1', port: 5683, family: 'IPv4' as const };
      for (const deviceId of ['SHDM-2#AABBCCDDEEFF#2', 'SHDW-1#001122334455#2', 'SHSW-1#223344556677#2', 'SHSW-1#DEADBEEF1234#2']) {
        const packet = socket.encodeCoapMessage({
          version: 1,
          type: 1,
          code: 30,
          tokenLength: 0,
          messageId: 1,
          token: Buffer.alloc(0),
          options: [
            { number: COAP_OPTION_URI_PATH, value: Buffer.from('cit') },
            { number: COAP_OPTION_URI_PATH, value: Buffer.from('s') },
            { number: COIOT_OPTION_DEVID, value: Buffer.from(deviceId) },
            { number: COIOT_OPTION_VALIDITY, value: Buffer.from([0xf8, 0x02]) },
            { number: COIOT_OPTION_SERIAL, value: Buffer.from([0x01, 0x02]) },
          ],
          payload: Buffer.from('{"G":[[0,1101,1]]}'),
        });
        socket.onMessage(packet, { ...remote, size: packet.length });
      }
      socket.onMessage(Buffer.from([0]), { ...remote, size: 1 });
      const bare = socket.encodeCoapMessage({ version: 1, type: 1, code: 69, tokenLength: 0, messageId: 2, token: Buffer.alloc(0), options: [] });
      socket.onMessage(bare, { ...remote, size: bare.length });
      expect(info).toHaveBeenCalledTimes(3);
      expect(info).toHaveBeenCalledWith(
        expect.stringMatching(
          /CoIoT 0\.30 \/cit\/s from SHDM-2#AABBCCDDEEFF#2 at 127\.0\.0\.1:5683 \(model SHDM-2, mac AABBCCDDEEFF, protocol 2, valid for 76s, serial 513\):\n[\s\S]*G/,
        ),
      );
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Invalid CoAP packet from 127.0.0.1:5683'));

      vi.advanceTimersByTime(2_147_483_646);
      expect(stop).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(stop).toHaveBeenCalledOnce();
    } finally {
      socket.emit('close');
    }
  });

  test('should stop on a signal and clean up its signal handlers and timer when closed', () => {
    vi.useFakeTimers();
    vi.spyOn(Coap.prototype, 'start').mockImplementation(() => {});
    const stop = vi.spyOn(Coap.prototype, 'stop').mockImplementation(() => {});
    const originalSigterm = process.listenerCount('SIGTERM');
    const monitor = runCoiotMonitor([]);
    const socket = monitor?.sockets.ipv4;
    if (!monitor || !socket) throw new Error('CoIoT monitor was not constructed');

    try {
      expect(socket.multicastAddress).toBe(COAP_MULTICAST_IPV4_ADDRESS);
      expect(socket.multicastPort).toBe(COAP_MULTICAST_PORT);
      expect(socket.log.logLevel).toBe(LogLevel.INFO);
      expect(process.listenerCount('SIGTERM')).toBe(originalSigterm + 1);
      process.listeners('SIGINT').at(-1)?.('SIGINT');
      expect(stop).toHaveBeenCalledOnce();
    } finally {
      socket.emit('close');
    }
    expect(process.listenerCount('SIGTERM')).toBe(originalSigterm);
    expect(vi.getTimerCount()).toBe(0);
  });

  test('should disable the timer and stop with exit code 1 on a socket error', () => {
    vi.useFakeTimers();
    vi.spyOn(Coap.prototype, 'start').mockImplementation(() => {});
    const stop = vi.spyOn(Coap.prototype, 'stop').mockImplementation(() => {});
    const previousExitCode = process.exitCode;
    const monitor = runCoiotMonitor(['--silent', '--no-timeout']);
    const socket = monitor?.sockets.ipv4;
    if (!monitor || !socket) throw new Error('CoIoT monitor was not constructed');

    try {
      expect(socket.log.logLevel).toBe(LogLevel.NOTICE);
      vi.advanceTimersByTime(COIOT_MONITOR_DEFAULT_TIMEOUT_MS);
      expect(stop).not.toHaveBeenCalled();
      socket.emit('error', new Error('listener failure'));
      expect(process.exitCode).toBe(1);
      expect(stop).toHaveBeenCalledOnce();
    } finally {
      process.exitCode = previousExitCode;
      socket.emit('close');
    }
  });

  test('should send periodic multicast requests to /cit/s and /cit/d on ready', () => {
    vi.useFakeTimers();
    vi.spyOn(Coap.prototype, 'start').mockImplementation(() => {});
    vi.spyOn(Coap.prototype, 'stop').mockImplementation(() => {});
    const sendRequest = vi.spyOn(Coap.prototype, 'sendRequest').mockImplementation(() => {});
    const monitor = runCoiotMonitor(['--request', '5', '--debug']);
    const socket = monitor?.sockets.ipv4;
    if (!monitor || !socket) throw new Error('CoIoT monitor was not constructed');

    try {
      expect(COIOT_MONITOR_HELP).toContain('--request [seconds]');
      socket.joinedInterfacesAddress = ['192.168.1.10'];
      socket.emit('ready', { address: '0.0.0.0', family: 'IPv4', port: COAP_MULTICAST_PORT });
      expect(sendRequest).toHaveBeenCalledTimes(2);
      expect(sendRequest.mock.calls[0][1].map(({ value }) => value.toString())).toEqual(['cit', 's']);
      expect(sendRequest.mock.calls[1][1].map(({ value }) => value.toString())).toEqual(['cit', 'd']);
      vi.advanceTimersByTime(5000);
      expect(sendRequest).toHaveBeenCalledTimes(4);
    } finally {
      socket.emit('close');
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  test('should send a single request with --request=0 and warn when no multicast group is joined', () => {
    vi.useFakeTimers();
    vi.spyOn(Coap.prototype, 'start').mockImplementation(() => {});
    vi.spyOn(Coap.prototype, 'stop').mockImplementation(() => {});
    const sendRequest = vi.spyOn(Coap.prototype, 'sendRequest').mockImplementation(() => {});
    const monitor = runCoiotMonitor(['--request=0']);
    const socket = monitor?.sockets.ipv4;
    if (!monitor || !socket) throw new Error('CoIoT monitor was not constructed');

    try {
      const warn = vi.spyOn(socket.log, 'warn');
      socket.emit('ready', { address: '0.0.0.0', family: 'IPv4', port: COAP_MULTICAST_PORT });
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('Listening for unicast packets'));
      vi.advanceTimersByTime(60000);
      expect(sendRequest).toHaveBeenCalledTimes(2);
    } finally {
      socket.emit('close');
    }
  });

  test('should stop with exit code 1 without sending requests when the interface joins no group', () => {
    vi.spyOn(Coap.prototype, 'start').mockImplementation(() => {});
    const stop = vi.spyOn(Coap.prototype, 'stop').mockImplementation(() => {});
    const sendRequest = vi.spyOn(Coap.prototype, 'sendRequest').mockImplementation(() => {});
    const previousExitCode = process.exitCode;
    const monitor = runCoiotMonitor(['--interface', 'nope0', '--request']);
    const socket = monitor?.sockets.ipv4;
    if (!monitor || !socket) throw new Error('CoIoT monitor was not constructed');

    try {
      socket.emit('ready', { address: '0.0.0.0', family: 'IPv4', port: COAP_MULTICAST_PORT });
      expect(process.exitCode).toBe(1);
      expect(stop).toHaveBeenCalledOnce();
      expect(sendRequest).not.toHaveBeenCalled();
    } finally {
      process.exitCode = previousExitCode;
      socket.emit('close');
    }
  });

  test('should stop with exit code 1 when the socket fails to start', () => {
    vi.spyOn(Coap.prototype, 'start').mockImplementation(() => {
      throw new Error('bind failure');
    });
    const stop = vi.spyOn(Coap.prototype, 'stop').mockImplementation(() => {});
    const previousExitCode = process.exitCode;
    const monitor = runCoiotMonitor(['--no-timeout']);
    try {
      expect(process.exitCode).toBe(1);
      expect(stop).toHaveBeenCalledOnce();
    } finally {
      process.exitCode = previousExitCode;
      monitor?.sockets.ipv4?.emit('close');
    }
  });

  test('should format the Shelly CoIoT options', () => {
    expect(formatShellyOptions([{ number: COAP_OPTION_URI_PATH, value: Buffer.from('cit') }])).toBe('');
    expect(
      formatShellyOptions([
        { number: COIOT_OPTION_DEVID, value: Buffer.from('SHSW-1') },
        { number: COIOT_OPTION_VALIDITY, value: Buffer.from([0x0f, 0x00]) },
        { number: COIOT_OPTION_SERIAL, value: Buffer.from([0x2a, 0x00]) },
      ]),
    ).toBe('model SHSW-1, mac unknown, protocol unknown, valid for 60s, serial 42');
    expect(
      formatShellyOptions([
        { number: COIOT_OPTION_VALIDITY, value: Buffer.from([0x01]) },
        { number: COIOT_OPTION_SERIAL, value: Buffer.from([0x01, 0x02, 0x03]) },
      ]),
    ).toBe('validity 0x01, serial 0x010203');
  });
});
