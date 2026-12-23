/**
 * @file vitest/mdnsScanner.test.ts
 * @description This file contains the tests for the MdnsScanner class.
 * @author Luca Liguori
 */

const NAME = 'Mdns';

import type { RemoteInfo } from 'node:dgram';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { DnsClass, DnsRecordType, type MdnsMessage, type MdnsRecord } from 'matterbridge/dgram';
import { AnsiLogger, CYAN, db, hk, idn, ign, LogLevel, rs } from 'matterbridge/logger';
import { flushAsync } from 'matterbridge/test-utils';
import { loggerLogSpy, setupTest } from 'matterbridge/test-utils/vitest';
import type { MockedFunction } from 'vitest';

import { type DiscoveredDevice, type DiscoveredDeviceListener, MdnsScanner } from '../src/mdnsScanner.js';

// Setup the test environment
await setupTest(NAME, false);

function loadResponse(shellyId: string): any {
  const responseFile = path.join('src', 'mock', `${shellyId}.mdns.json`);
  try {
    const response = readFileSync(responseFile, 'utf8');
    // console.log(`Loaded response file ${responseFile}`);
    const data = JSON.parse(response);

    // console.log(`Loaded response file ${responseFile}:`, data);
    return data;
  } catch (err) {
    // console.error(`Error loading response file ${responseFile}: ${err}`);
    return undefined;
  }
}

/**
 * Converts a response or query packet in the legacy multicast-dns JSON format (the src/mock/*.mdns.json files) to a Matterbridge MdnsMessage.
 *
 * @param {any} packet - The legacy packet.
 * @returns {MdnsMessage} The converted message.
 */
function toMdnsMessage(packet: any): MdnsMessage {
  const toTxt = (data: unknown): string[] => {
    if (Array.isArray(data)) return data.map((d) => d.toString());
    return [String(data)];
  };
  const toRecord = (r: any): MdnsRecord => {
    const type = DnsRecordType[r.type as keyof typeof DnsRecordType] ?? DnsRecordType.NULL;
    const data = type === DnsRecordType.TXT ? toTxt(r.data) : r.data;
    return { name: r.name, type, class: DnsClass.IN, cacheFlush: !!r.flush, ttl: r.ttl ?? 0, text: '', data } as MdnsRecord;
  };
  const questions = (packet.questions ?? []).map((q: any) => ({
    name: q.name,
    type: DnsRecordType[q.type as keyof typeof DnsRecordType],
    class: DnsClass.IN,
    unicastResponse: false,
  }));
  const answers = (packet.answers ?? []).map(toRecord);
  const authorities = (packet.authorities ?? []).map(toRecord);
  const additionals = (packet.additionals ?? []).map(toRecord);
  return {
    id: packet.id ?? 0,
    qr: packet.type === 'response' ? 1 : 0,
    opcode: 0,
    aa: !!packet.flag_aa,
    tc: false,
    rd: false,
    ra: false,
    z: 0,
    rcode: 0,
    qdCount: questions.length,
    anCount: answers.length,
    nsCount: authorities.length,
    arCount: additionals.length,
    questions,
    answers,
    authorities,
    additionals,
  };
}

const generic_QueryPacket = {
  id: 0,
  type: 'query',
  flags: 1024,
  flag_qr: true,
  opcode: 'QUERY',
  flag_aa: true,
  flag_tc: false,
  flag_rd: false,
  flag_ra: false,
  flag_z: false,
  flag_ad: false,
  flag_cd: false,
  rcode: 'NOERROR',
  questions: [{ name: '_http._tcp.local', type: 'PTR', class: 'IN' }],
  answers: [],
  authorities: [],
  additionals: [],
};

const generic_ResponsePacket = {
  id: 0,
  type: 'response',
  flags: 1024,
  flag_qr: true,
  opcode: 'QUERY',
  flag_aa: true,
  flag_tc: false,
  flag_rd: false,
  flag_ra: false,
  flag_z: false,
  flag_ad: false,
  flag_cd: false,
  rcode: 'NOERROR',
  questions: [{ name: '_http._tcp.local', type: 'PTR', class: 'IN' }],
  answers: [
    {
      name: '_http._tcp.local',
      type: 'PTR',
      ttl: 4500,
      class: 'IN',
      flush: false,
      data: 'shellyswitch25-3494546BBF7E._http._tcp.local',
    },
    {
      name: 'shellyswitch25-3494546BBF7E._http._tcp.local',
      type: 'SRV',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: {
        priority: 0,
        weight: 0,
        port: 80,
        target: 'shellyswitch25-3494546BBF7E.local',
      },
    },
    {
      name: 'shellyswitch25-3494546BBF7E._http._tcp.local',
      type: 'TXT',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: [],
    },
    {
      name: 'shellyswitch25-3494546BBF7E.local',
      type: 'A',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: '192.168.1.1',
    },
    {
      name: 'shellyswitch25-3494546BBF7E.local',
      type: 'NSEC',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: { nextDomain: 'shellyswitch25-3494546BBF7E.local', rrtypes: ['A'] },
    },
  ],
  authorities: [],
  additionals: [],
};
const generic_RemoteInfo = { address: '192.168.1.1', family: 'IPv4', port: 5353, size: 501 };

const gen1_ResponsePacket = {
  id: 0,
  type: 'response',
  flags: 1024,
  flag_qr: true,
  opcode: 'QUERY',
  flag_aa: true,
  flag_tc: false,
  flag_rd: false,
  flag_ra: false,
  flag_z: false,
  flag_ad: false,
  flag_cd: false,
  rcode: 'NOERROR',
  questions: [],
  answers: [
    {
      name: '_http._tcp.local',
      type: 'PTR',
      ttl: 4500,
      class: 'IN',
      flush: false,
      data: 'shellyswitch25-3494546BBF7E._http._tcp.local',
    },
    {
      name: 'shellyswitch25-3494546BBF7E._http._tcp.local',
      type: 'SRV',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: {
        priority: 0,
        weight: 0,
        port: 80,
        target: 'shellyswitch25-3494546BBF7E.local',
      },
    },
    {
      name: 'shellyswitch25-3494546BBF7E._http._tcp.local',
      type: 'TXT',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: [],
    },
    {
      name: 'shellyswitch25-3494546BBF7E.local',
      type: 'A',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: '192.168.1.222',
    },
    {
      name: 'shellyswitch25-3494546BBF7E.local',
      type: 'NSEC',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: { nextDomain: 'shellyswitch25-3494546BBF7E.local', rrtypes: ['A'] },
    },
  ],
  authorities: [],
  additionals: [],
};
const gen1_RemoteInfo = { address: '192.168.1.222', family: 'IPv4', port: 5353, size: 501 };

const gen2_ResponsePacket = {
  id: 0,
  type: 'response',
  flags: 1024,
  flag_qr: true,
  opcode: 'QUERY',
  flag_aa: true,
  flag_tc: false,
  flag_rd: false,
  flag_ra: false,
  flag_z: false,
  flag_ad: false,
  flag_cd: false,
  rcode: 'NOERROR',
  questions: [],
  answers: [
    {
      name: '_http._tcp.local',
      type: 'PTR',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: 'shellyplus2pm-30c92286cb68._http._tcp.local',
    },
    {
      name: '_shelly._tcp.local',
      type: 'PTR',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: 'shellyplus2pm-30c92286cb68._shelly._tcp.local',
    },
  ],
  authorities: [],
  additionals: [
    {
      name: 'shellyplus2pm-30c92286cb68._http._tcp.local',
      type: 'SRV',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: {
        priority: 0,
        weight: 0,
        port: 80,
        target: 'ShellyPlus2PM-30C92286CB68.local',
      },
    },
    {
      name: 'shellyplus2pm-30c92286cb68._http._tcp.local',
      type: 'TXT',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: [],
    },
    {
      name: 'ShellyPlus2PM-30C92286CB68.local',
      type: 'A',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: '192.168.1.228',
    },
    {
      name: 'shellyplus2pm-30c92286cb68._shelly._tcp.local',
      type: 'SRV',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: {
        priority: 0,
        weight: 0,
        port: 80,
        target: 'ShellyPlus2PM-30C92286CB68.local',
      },
    },
    {
      name: 'shellyplus2pm-30c92286cb68._shelly._tcp.local',
      type: 'TXT',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: ['gen=2', 'app=Plus2PM', 'ver=1.3.3'],
    },
    {
      name: 'ShellyPlus2PM-30C92286CB68.local',
      type: 'A',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: '192.168.1.228',
    },
    {
      name: '_http._tcp.local',
      type: 'PTR',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: 'shellyplus2pm-30c92286cb68._http._tcp.local',
    },
  ],
};

const gen2_RemoteInfo = { address: '192.168.1.228', family: 'IPv4', port: 5353, size: 275 };

const gen3_ResponsePacket = {
  id: 0,
  type: 'response',
  flags: 1024,
  flag_qr: true,
  opcode: 'QUERY',
  flag_aa: true,
  flag_tc: false,
  flag_rd: false,
  flag_ra: false,
  flag_z: false,
  flag_ad: false,
  flag_cd: false,
  rcode: 'NOERROR',
  questions: [],
  answers: [
    {
      name: '_http._tcp.local',
      type: 'PTR',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: 'shellypmminig3-84fce63957f4._http._tcp.local',
    },
    {
      name: '_shelly._tcp.local',
      type: 'PTR',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: 'shellypmminig3-84fce63957f4._shelly._tcp.local',
    },
  ],
  authorities: [],
  additionals: [
    {
      name: 'shellypmminig3-84fce63957f4._http._tcp.local',
      type: 'SRV',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: {
        priority: 0,
        weight: 0,
        port: 80,
        target: 'Shelly1MiniG3-543204547478.local',
      },
    },
    {
      name: 'shellypmminig3-84fce63957f4._http._tcp.local',
      type: 'TXT',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: [],
    },
    {
      name: 'ShellyPMMiniG3-84FCE63957F4.local',
      type: 'A',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: '192.168.1.220',
    },
    {
      name: 'shellypmminig3-84fce63957f4._shelly._tcp.local',
      type: 'SRV',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: {
        priority: 0,
        weight: 0,
        port: 80,
        target: 'Shelly1MiniG3-543204547478.local',
      },
    },
    {
      name: 'shellypmminig3-84fce63957f4._shelly._tcp.local',
      type: 'TXT',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: ['gen=3', 'app=MiniPMG3', 'ver=1.4.0'],
    },
    {
      name: 'ShellyPMMiniG3-84FCE63957F4.local',
      type: 'A',
      ttl: 120,
      class: 'IN',
      flush: true,
      data: '192.168.1.220',
    },
  ],
};

const gen3_RemoteInfo = { address: '192.168.1.220', family: 'IPv4', port: 5353, size: 279 };

// Covers every TxtData shape (string | Buffer | Array<string | Buffer>) in both answers and additionals
const txtVariants_ResponsePacket = {
  id: 0,
  type: 'response',
  flags: 1024,
  flag_qr: true,
  opcode: 'QUERY',
  flag_aa: true,
  flag_tc: false,
  flag_rd: false,
  flag_ra: false,
  flag_z: false,
  flag_ad: false,
  flag_cd: false,
  rcode: 'NOERROR',
  questions: [],
  answers: [
    { name: 'answer-buffer.local', type: 'TXT', ttl: 120, class: 'IN', flush: false, data: Buffer.from('answer-buffer') },
    { name: 'answer-string.local', type: 'TXT', ttl: 120, class: 'IN', flush: false, data: 'answer-string' },
    { name: 'answer-array.local', type: 'TXT', ttl: 120, class: 'IN', flush: false, data: [Buffer.from('answer-array-buffer'), 'answer-array-string'] },
  ],
  authorities: [],
  additionals: [
    { name: 'additional-buffer.local', type: 'TXT', ttl: 120, class: 'IN', flush: false, data: Buffer.from('additional-buffer') },
    { name: 'additional-string.local', type: 'TXT', ttl: 120, class: 'IN', flush: false, data: 'additional-string' },
    {
      name: 'additional-array.local',
      type: 'TXT',
      ttl: 120,
      class: 'IN',
      flush: false,
      data: [Buffer.from('additional-array-buffer'), 'additional-array-string'],
    },
  ],
};

describe('Shellies MdnsScanner test', () => {
  const mdns = new MdnsScanner(LogLevel.DEBUG);

  const sendQuerySpy = vi.spyOn(MdnsScanner.prototype, 'sendQuery').mockImplementation(() => {});

  const saveResponseSpy = vi.spyOn(MdnsScanner.prototype, 'saveResponse').mockImplementation(async () => {});

  beforeAll(() => {
    //
  });

  beforeEach(() => {
    // Clear all mocks
    vi.clearAllMocks();
  });

  afterEach(() => {
    //
  });

  afterAll(async () => {
    // Stop the mdns scanner
    mdns.stop();
    mdns.removeAllListeners();

    // Wait a bit to ensure all async operations are done
    await flushAsync();

    // Restore all mocks
    vi.restoreAllMocks();
  });

  test('Constructor', () => {
    expect(mdns).not.toBeUndefined();
    expect(mdns.isScanning).toBeFalsy();
  });

  test('dataPath', () => {
    expect(mdns.dataPath).toBeUndefined();
    mdns.dataPath = 'data';
    expect((mdns as any)._dataPath).toBe('data');
    mdns.dataPath = 'temp';
    expect((mdns as any)._dataPath).toBe('temp');
  });

  test('logLevel follows the scanner on the mDNS socket', () => {
    mdns.logLevel = LogLevel.INFO;
    expect(mdns.log.logLevel).toBe(LogLevel.INFO);
    mdns.start(undefined, 0, undefined, undefined, false);
    expect((mdns as any).scanner.log.logLevel).toBe(LogLevel.INFO);
    mdns.logLevel = LogLevel.DEBUG;
    expect(mdns.log.logLevel).toBe(LogLevel.DEBUG);
    expect((mdns as any).scanner.log.logLevel).toBe(LogLevel.DEBUG);
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  });

  test('NormalizeId', () => {
    expect(mdns.normalizeShellyId('ShellySwitch25-3494546bbF7E.local')).toBe('shellyswitch25-3494546BBF7E');
    expect(mdns.normalizeShellyId('shellyPlug-S-C38Eab.local')).toBe('shellyplug-s-C38EAB');
    expect(mdns.normalizeShellyId('shellyPlugC38Eab.local')).toBe(undefined);
    expect(mdns.normalizeShellyId('shellyplug-s-.local')).toBe(undefined);
  });

  test('Start discover', async () => {
    mdns.start(3000, 0, undefined, undefined, true);
    expect(mdns.isScanning).toBeTruthy();
    await vi.waitFor(() => expect(sendQuerySpy).toHaveBeenCalled(), { timeout: 5000 });
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        mdns.stop();
        expect(mdns.isScanning).toBeFalsy();
        resolve();
      }, 1000);
    });
  }, 10000);

  test('Start discover on udp4', async () => {
    mdns.start(3000, 0, '127.0.0.1', 'udp4', true);
    expect(mdns.isScanning).toBeTruthy();
    await vi.waitFor(() => expect(sendQuerySpy).toHaveBeenCalled(), { timeout: 5000 });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
    );
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  });

  test('Start discover on udp4 without debug', () => {
    loggerLogSpy.mockClear();
    mdns.start(undefined, 0, '0.0.0.0', 'udp4', false);
    expect(mdns.isScanning).toBeTruthy();
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Mdns'));
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  });

  test('Start discover on udp6', async () => {
    mdns.start(3000, 0, '::1', 'udp6', true);
    expect(mdns.isScanning).toBeTruthy();
    // '::1' is not an interface name: depending on the platform the socket either becomes ready and sends the query, or fails to set the outgoing interface
    await vi.waitFor(
      () => {
        const failed = loggerLogSpy.mock.calls.some((call) => call[0] === LogLevel.ERROR && call[1].startsWith('Error in mDNS query service'));
        expect(sendQuerySpy.mock.calls.length > 0 || failed).toBe(true);
      },
      { timeout: 5000 },
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting MdnsScanner for shelly devices (interface ::1 bind ::1 type udp6 ip ff02::fb) for shelly devices...`);
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  });

  test('Start discover on udp6 without debug', () => {
    loggerLogSpy.mockClear();
    mdns.start(undefined, 0, '::', 'udp6', false);
    expect(mdns.isScanning).toBeTruthy();
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Mdns'));
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  });

  test('Start discover on udp6 with scannerTimeout', async () => {
    vi.useFakeTimers();
    mdns.start(3000, 0, '::1', 'udp6', true);
    expect(mdns.isScanning).toBeTruthy();

    // Let the scannerTimeout fire and stop the scanner automatically, instead of waiting 3 real seconds
    await vi.advanceTimersByTimeAsync(3000);
    expect(mdns.isScanning).toBeFalsy();
    vi.useRealTimers();
  });

  test('Stop with keepAlive', () => {
    mdns.start(undefined, 0, undefined, undefined, true);
    expect(mdns.isScanning).toBeTruthy();
    const scanner = (mdns as any).scanner;
    expect(scanner).toBeDefined();
    const removeAllListenersSpy = vi.spyOn(scanner, 'removeAllListeners');
    const destroySpy = vi.spyOn(scanner, 'stop');

    loggerLogSpy.mockClear();
    mdns.stop(true);
    expect(mdns.isScanning).toBeFalsy();
    expect((mdns as any).scanner).toBe(scanner);
    expect(removeAllListenersSpy).not.toHaveBeenCalled();
    expect(destroySpy).not.toHaveBeenCalled();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, 'Stopping MdnsScanner for shelly devices...');
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.INFO, 'Stopped MdnsScanner for shelly devices.');

    // Fully stop to clean up
    mdns.stop();
    expect(removeAllListenersSpy).toHaveBeenCalled();
    expect(destroySpy).toHaveBeenCalled();
    expect((mdns as any).scanner).toBeUndefined();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, 'Stopped MdnsScanner for shelly devices.');
  });

  test('Start discover when already scanning', () => {
    mdns.start(3000, 0, undefined, undefined, true);
    expect(mdns.isScanning).toBeTruthy();
    sendQuerySpy.mockClear();
    loggerLogSpy.mockClear();
    mdns.start(3000, 0, undefined, undefined, true);
    expect(mdns.isScanning).toBeTruthy();
    expect(sendQuerySpy).not.toHaveBeenCalled();
    expect(loggerLogSpy).not.toHaveBeenCalled();
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  });

  test('Start discover with interface', async () => {
    mdns.start(3000, 0, '127.0.0.1', 'udp4', true);
    expect(mdns.isScanning).toBeTruthy();
    await vi.waitFor(() => expect(sendQuerySpy).toHaveBeenCalled(), { timeout: 5000 });
    await new Promise<void>((resolve) => {
      setTimeout(() => {
        mdns.stop();
        expect(mdns.isScanning).toBeFalsy();
        resolve();
      }, 1000);
    });
  }, 10000);

  test('Generic response', async () => {
    // Start the mdns scanner
    mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
    expect(mdns.isScanning).toBeTruthy();
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
    );

    // Set up a promise that resolves when the listener is invoked.
    const discoveredDeviceListener: MockedFunction<DiscoveredDeviceListener> = vi.fn();
    const discoveredPromise = new Promise<DiscoveredDevice>((resolve) => {
      discoveredDeviceListener.mockImplementationOnce((device: DiscoveredDevice) => {
        resolve(device);
      });
    });
    mdns.once('discovered', discoveredDeviceListener);

    // Emit the response packet
    (mdns as any).scanner.onResponse(generic_RemoteInfo, toMdnsMessage(generic_ResponsePacket));

    // Wait for the discovered event to be processed.
    expect(await discoveredPromise).toEqual({ id: 'shellyswitch25-3494546BBF7E', host: '192.168.1.1', port: 80, gen: 1 });

    // Restart with debug disabled and emit again to cover the debug === false branches
    mdns.stop();
    mdns.start(undefined, 0, '127.0.0.1', 'udp4', false);
    expect(mdns.isScanning).toBeTruthy();
    loggerLogSpy.mockClear();
    (mdns as any).scanner.onResponse(generic_RemoteInfo, toMdnsMessage(generic_ResponsePacket));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Mdns response from'));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('response.questions'));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('response.answers'));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('response.additionals'));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('response.authorities'));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('--- end ---'));

    // Stop the mdns scanner
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  }, 10000);

  test('Debug logs the response and the query with the Matterbridge mDNS logger', async () => {
    // Start the mdns scanner with debug enabled
    mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
    expect(mdns.isScanning).toBeTruthy();
    const logMdnsMessageSpy = vi.spyOn((mdns as any).scanner, 'logMdnsMessage');

    // Messages that do not involve a shelly are not logged
    const response = toMdnsMessage(txtVariants_ResponsePacket);
    (mdns as any).scanner.onResponse(generic_RemoteInfo, response);
    const query = toMdnsMessage(generic_QueryPacket);
    (mdns as any).scanner.onQuery(generic_RemoteInfo, query);
    expect(logMdnsMessageSpy).not.toHaveBeenCalled();

    // The shelly response and the shelly query are logged
    const shellyResponse = toMdnsMessage({
      ...txtVariants_ResponsePacket,
      answers: [{ name: 'shelly1-AABBCC.local', type: 'TXT', ttl: 120, class: 'IN', flush: false, data: 'gen=2' }],
    });
    (mdns as any).scanner.onResponse(generic_RemoteInfo, shellyResponse);
    expect(logMdnsMessageSpy).toHaveBeenCalledWith(shellyResponse, mdns.log, expect.stringContaining(`Mdns response from ${ign} ${generic_RemoteInfo.address}`));

    const shellyQuery = toMdnsMessage({ ...generic_QueryPacket, questions: [{ name: '_shelly._tcp.local', type: 'PTR', class: 'IN' }] });
    (mdns as any).scanner.onQuery(generic_RemoteInfo, shellyQuery);
    expect(logMdnsMessageSpy).toHaveBeenCalledWith(shellyQuery, mdns.log, expect.stringContaining(`Mdns query from ${idn} ${generic_RemoteInfo.address}`));

    // Stop and restart without debug: nothing is logged
    mdns.stop();
    mdns.start(undefined, 0, '127.0.0.1', 'udp4', false);
    const logMdnsMessageSpyII = vi.spyOn((mdns as any).scanner, 'logMdnsMessage');
    (mdns as any).scanner.onResponse(generic_RemoteInfo, response);
    (mdns as any).scanner.onQuery(generic_RemoteInfo, query);
    expect(logMdnsMessageSpyII).not.toHaveBeenCalled();

    // Stop the mdns scanner
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  }, 10000);

  test('Generic query', async () => {
    // Start the mdns scanner
    mdns.start(undefined, 10, '127.0.0.1', 'udp4', true);
    expect(mdns.isScanning).toBeTruthy();
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Started MdnsScanner for shelly devices.`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Stopped MdnsScanner query service for shelly devices.`);

    // Set up a promise that resolves when the listener is invoked.
    const queryDeviceListener: MockedFunction<DiscoveredDeviceListener> = vi.fn();
    const queryPromise = new Promise<DiscoveredDevice>((resolve) => {
      queryDeviceListener.mockImplementationOnce((device: DiscoveredDevice) => {
        resolve(device);
      });
    });
    mdns.once('query', queryDeviceListener as any);

    // Emit the response packet
    (mdns as any).scanner.onQuery(generic_RemoteInfo, toMdnsMessage(generic_QueryPacket));

    // Wait for the discovered event to be processed.
    expect(await queryPromise).toEqual({ class: 'IN', name: '_http._tcp.local', type: 'PTR' });

    // Restart with debug disabled and emit again to cover the debug === false branches
    mdns.stop();
    mdns.start(undefined, 0, '127.0.0.1', 'udp4', false);
    expect(mdns.isScanning).toBeTruthy();
    loggerLogSpy.mockClear();
    (mdns as any).scanner.onQuery(generic_RemoteInfo, toMdnsMessage(generic_QueryPacket));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Mdns query from'));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('query.questions'));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('query.answers'));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('query.additionals'));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('query.authorities'));
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('--- end ---'));

    // Stop the mdns scanner
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Stopping MdnsScanner for shelly devices...`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Stopped MdnsScanner for shelly devices.`);
  }, 10000);

  test('Shelly gen 1', async () => {
    // Start the mdns scanner
    mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
    expect(mdns.isScanning).toBeTruthy();
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
    );

    // Set up a promise that resolves when the listener is invoked.
    const discoveredDeviceListener: MockedFunction<DiscoveredDeviceListener> = vi.fn();
    const discoveredPromise = new Promise<DiscoveredDevice>((resolve) => {
      discoveredDeviceListener.mockImplementationOnce((device: DiscoveredDevice) => {
        resolve(device);
      });
    });
    mdns.once('discovered', discoveredDeviceListener);

    // Emit the response packet
    (mdns as any).scanner.onResponse(gen1_RemoteInfo, toMdnsMessage(gen1_ResponsePacket));

    // Wait for the discovered event to be processed.
    expect(await discoveredPromise).toEqual({ id: 'shellyswitch25-3494546BBF7E', host: '192.168.1.222', port: 80, gen: 1 });

    // Stop the mdns scanner
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  }, 10000);

  test('Shelly gen 2', async () => {
    // Start the mdns scanner
    mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
    expect(mdns.isScanning).toBeTruthy();
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
    );

    // Set up a promise that resolves when the listener is invoked.
    const discoveredDeviceListener: MockedFunction<DiscoveredDeviceListener> = vi.fn();
    const discoveredPromise = new Promise<DiscoveredDevice>((resolve) => {
      discoveredDeviceListener.mockImplementationOnce((device: DiscoveredDevice) => {
        resolve(device);
      });
    });
    mdns.once('discovered', discoveredDeviceListener);

    // Emit the response packet
    (mdns as any).scanner.onResponse(gen2_RemoteInfo, toMdnsMessage(gen2_ResponsePacket));

    // Wait for the discovered event to be processed.
    expect(await discoveredPromise).toEqual({ id: 'shellyplus2pm-30C92286CB68', host: '192.168.1.228', port: 80, gen: 2 });

    // Stop the mdns scanner
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  }, 10000);

  test('Shelly gen 3', async () => {
    // Start the mdns scanner
    mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
    expect(mdns.isScanning).toBeTruthy();
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
    );

    // Set up a promise that resolves when the listener is invoked.
    const discoveredDeviceListener: MockedFunction<DiscoveredDeviceListener> = vi.fn();
    const discoveredPromise = new Promise<DiscoveredDevice>((resolve) => {
      discoveredDeviceListener.mockImplementationOnce((device: DiscoveredDevice) => {
        resolve(device);
      });
    });
    mdns.once('discovered', discoveredDeviceListener);

    // Emit the response packet
    (mdns as any).scanner.onResponse(gen3_RemoteInfo, toMdnsMessage(gen3_ResponsePacket));

    // Wait for the discovered event to be processed.
    expect(await discoveredPromise).toEqual({ id: 'shellypmminig3-84FCE63957F4', host: '192.168.1.220', port: 80, gen: 3 });

    // Stop the mdns scanner
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  }, 10000);

  test('Shelly shelly1minig4', async () => {
    const deviceId = 'shelly1minig4-7C2C67643858';
    const deviceIp = '10.101.7.248';
    const devicePort = 80;
    const deviceGen = 4;
    const remoteInfo: RemoteInfo = { address: deviceIp, family: 'IPv4', port: 5353, size: 0 };

    // Set up a promise that resolves when the listener is invoked.
    const discoveredDeviceListener: MockedFunction<DiscoveredDeviceListener> = vi.fn();
    const discoveredPromise = new Promise<DiscoveredDevice>((resolve) => {
      discoveredDeviceListener.mockImplementationOnce((device: DiscoveredDevice) => {
        resolve(device);
      });
    });

    mdns.once('discovered', discoveredDeviceListener);
    mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
    expect(mdns.isScanning).toBeTruthy();
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
    );
    const responsePacket: any = loadResponse(deviceId);
    expect(responsePacket).not.toBeUndefined();
    if (!responsePacket) return;
    (mdns as any).scanner.onResponse(remoteInfo, toMdnsMessage(responsePacket));
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();

    // Wait for the discovered event to be processed.
    expect(await discoveredPromise).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });

    expect((mdns as any).devices.has(deviceIp)).toBeTruthy();
    expect((mdns as any).devices.get(deviceIp)).toBe(deviceIp);
    expect((mdns as any).discoveredDevices.has(deviceId)).toBeTruthy();
    expect((mdns as any).discoveredDevices.get(deviceId)).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`Mdns response from ${ign} ${remoteInfo.address} family ${remoteInfo.family} port ${remoteInfo.port} ${rs}${db}`),
    );
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.ERROR, expect.anything());
    expect(discoveredDeviceListener).toHaveBeenCalledWith({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
  }, 5000);

  test('Clear discovered', async () => {
    (mdns as any).devices.clear();
    (mdns as any).discoveredDevices.clear();
    expect((mdns as any).devices.size).toBe(0);
    expect((mdns as any).discoveredDevices.size).toBe(0);
  }, 5000);

  test('Run multiple test gen 1', async () => {
    const tests = [
      { id: 'shelly1-34945472A643', host: '192.168.70.6', port: 80, gen: 1 },
      { id: 'shelly1l-E8DB84AAD781', host: '192.168.70.9', port: 80, gen: 1 },
      { id: 'shellybulbduo-3494546BA551', host: '192.168.68.87', port: 80, gen: 1 },
      { id: 'shellybutton1-485519F31EA3', host: '192.168.70.13', port: 80, gen: 1 },
      { id: 'shellycolorbulb-485519EE12A7', host: '192.168.1.155', port: 80, gen: 1 },
      { id: 'shellydimmer2-98CDAC0D01BB', host: '192.168.70.26', port: 80, gen: 1 },
      { id: 'shellydw2-483FDA825476', host: '192.168.70.16', port: 80, gen: 1 },
      { id: 'shellyem3-485519D732F4', host: '192.168.68.62', port: 80, gen: 1 },
      { id: 'shellyflood-EC64C9C1DA9A', host: '192.168.70.14', port: 80, gen: 1 },
      { id: 'shellygas-7C87CEBCECE4', host: '192.168.68.165', port: 80, gen: 1 },
      { id: 'shellyht-703523', host: '192.168.70.15', port: 80, gen: 1 },
      { id: 'shellymotion2-8CF68108A6F5', host: '192.168.70.17', port: 80, gen: 1 },
      { id: 'shellymotionsensor-60A42386E566', host: '192.168.70.10', port: 80, gen: 1 },
      { id: 'shellyplug-s-C38EAB', host: '192.168.68.75', port: 80, gen: 1 },
      { id: 'shellyrgbw2-EC64C9D199AD', host: '192.168.68.53', port: 80, gen: 1 },
      { id: 'shellyrgbw2-EC64C9D3FFEF', host: '192.168.68.54', port: 80, gen: 1 },
      { id: 'shellyswitch25-3494546BBF7E', host: '192.168.68.61', port: 80, gen: 1 },
      { id: 'shellyswitch25-3494547BF36C', host: '192.168.68.70', port: 80, gen: 1 },
      { id: 'shellytrv-60A423D0E032', host: '192.168.24.122', port: 80, gen: 1 },
    ];

    for (const test of tests) {
      vi.clearAllMocks();

      const deviceId = test.id;
      const deviceIp = test.host;
      const devicePort = test.port;
      const deviceGen = test.gen;
      const remoteInfo: RemoteInfo = { address: deviceIp, family: 'IPv4', port: 5353, size: 0 };

      // Set up a promise that resolves when the listener is invoked.
      const discoveredDeviceListener: MockedFunction<DiscoveredDeviceListener> = vi.fn();
      const discoveredPromise = new Promise<DiscoveredDevice>((resolve) => {
        discoveredDeviceListener.mockImplementationOnce((device: DiscoveredDevice) => {
          resolve(device);
        });
      });

      mdns.once('discovered', discoveredDeviceListener);
      mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
      expect(mdns.isScanning).toBeTruthy();
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
      );
      const responsePacket: any = loadResponse(deviceId);
      expect(responsePacket).not.toBeUndefined();
      if (!responsePacket) return;
      (mdns as any).scanner.onResponse(remoteInfo, toMdnsMessage(responsePacket));
      mdns.stop();
      expect(mdns.isScanning).toBeFalsy();

      // Wait for the discovered event to be processed.
      expect(await discoveredPromise).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });

      expect((mdns as any).devices.has(deviceIp)).toBeTruthy();
      expect((mdns as any).devices.get(deviceIp)).toBe(deviceIp);
      expect((mdns as any).discoveredDevices.has(deviceId)).toBeTruthy();
      expect((mdns as any).discoveredDevices.get(deviceId)).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        expect.stringContaining(`Mdns response from ${ign} ${remoteInfo.address} family ${remoteInfo.family} port ${remoteInfo.port} ${rs}${db}`),
      );
      expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.ERROR, expect.anything());
      expect(discoveredDeviceListener).toHaveBeenCalledWith({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
    }
  }, 5000);

  test('Run multiple test gen 2 plus', async () => {
    const tests = [
      { id: 'shelly1mini-348518E0E804', host: '192.168.68.68', port: 80, gen: 2 },
      { id: 'shelly1pmmini-348518E04D44', host: '192.168.68.96', port: 80, gen: 2 },
      { id: 'shellyblugw-B0B21CFAAD18', host: '192.168.68.94', port: 80, gen: 2 },
      { id: 'shellywalldisplay-00082261E102', host: '192.168.68.89', port: 80, gen: 2 },

      { id: 'shellyplus010v-80646FE1FAC4', host: '192.168.68.74', port: 80, gen: 2 },
      { id: 'shellyplus1-E465B8F3028C', host: '192.168.68.76', port: 80, gen: 2 },
      { id: 'shellyplus1pm-441793D69718', host: '192.168.68.67', port: 80, gen: 2 },
      { id: 'shellyplus2pm-30C922810DA0', host: '192.168.70.23', port: 80, gen: 2 },
      { id: 'shellyplus2pm-30C92286CB68', host: '192.168.70.22', port: 80, gen: 2 },
      { id: 'shellyplus2pm-5443B23D81F8', host: '192.168.68.90', port: 80, gen: 2 },
      { id: 'shellyplus2pm-C4D8D5517C68', host: '192.168.68.86', port: 80, gen: 2 },
      { id: 'shellyplusi4-CC7B5C8AEA2C', host: '192.168.68.98', port: 80, gen: 2 },
      { id: 'shellyplusi4-D48AFC41B6F4', host: '192.168.68.93', port: 80, gen: 2 },
      { id: 'shellyplusplugs-E86BEAEAA000', host: '192.168.68.78', port: 80, gen: 2 },
      { id: 'shellyplusrgbwpm-A0A3B35C7024', host: '192.168.68.99', port: 80, gen: 2 },
      { id: 'shellyplusrgbwpm-ECC9FF4CEAF0', host: '192.168.68.80', port: 80, gen: 2 },
      { id: 'shellyplussmoke-E08CFE8BD798', host: '192.168.70.29', port: 80, gen: 2 },
    ];

    for (const test of tests) {
      vi.clearAllMocks();

      const deviceId = test.id;
      const deviceIp = test.host;
      const devicePort = test.port;
      const deviceGen = test.gen;
      const remoteInfo: RemoteInfo = { address: deviceIp, family: 'IPv4', port: 5353, size: 0 };

      // Set up a promise that resolves when the listener is invoked.
      const discoveredDeviceListener: MockedFunction<DiscoveredDeviceListener> = vi.fn();
      const discoveredPromise = new Promise<DiscoveredDevice>((resolve) => {
        discoveredDeviceListener.mockImplementationOnce((device: DiscoveredDevice) => {
          resolve(device);
        });
      });

      mdns.once('discovered', discoveredDeviceListener);
      mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
      expect(mdns.isScanning).toBeTruthy();
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
      );
      const responsePacket: any = loadResponse(deviceId);
      expect(responsePacket).not.toBeUndefined();
      if (!responsePacket) return;
      (mdns as any).scanner.onResponse(remoteInfo, toMdnsMessage(responsePacket));
      mdns.stop();
      expect(mdns.isScanning).toBeFalsy();

      // Wait for the discovered event to be processed.
      expect(await discoveredPromise).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });

      expect((mdns as any).devices.has(deviceIp)).toBeTruthy();
      expect((mdns as any).devices.get(deviceIp)).toBe(deviceIp);
      expect((mdns as any).discoveredDevices.has(deviceId)).toBeTruthy();
      expect((mdns as any).discoveredDevices.get(deviceId)).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        expect.stringContaining(`Mdns response from ${ign} ${remoteInfo.address} family ${remoteInfo.family} port ${remoteInfo.port} ${rs}${db}`),
      );
      expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.ERROR, expect.anything());
      expect(discoveredDeviceListener).toHaveBeenCalledWith({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
    }
  }, 5000);

  test('Run multiple test gen 2 pro', async () => {
    const tests = [
      { id: 'shellypro1pm-EC6260927F7C', host: '192.168.68.73', port: 80, gen: 2 },
      { id: 'shellypro2cover-0CB815FC11B4', host: '192.168.68.104', port: 80, gen: 2 },
      { id: 'shellypro2pm-EC62608C9C00', host: '192.168.68.82', port: 80, gen: 2 },
      { id: 'shellypro3em-A0DD6CA0C27C', host: '192.168.68.50', port: 80, gen: 2 },
      { id: 'shellypro4pm-34987A67D7D0', host: '192.168.68.52', port: 80, gen: 2 },
      { id: 'shellyprodm1pm-34987A4957C4', host: '192.168.68.88', port: 80, gen: 2 },
      { id: 'shellyproem50-A0DD6CA09158', host: '192.168.70.24', port: 80, gen: 2 },
    ];

    for (const test of tests) {
      vi.clearAllMocks();

      const deviceId = test.id;
      const deviceIp = test.host;
      const devicePort = test.port;
      const deviceGen = test.gen;
      const remoteInfo: RemoteInfo = { address: deviceIp, family: 'IPv4', port: 5353, size: 0 };

      // Set up a promise that resolves when the listener is invoked.
      const discoveredDeviceListener: MockedFunction<DiscoveredDeviceListener> = vi.fn();
      const discoveredPromise = new Promise<DiscoveredDevice>((resolve) => {
        discoveredDeviceListener.mockImplementationOnce((device: DiscoveredDevice) => {
          resolve(device);
        });
      });

      mdns.once('discovered', discoveredDeviceListener);
      mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
      expect(mdns.isScanning).toBeTruthy();
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
      );
      const responsePacket: any = loadResponse(deviceId);
      expect(responsePacket).not.toBeUndefined();
      if (!responsePacket) return;
      (mdns as any).scanner.onResponse(remoteInfo, toMdnsMessage(responsePacket));
      mdns.stop();
      expect(mdns.isScanning).toBeFalsy();

      // Wait for the discovered event to be processed.
      expect(await discoveredPromise).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });

      expect((mdns as any).devices.has(deviceIp)).toBeTruthy();
      expect((mdns as any).devices.get(deviceIp)).toBe(deviceIp);
      expect((mdns as any).discoveredDevices.has(deviceId)).toBeTruthy();
      expect((mdns as any).discoveredDevices.get(deviceId)).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        expect.stringContaining(`Mdns response from ${ign} ${remoteInfo.address} family ${remoteInfo.family} port ${remoteInfo.port} ${rs}${db}`),
      );
      expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.ERROR, expect.anything());
      expect(discoveredDeviceListener).toHaveBeenCalledWith({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
    }
  }, 5000);

  test('Run multiple test gen 3', async () => {
    const tests = [
      { id: 'shelly1g3-34B7DACAC830', host: '192.168.70.7', port: 80, gen: 3 },
      { id: 'shelly1minig3-543204547478', host: '192.168.70.5', port: 80, gen: 3 },
      { id: 'shelly1pmg3-34B7DAC68344', host: '192.168.68.79', port: 80, gen: 3 },
      { id: 'shelly1pmminig3-543204519264', host: '192.168.68.92', port: 80, gen: 3 },
      { id: 'shelly2pmg3-34CDB0770C4C', host: '192.168.68.72', port: 80, gen: 3 },
      { id: 'shellyblugwg3-34CDB077BCD4', host: '192.168.68.51', port: 80, gen: 3 },
      { id: 'shellyddimmerg3-84FCE636832C', host: '192.168.68.97', port: 80, gen: 3 },
      { id: 'shellyemg3-84FCE636582C', host: '192.168.68.81', port: 80, gen: 3 },
      { id: 'shellyhtg3-3030F9EC8468', host: '192.168.70.12', port: 80, gen: 3 },
      { id: 'shellyi4g3-5432045661B4', host: '192.168.68.85', port: 80, gen: 3 },
      { id: 'shellyplugsg3-8CBFEAA133F0', host: '192.168.68.84', port: 80, gen: 3 },
      { id: 'shellypmminig3-84FCE63957F4', host: '192.168.68.77', port: 80, gen: 3 },
      { id: 'shellyshutter-E4B063D64578', host: '192.168.68.60', port: 80, gen: 3 },
    ];

    for (const test of tests) {
      vi.clearAllMocks();

      const deviceId = test.id;
      const deviceIp = test.host;
      const devicePort = test.port;
      const deviceGen = test.gen;
      const remoteInfo: RemoteInfo = { address: deviceIp, family: 'IPv4', port: 5353, size: 0 };

      // Set up a promise that resolves when the listener is invoked.
      const discoveredDeviceListener: MockedFunction<DiscoveredDeviceListener> = vi.fn();
      const discoveredPromise = new Promise<DiscoveredDevice>((resolve) => {
        discoveredDeviceListener.mockImplementationOnce((device: DiscoveredDevice) => {
          resolve(device);
        });
      });

      mdns.once('discovered', discoveredDeviceListener);
      mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
      expect(mdns.isScanning).toBeTruthy();
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
      );
      const responsePacket: any = loadResponse(deviceId);
      expect(responsePacket).not.toBeUndefined();
      if (!responsePacket) return;
      (mdns as any).scanner.onResponse(remoteInfo, toMdnsMessage(responsePacket));
      mdns.stop();
      expect(mdns.isScanning).toBeFalsy();

      // Wait for the discovered event to be processed.
      expect(await discoveredPromise).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });

      expect((mdns as any).devices.has(deviceIp)).toBeTruthy();
      expect((mdns as any).devices.get(deviceIp)).toBe(deviceIp);
      expect((mdns as any).discoveredDevices.has(deviceId)).toBeTruthy();
      expect((mdns as any).discoveredDevices.get(deviceId)).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        expect.stringContaining(`Mdns response from ${ign} ${remoteInfo.address} family ${remoteInfo.family} port ${remoteInfo.port} ${rs}${db}`),
      );
      expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.ERROR, expect.anything());
      expect(discoveredDeviceListener).toHaveBeenCalledWith({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
    }
  }, 5000);

  test('Run multiple test gen 4', async () => {
    const tests = [
      // On site
      { id: 'shelly1g4-A085E3BCA4C8', host: '192.168.70.1', port: 80, gen: 4 },
      { id: 'shelly1pmg4-A085E3BD0544', host: '192.168.70.3', port: 80, gen: 4 },
      { id: 'shelly1minig4-A085E3BB944C', host: '192.168.70.2', port: 80, gen: 4 },
      { id: 'shelly1pmminig4-CCBA97C64580', host: '192.168.70.4', port: 80, gen: 4 },
      { id: 'shellyemminig4-D885ACEF41A8', host: '192.168.68.64', port: 80, gen: 4 },
      { id: 'shelly2pmg4-98A316721128', host: '192.168.68.63', port: 80, gen: 4 },
      { id: 'shellypstripg4-D885ACE52518', host: '192.168.68.57', port: 80, gen: 4 },
      { id: 'shellyfloodg4-D885ACE9173C', host: '192.168.70.28', port: 80, gen: 4 },
      // Shelly HQ
      { id: 'shellyi4g4-F0F5BD287ACC', host: '10.101.5.95', port: 80, gen: 4 },
      { id: 'shellyplugusg4-7C2C67642A88', host: '10.101.6.97', port: 80, gen: 4 },
    ];

    for (const test of tests) {
      vi.clearAllMocks();

      const deviceId = test.id;
      const deviceIp = test.host;
      const devicePort = test.port;
      const deviceGen = test.gen;
      const remoteInfo: RemoteInfo = { address: deviceIp, family: 'IPv4', port: 5353, size: 0 };

      // Set up a promise that resolves when the listener is invoked.
      const discoveredDeviceListener: MockedFunction<DiscoveredDeviceListener> = vi.fn();
      const discoveredPromise = new Promise<DiscoveredDevice>((resolve) => {
        discoveredDeviceListener.mockImplementationOnce((device: DiscoveredDevice) => {
          resolve(device);
        });
      });

      mdns.once('discovered', discoveredDeviceListener);
      mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
      expect(mdns.isScanning).toBeTruthy();
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        `Starting MdnsScanner for shelly devices (interface 127.0.0.1 bind 127.0.0.1 type udp4 ip 224.0.0.251) for shelly devices...`,
      );
      const responsePacket: any = loadResponse(deviceId);
      expect(responsePacket).not.toBeUndefined();
      if (!responsePacket) return;
      (mdns as any).scanner.onResponse(remoteInfo, toMdnsMessage(responsePacket));
      mdns.stop();
      expect(mdns.isScanning).toBeFalsy();

      // Wait for the discovered event to be processed.
      expect(await discoveredPromise).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });

      expect((mdns as any).devices.has(deviceIp)).toBeTruthy();
      expect((mdns as any).devices.get(deviceIp)).toBe(deviceIp);
      expect((mdns as any).discoveredDevices.has(deviceId)).toBeTruthy();
      expect((mdns as any).discoveredDevices.get(deviceId)).toEqual({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
      expect(loggerLogSpy).toHaveBeenCalledWith(
        LogLevel.INFO,
        expect.stringContaining(`Mdns response from ${ign} ${remoteInfo.address} family ${remoteInfo.family} port ${remoteInfo.port} ${rs}${db}`),
      );
      expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.ERROR, expect.anything());
      expect(discoveredDeviceListener).toHaveBeenCalledWith({ id: deviceId, host: deviceIp, port: devicePort, gen: deviceGen });
    }
  }, 5000);

  test('Decode wire messages', () => {
    mdns.start(undefined, 0, undefined, undefined, true);
    const scanner = (mdns as any).scanner;
    const rinfo: RemoteInfo = { address: '192.168.1.200', family: 'IPv4', port: 5353, size: 0 };

    // Query: header (id 0, flags 0, 1 question) + _http._tcp.local PTR IN
    const query = Buffer.concat([
      Buffer.from([0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]),
      scanner.encodeDnsName('_http._tcp.local'),
      Buffer.from([0, DnsRecordType.PTR, 0, DnsClass.IN]),
    ]);
    const queryListener = vi.fn();
    mdns.once('query', queryListener);
    scanner.onMessage(query, rinfo);
    expect(queryListener).toHaveBeenCalledWith({ type: 'PTR', name: '_http._tcp.local', class: 'IN' });

    // Response: header (QR|AA, 1 answer) + shellywire-AABBCCDDEEFF.local A 192.168.1.200
    const answer = scanner.encodeResourceRecord({
      name: 'shellywire-AABBCCDDEEFF.local',
      rtype: DnsRecordType.A,
      rclass: DnsClass.IN,
      ttl: 120,
      rdata: scanner.encodeA('192.168.1.200'),
    });
    const response = Buffer.concat([Buffer.from([0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0]), answer]);
    const discoveredListener = vi.fn();
    mdns.once('discovered', discoveredListener);
    scanner.onMessage(response, rinfo);
    expect(discoveredListener).toHaveBeenCalledWith({ id: 'shellywire-AABBCCDDEEFF', host: '192.168.1.200', port: 80, gen: 1 });

    // Malformed message: logged at debug level and ignored
    scanner.onMessage(Buffer.from([1, 2, 3]), rinfo);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Error decoding mDNS message from'));

    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  });

  test('Empty messages and discovery without debug', () => {
    mdns.start(undefined, 0, undefined, undefined, false);
    const scanner = (mdns as any).scanner;
    const rinfo: RemoteInfo = { address: '192.168.1.201', family: 'IPv4', port: 5353, size: 0 };

    // Messages without sections: nothing is discovered and no query event is emitted
    const discoveredListener = vi.fn();
    const queryListener = vi.fn();
    mdns.on('discovered', discoveredListener);
    mdns.on('query', queryListener);
    const empty = { ...toMdnsMessage({}), questions: undefined, answers: undefined, authorities: undefined, additionals: undefined };
    scanner.onResponse(rinfo, { ...empty, qr: 1 });
    scanner.onQuery(rinfo, empty);
    expect(discoveredListener).not.toHaveBeenCalled();
    expect(queryListener).not.toHaveBeenCalled();

    // A new device discovered without debug: the response is not saved
    scanner.onResponse(rinfo, toMdnsMessage({ type: 'response', answers: [{ name: 'shellynodebug-AABBCCDDEE01.local', type: 'A', data: '192.168.1.201' }] }));
    expect(discoveredListener).toHaveBeenCalledWith({ id: 'shellynodebug-AABBCCDDEE01', host: '192.168.1.201', port: 80, gen: 1 });
    expect(saveResponseSpy).not.toHaveBeenCalled();

    mdns.off('discovered', discoveredListener);
    mdns.off('query', queryListener);
    mdns.stop();
    expect(mdns.isScanning).toBeFalsy();
  });

  test('Log discovered', () => {
    expect((mdns as any).devices.size).toBeGreaterThanOrEqual(58);
    expect((mdns as any).discoveredDevices.size).toBeGreaterThanOrEqual(58);
    const size = mdns.logPeripheral();
    expect(size).toBeGreaterThanOrEqual(61);
  });

  test('Send query', async () => {
    sendQuerySpy.mockRestore();
    const sendQuerySpyII = vi.spyOn(MdnsScanner.prototype, 'sendQuery');

    vi.useFakeTimers();

    mdns.start(120000, 0, undefined, undefined, true);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting MdnsScanner for shelly devices...`);
    await vi.waitFor(() => expect(sendQuerySpyII).toHaveBeenCalled(), { timeout: 5000 });

    (mdns as any).scanner.emit('error', new Error('Jest test'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, `Error in mDNS query service: Jest test`);

    vi.advanceTimersByTime(65 * 1000);
    expect(sendQuerySpyII).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(65 * 1000);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Stopped MdnsScanner for shelly devices.`);

    vi.useRealTimers();
  });

  test('Listen only and debug a query without questions', () => {
    mdns.start(undefined, 0, '127.0.0.1', 'udp4', true);
    const scanner = (mdns as any).scanner;
    const rinfo: RemoteInfo = { address: '192.168.1.201', family: 'IPv4', port: 5353, size: 0 };

    // With sendQueries disabled sendQuery() sends nothing
    const scannerSendQuerySpy = vi.spyOn(scanner, 'sendQuery').mockImplementation(() => {});
    mdns.sendQueries = false;
    mdns.sendQuery();
    expect(scannerSendQuerySpy).not.toHaveBeenCalled();
    mdns.sendQueries = true;

    // In debug mode a query without questions is not logged
    const logMdnsMessageSpy = vi.spyOn(scanner, 'logMdnsMessage');
    scanner.onQuery(rinfo, { ...toMdnsMessage({}), questions: undefined });
    expect(logMdnsMessageSpy).not.toHaveBeenCalled();

    mdns.stop();
  });

  test('Save response', async () => {
    expect(mdns).not.toBeUndefined();
    expect(mdns.isScanning).toBeFalsy();
    saveResponseSpy.mockRestore();
    await (mdns as any).saveResponse('shellyswitch25-3494546BBF7E', gen1_ResponsePacket);
    await (mdns as any).saveResponse('shellyplus2pm-30C92286CB68', gen2_ResponsePacket);
    await (mdns as any).saveResponse('shellypmminig3-84FCE63957F4', gen3_ResponsePacket);
    await expect((mdns as any).saveResponse('\\ / : * ? " < > |-84FCE63957F4', gen3_ResponsePacket)).rejects.toThrow();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Successfully created directory temp`);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      `Saved shellyId ${hk}shellyswitch25-3494546BBF7E${db} response file ${CYAN}${path.join((mdns as any)._dataPath, `shellyswitch25-3494546BBF7E.mdns.json`)}${db}`,
    );
  });

  test('Save response with all TXT data variants', async () => {
    const message = toMdnsMessage(txtVariants_ResponsePacket);
    await (mdns as any).saveResponse('txt-variants-test', message);
    const saved = JSON.parse(readFileSync(path.join((mdns as any)._dataPath, 'txt-variants-test.mdns.json'), 'utf8'));

    // TXT data is saved as an array of strings for every legacy shape (Buffer, string, Array)
    expect(saved.answers[0].data).toEqual(['answer-buffer']);
    expect(saved.answers[1].data).toEqual(['answer-string']);
    expect(saved.answers[2].data).toEqual(['answer-array-buffer', 'answer-array-string']);
    expect(saved.additionals[0].data).toEqual(['additional-buffer']);
    expect(saved.additionals[1].data).toEqual(['additional-string']);
    expect(saved.additionals[2].data).toEqual(['additional-array-buffer', 'additional-array-string']);
  });
});
