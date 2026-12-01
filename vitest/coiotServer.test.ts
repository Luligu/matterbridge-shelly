/**
 * @file vitest/coiotServer.test.ts
 * @description This file contains the tests for the CoiotServer class.
 * @author Luca Liguori
 */

import type { RemoteInfo } from 'node:dgram';
import { once } from 'node:events';
import { promises as fs, readFileSync } from 'node:fs';
import path from 'node:path';

import {
  Coap,
  type CoapMessage,
  COAP_MULTICAST_IPV4_ADDRESS,
  COAP_OPTION_URI_PATH,
  COAP_OPTION_URI_QUERY,
  COIOT_OPTION_DEVID,
  COIOT_OPTION_SERIAL,
  COIOT_OPTION_VALIDITY,
} from 'matterbridge/dgram';
import { CYAN, db, hk, LogLevel, nf, zb } from 'matterbridge/logger';
import { flushAsync } from 'matterbridge/test-utils';
import { HOMEDIR, loggerLogSpy, setupTest } from 'matterbridge/test-utils/vitest';
import { waiter } from 'matterbridge/utils';

import { CoiotServer } from '../src/coiotServer.js';

const NAME = 'Coiot';

// Setup the test environment
await setupTest(NAME, false);

const msg = {
  payloadD: {
    blk: [
      { I: 1, D: 'light_0' },
      { I: 2, D: 'input_0' },
      { I: 3, D: 'input_1' },
      { I: 4, D: 'device' },
    ],
    sen: [
      { I: 9103, T: 'EVC', D: 'cfgChanged', R: 'U16', L: 4 },
      { I: 1101, T: 'S', D: 'output', R: '0/1', L: 1 },
      { I: 5101, T: 'S', D: 'brightness', R: '1/100', L: 1 },
      { I: 2101, T: 'S', D: 'input', R: '0/1', L: 2 },
      { I: 2102, T: 'EV', D: 'inputEvent', R: ['S/L', ''], L: 2 },
      { I: 2103, T: 'EVC', D: 'inputEventCnt', R: 'U16', L: 2 },
      { I: 2201, T: 'S', D: 'input', R: '0/1', L: 3 },
      { I: 2202, T: 'EV', D: 'inputEvent', R: ['S/L', ''], L: 3 },
      { I: 2203, T: 'EVC', D: 'inputEventCnt', R: 'U16', L: 3 },
      { I: 4101, T: 'P', D: 'power', U: 'W', R: ['0/230', '-1'], L: 1 },
      { I: 4103, T: 'E', D: 'energy', U: 'Wmin', R: ['U32', '-1'], L: 1 },
      { I: 6102, T: 'A', D: 'overpower', R: ['0/1', '-1'], L: 1 },
      { I: 6109, T: 'P', D: 'overpowerValue', U: 'W', R: ['U32', '-1'], L: 1 },
      { I: 6104, T: 'A', D: 'loadError', R: '0/1', L: 1 },
      { I: 3104, T: 'T', D: 'deviceTemp', U: 'C', R: ['-40/300', '999'], L: 4 },
      { I: 3105, T: 'T', D: 'deviceTemp', U: 'F', R: ['-40/572', '999'], L: 4 },
      { I: 6101, T: 'A', D: 'overtemp', R: ['0/1', '-1'], L: 4 },
      { I: 9101, T: 'S', D: 'mode', R: 'color/white', L: 4 },
    ],
  },
  payloadS: {
    G: [
      [0, 9103, 0],
      [0, 1101, 0],
      [0, 5101, 100],
      [0, 2101, 0],
      [0, 2102, ''],
      [0, 2103, 0],
      [0, 2201, 0],
      [0, 2202, ''],
      [0, 2203, 0],
      [0, 4101, 0],
      [0, 4103, 0],
      [0, 6102, 0],
      [0, 6109, 0],
      [0, 6104, 0],
      [0, 3104, 47.48],
      [0, 3105, 117.46],
      [0, 6101, 0],
      [0, 9101, 'white'],
    ],
  },
  payload: {},
  options: [
    { name: 'Uri-Path', value: '' },
    { name: 'Uri-Path', value: '' },
    { name: '3332', value: 'SHDM-2#98CDAC0D01BB#2' },
    { name: '3412', value: 38400 },
    { name: '3420', value: 46377 },
  ],
  code: '2.05',
  method: undefined,
  headers: { '3332': 'SHDM-2#98CDAC0D01BB#2', '3412': 38400, '3420': 46377 },
  url: '/cit/s',
  rsinfo: { address: '192.168.1.219', family: 'IPv4', port: 5683, size: 281 },
  outSocket: { address: '0.0.0.0', family: 'IPv4', port: 63375 },
};

describe('Coap scanner', () => {
  const shelly = { username: 'admin', password: 'tango' } as any;
  const coapServer = new CoiotServer(shelly, LogLevel.DEBUG, { coapPort: 5684 });

  async function createPeer(): Promise<Coap> {
    const peer = new Coap('TestCoapPeer', COAP_MULTICAST_IPV4_ADDRESS, 0, 'udp4');
    peer.onListening = (): void => {
      // The test peer uses the UDP socket directly.
    };
    const listening = once(peer, 'listening');
    peer.socket.bind(0, '0.0.0.0');
    await listening;
    return peer;
  }

  /**
   * Starts a CoIoT server on an ephemeral port instead of 5683.
   *
   * @param {CoiotServer} server - The server to start.
   */
  async function startOnEphemeralPort(server: CoiotServer): Promise<void> {
    const start = Coap.prototype.start;
    const bind = vi.spyOn(Coap.prototype, 'start').mockImplementationOnce(function (this: Coap): void {
      this.multicastPort = 0;
      start.call(this);
    });
    try {
      const started = once(server, 'started');
      server.start();
      await started;
    } finally {
      bind.mockRestore();
    }
  }

  function loadResponse(shellyId: string, uri: 'citd' | 'cits'): any {
    (coapServer as any).deviceDescription.clear();
    (coapServer as any).deviceSerial.clear();
    (coapServer as any).deviceValidityTimeout.clear();
    (coapServer as any).deviceId.clear();
    (coapServer as any).deviceId.set('192.168.1.100', shellyId);
    msg.rsinfo.address = '192.168.1.100';
    msg.url = uri === 'citd' ? '/cit/d' : '/cit/s';
    const responseFile = path.join('src', 'mock', `${shellyId}.coap.${uri}.json`);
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

  const parseShellyMessageSpy = vi.spyOn(CoiotServer.prototype as any, 'parseShellyMessage');
  const dimmerIp = '192.168.70.26';

  beforeEach(() => {
    // Clear all mocks
    vi.clearAllMocks();
  });

  afterEach(() => {
    //
  });

  afterAll(async () => {
    // Wait a bit to ensure all async operations are done
    await flushAsync();
    // Restore all mocks
    vi.restoreAllMocks();
  });

  test('Create the coapServer', () => {
    expect(coapServer).not.toBeUndefined();
    expect(coapServer).toBeInstanceOf(CoiotServer);
  });

  test('Not starting to listen', () => {
    expect(coapServer.isListening).toBeFalsy();
  });

  test('Data path', async () => {
    expect((coapServer as any)._dataPath).toBe('temp');
    coapServer.dataPath = HOMEDIR;
    expect((coapServer as any)._dataPath).toBe(HOMEDIR);
    try {
      await fs.mkdir((coapServer as any)._dataPath, { recursive: true });
    } catch (err) {
      //
    }
  });

  test('saveResponse', async () => {
    await expect((coapServer as any).saveResponse('test.json', {})).resolves.toBeUndefined();
    vi.spyOn(JSON, 'stringify').mockImplementationOnce(() => {
      throw new Error('Test error');
    });
    await expect((coapServer as any).saveResponse('test.json', {})).rejects.toThrow();
  });

  test('Parse message from an unknown host', () => {
    msg.rsinfo.address = '192.168.70.254';
    expect((coapServer as any).parseShellyMessage(msg)).toBeUndefined();
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
  });

  test('Parse status message', async () => {
    (coapServer as any).deviceId.set(dimmerIp, 'shellydimmer2-98CDAC0D01BB');
    msg.rsinfo.address = dimmerIp;
    msg.payload = JSON.stringify(msg.payloadS);
    msg.url = '/cit/s';
    const data = (coapServer as any).parseShellyMessage(msg);
    expect(data).toEqual({});
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}${dimmerIp}${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`deviceId: ${CYAN}shellydimmer2-98CDAC0D01BB${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`deviceModel: ${CYAN}SHDM-2${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`deviceMac: ${CYAN}98CDAC0D01BB${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`protocolRevision: ${CYAN}2${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`No coap description found for ${hk}SHDM-2${nf} id ${hk}shellydimmer2-98CDAC0D01BB${nf} host ${zb}${dimmerIp}${nf} fetching it...`),
    );
  });

  test('Parse status message serial not changed', async () => {
    (coapServer as any).deviceId.set(dimmerIp, 'shellydimmer2-98CDAC0D01BB');
    msg.rsinfo.address = dimmerIp;
    msg.payload = JSON.stringify(msg.payloadS);
    msg.url = '/cit/s';
    const data = (coapServer as any).parseShellyMessage(msg);
    expect(data).toBeUndefined();
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      expect.stringContaining(`No updates (serial not changed) for device ${hk}shellydimmer2-98CDAC0D01BB${db} host ${zb}${dimmerIp}${db}`),
    );
  });

  test('Parse status message serial changed', async () => {
    (coapServer as any).deviceId.set(dimmerIp, 'shellydimmer2-98CDAC0D01BB');
    msg.headers[3420] = 123456789;
    msg.rsinfo.address = dimmerIp;
    msg.payload = 'not a json';
    msg.url = '/cit/s';
    const data = (coapServer as any).parseShellyMessage(msg);
    expect(data).toBeDefined();
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      expect.stringContaining(`No coap description found for ${hk}SHDM-2${nf} id ${hk}shellydimmer2-98CDAC0D01BB${nf} host ${zb}${dimmerIp}${nf} fetching it...`),
    );
  });

  test('Parse wrong description message', async () => {
    (coapServer as any).deviceId.set(dimmerIp, 'shellydimmer2-98CDAC0D01BB');
    msg.rsinfo.address = dimmerIp;
    msg.payload = 'not a json';
    msg.url = '/cit/d';
    const data = (coapServer as any).parseShellyMessage(msg);
    expect(data).toEqual([]);
  });

  test('Parse description message', async () => {
    (coapServer as any).deviceId.set(dimmerIp, 'shellydimmer2-98CDAC0D01BB');
    msg.rsinfo.address = dimmerIp;
    msg.payload = JSON.stringify(msg.payloadD);
    msg.url = '/cit/d';
    const data = (coapServer as any).parseShellyMessage(msg);
    expect(data).toEqual([
      { id: 1101, component: 'light:0', property: 'state', range: '0/1' },
      { id: 5101, component: 'light:0', property: 'brightness', range: '1/100' },
      { id: 4101, component: 'meter:0', property: 'power', range: ['0/230', '-1'] },
      { id: 4103, component: 'meter:0', property: 'total', range: ['U32', '-1'] },
      { id: 6102, component: 'light:0', property: 'overpower', range: ['0/1', '-1'] },
      { id: 2101, component: 'input:0', property: 'input', range: '0/1' },
      { id: 2102, component: 'input:0', property: 'event', range: ['S/L', ''] },
      { id: 2103, component: 'input:0', property: 'event_cnt', range: 'U16' },
      { id: 2201, component: 'input:1', property: 'input', range: '0/1' },
      { id: 2202, component: 'input:1', property: 'event', range: ['S/L', ''] },
      { id: 2203, component: 'input:1', property: 'event_cnt', range: 'U16' },
      { id: 9103, component: 'sys', property: 'cfg_rev', range: 'U16' },
      { id: 3104, component: 'sys', property: 'temperature', range: ['-40/300', '999'] },
      { id: 6101, component: 'sys', property: 'overtemperature', range: ['0/1', '-1'] },
      { id: 9101, component: 'sys', property: 'profile', range: 'color/white' },
    ]);

    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/d${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}${dimmerIp}${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`deviceId: ${CYAN}shellydimmer2-98CDAC0D01BB${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`deviceModel: ${CYAN}SHDM-2${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`deviceMac: ${CYAN}98CDAC0D01BB${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`protocolRevision: ${CYAN}2${db}`));
  });

  test('Parse status message after description', async () => {
    (coapServer as any).deviceId.set(dimmerIp, 'shellydimmer2-98CDAC0D01BB');
    msg.rsinfo.address = dimmerIp;
    msg.payload = JSON.stringify(msg.payloadS);
    msg.url = '/cit/s';
    msg.headers = { '3332': 'SHDM-2#98CDAC0D01BB#2', '3412': 123, '3420': 456 };
    const data = (coapServer as any).parseShellyMessage(msg);
    expect(data).toEqual({
      'sys': {
        cfg_rev: 0,
        temperature: 47.48,
        overtemperature: false,
        profile: 'white',
      },
      'light:0': { state: false, brightness: 100, overpower: false },
      'input:0': { input: 0, event: '', event_cnt: 0 },
      'input:1': { input: 0, event: '', event_cnt: 0 },
      'meter:0': { power: 0, total: 0 },
    });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}${dimmerIp}${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`deviceId: ${CYAN}shellydimmer2-98CDAC0D01BB${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`deviceModel: ${CYAN}SHDM-2${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`deviceMac: ${CYAN}98CDAC0D01BB${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`protocolRevision: ${CYAN}2${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`Update status for device`), expect.anything());
  });

  test('Parse status message with parseStatus throwing', async () => {
    (coapServer as any).deviceId.set(dimmerIp, 'shellydimmer2-98CDAC0D01BB');
    msg.rsinfo.address = dimmerIp;
    msg.payload = JSON.stringify(msg.payloadS);
    msg.url = '/cit/s';
    msg.headers = { '3332': 'SHDM-2#98CDAC0D01BB#2', '3412': 123, '3420': 789 };
    const parseStatusSpy = vi.spyOn(coapServer as any, 'parseStatus').mockImplementationOnce(() => {
      throw new Error('Test parseStatus error');
    });
    const data = (coapServer as any).parseShellyMessage(msg);
    expect(data).toBeUndefined();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.WARN, expect.stringContaining('Error parsing values for host'));
    parseStatusSpy.mockRestore();
  });

  test('Parse status shellydw2', async () => {
    msg.payload = JSON.stringify(loadResponse('shellydw2-483FDA825476', 'cits'));
    msg.headers[3332] = 'SHDW-1#483FDA825476#2';
    expect(msg.payload).not.toBeUndefined();
    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    expect(data_cits).toEqual({
      battery: {
        level: 99,
      },
      lux: {
        illumination: 'twilight',
        value: 172,
      },
      sensor: {
        contact_open: true,
      },
      sys: {
        act_reasons: ['sensor'],
        cfg_rev: 0,
        sensor_error: false,
      },
      temperature: {
        tC: 22.8,
        tF: 73.04,
      },
      vibration: {
        tilt: -1,
        vibration: false,
      },
    });
  });

  test('Parse status shellybutton1', async () => {
    msg.payload = JSON.stringify(loadResponse('shellybutton1-485519F31EA3', 'cits'));
    msg.headers[3332] = 'SHBTN-2#485519F31EA3#2';
    expect(msg.payload).not.toBeUndefined();
    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    expect(data_cits).toEqual({
      'battery': {
        charging: true,
        level: 35,
      },
      'input:0': {
        event: '',
        event_cnt: 27,
      },
      'sys': {
        act_reasons: [],
        cfg_rev: 0,
        sensor_error: false,
      },
    });
  });

  test('Parse status shellymotionsensor', async () => {
    msg.payload = JSON.stringify(loadResponse('shellymotionsensor-60A42386E566', 'cits'));
    msg.headers[3332] = 'SHMOS-01#60A42386E566#2';
    expect(msg.payload).not.toBeUndefined();
    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    expect(data_cits).toEqual({
      battery: {
        level: 100,
      },
      lux: {
        value: 736,
      },
      sensor: {
        motion: false,
      },
      vibration: {
        vibration: false,
      },
      sys: {
        cfg_rev: 5,
      },
    });
  });

  test('Parse status shellymotion2', async () => {
    msg.payload = JSON.stringify(loadResponse('shellymotion2-8CF68108A6F5', 'cits'));
    msg.headers[3332] = 'SHMOS-02#8CF68108A6F5#2';
    expect(msg.payload).not.toBeUndefined();
    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    expect(data_cits).toEqual({
      battery: {
        level: 53,
      },
      lux: {
        value: 241,
      },
      sensor: {
        motion: false,
      },
      temperature: {
        tC: 22,
        tF: 71.5,
      },
      vibration: {
        vibration: false,
      },
      sys: {
        cfg_rev: 18,
      },
    });
  });

  test('Parse status shellyflood', async () => {
    msg.payload = JSON.stringify(loadResponse('shellyflood-EC64C9C1DA9A', 'cits'));
    msg.headers[3332] = 'SHWT-1#EC64C9C1DA9A#2';
    expect(msg.payload).not.toBeUndefined();
    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    expect(data_cits).toEqual({
      battery: {
        level: 86,
      },
      flood: {
        flood: false,
      },
      sys: {
        cfg_rev: 0,
        act_reasons: ['sensor'],
        sensor_error: false,
      },
      temperature: {
        tC: 21.25,
        tF: 70.25,
      },
    });
  });

  test('Parse status shellyht', async () => {
    msg.payload = JSON.stringify(loadResponse('shellyht-703523', 'cits'));
    msg.headers[3332] = 'SHHT-1#703523#2';
    expect(msg.payload).not.toBeUndefined();
    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    expect(data_cits).toEqual({
      battery: {
        level: 100,
      },
      humidity: {
        value: 62.5,
      },
      sys: {
        cfg_rev: 0,
        act_reasons: ['sensor'],
        sensor_error: false,
      },
      temperature: {
        tC: 21.75,
        tF: 71.15,
      },
    });
  });

  test('Parse status shellytrv', async () => {
    msg.payload = JSON.stringify(loadResponse('shellytrv-60A423D0E032', 'cits'));
    msg.headers[3332] = 'SHTRV-01#60A423D0E032#2';
    expect(msg.payload).not.toBeUndefined();
    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    expect(data_cits).toEqual({
      'battery': {
        level: 53,
      },
      'sys': {
        cfg_rev: 7,
        profile: 1,
      },
      'thermostat:0': {
        target_t: {
          value: 5,
        },
        tmp: {
          value: 14.4,
        },
      },
    });
  });

  test('Parse status shellysmoke', async () => {
    msg.payload = JSON.stringify(loadResponse('shellysmoke-XXXXXXXXXXXX', 'cits'));
    msg.headers[3332] = 'SHSM-01#XXXXXXXX#2';
    expect(msg.payload).not.toBeUndefined();
    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    expect(data_cits).toEqual({
      battery: {
        level: 75,
      },
      sys: {
        cfg_rev: 0,
        act_reasons: ['unknown'],
        sensor_error: false,
      },
      smoke: {
        alarm: false,
      },
      temperature: {
        tC: 21.75,
        tF: 71.15,
      },
    });
  });

  test('Parse status shellygas', async () => {
    const citd = loadResponse('shellygas-7C87CEBCECE4', 'citd');
    expect(citd).not.toBeUndefined();
    const desc = coapServer.parseDescription(citd);
    expect(desc).toEqual([
      { component: 'gas', id: 3113, property: 'sensor_state', range: ['warmup/normal/fault', 'unknown'] },
      { component: 'gas', id: 6108, property: 'alarm_state', range: ['none/mild/heavy/test', 'unknown'] },
      { component: 'gas', id: 3107, property: 'ppm', range: ['U16', '-1'] },
      { component: 'sys', id: 9103, property: 'cfg_rev', range: 'U16' },
    ]);

    msg.payload = JSON.stringify(loadResponse('shellygas-7C87CEBCECE4', 'cits'));
    msg.headers[3332] = 'SHGS-1#7C87CEBCECE4#2';
    expect(msg.payload).not.toBeUndefined();

    (coapServer as any).deviceDescription.set('192.168.1.100', desc);

    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    expect(data_cits).toEqual({
      sys: {
        cfg_rev: 1,
      },
      gas: {
        alarm_state: 'none',
        ppm: 0,
        sensor_state: 'normal',
      },
    });
  });

  test('Parse status shelly1', async () => {
    const citd = loadResponse('shelly1-34945472A643', 'citd');
    expect(citd).not.toBeUndefined();
    const desc = coapServer.parseDescription(citd);
    expect(desc).toEqual([
      { id: 1101, component: 'relay:0', property: 'state', range: '0/1' },
      { id: 2101, component: 'input:0', property: 'input', range: '0/1' },
      { id: 2102, component: 'input:0', property: 'event', range: ['S/L', ''] },
      { id: 2103, component: 'input:0', property: 'event_cnt', range: 'U16' },
      { id: 3101, component: 'temperature', property: 'tC', range: ['-55/125', '999'] },
      { id: 3102, component: 'temperature', property: 'tF', range: ['-67/257', '999'] },
      { id: 3103, component: 'humidity', property: 'value', range: ['0/100', '999'] },
      { id: 3201, component: 'temperature', property: 'tC', range: ['-55/125', '999'] },
      { id: 3202, component: 'temperature', property: 'tF', range: ['-67/257', '999'] },
      { id: 3301, component: 'temperature', property: 'tC', range: ['-55/125', '999'] },
      { id: 3302, component: 'temperature', property: 'tF', range: ['-67/257', '999'] },
      { id: 9103, component: 'sys', property: 'cfg_rev', range: 'U16' },
    ]);

    msg.payload = JSON.stringify(loadResponse('shelly1-34945472A643', 'cits'));
    msg.headers[3332] = 'SHSW-1#34945472A643#2';
    expect(msg.payload).not.toBeUndefined();

    (coapServer as any).deviceDescription.set('192.168.1.100', desc);

    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    expect(data_cits).toEqual({
      'sys': {
        cfg_rev: 0,
      },
      'relay:0': {
        state: true,
      },
      'input:0': {
        event: '',
        event_cnt: 0,
        input: 0,
      },
    });
  });

  test('Parse status shelly1l', async () => {
    const citd = loadResponse('shelly1l-E8DB84AAD781', 'citd');
    expect(citd).not.toBeUndefined();
    const desc = coapServer.parseDescription(citd);
    expect(desc).toEqual([
      { id: 1101, component: 'relay:0', property: 'state', range: '0/1' },
      { id: 4101, component: 'meter:0', property: 'power', range: ['0/3500', '-1'] },
      { id: 4103, component: 'meter:0', property: 'total', range: ['U32', '-1'] },
      { id: 2101, component: 'input:0', property: 'input', range: '0/1' },
      { id: 2102, component: 'input:0', property: 'event', range: ['S/L', ''] },
      { id: 2103, component: 'input:0', property: 'event_cnt', range: 'U16' },
      { id: 2201, component: 'input:1', property: 'input', range: '0/1' },
      { id: 2202, component: 'input:1', property: 'event', range: ['S/L', ''] },
      { id: 2203, component: 'input:1', property: 'event_cnt', range: 'U16' },
      { id: 9103, component: 'sys', property: 'cfg_rev', range: 'U16' },
      { id: 3104, component: 'sys', property: 'temperature', range: ['-40/300', '999'] },
      { id: 6101, component: 'sys', property: 'overtemperature', range: ['0/1', '-1'] },
    ]);

    msg.payload = JSON.stringify(loadResponse('shelly1l-E8DB84AAD781', 'cits'));
    msg.headers[3332] = 'SHSW-L#E8DB84AAD781#2';
    expect(msg.payload).not.toBeUndefined();

    (coapServer as any).deviceDescription.set('192.168.1.100', desc);

    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    // console.error('data_cits:', data_cits);
    expect(data_cits).toEqual({
      'sys': { cfg_rev: 0, temperature: 59.11, overtemperature: false },
      'relay:0': { state: true },
      'input:0': { input: 0, event: '', event_cnt: 0 },
      'input:1': { input: 0, event: '', event_cnt: 0 },
    });
  });

  test('Parse status shellybulbduo', async () => {
    const citd = loadResponse('shellybulbduo-3494546BA551', 'citd');
    expect(citd).not.toBeUndefined();
    const desc = coapServer.parseDescription(citd);
    expect(desc).toEqual([
      { id: 1101, component: 'light:0', property: 'state', range: '0/1' },
      { id: 5101, component: 'light:0', property: 'brightness', range: '0/100' },
      { id: 5103, component: 'light:0', property: 'temp', range: '2700/6500' },
      { id: 5104, component: 'light:0', property: 'white', range: '0/100' },
      { id: 4101, component: 'meter:0', property: 'power', range: ['0/9', '-1'] },
      { id: 4103, component: 'meter:0', property: 'total', range: ['U32', '-1'] },
      { id: 9103, component: 'sys', property: 'cfg_rev', range: 'U16' },
    ]);

    msg.payload = JSON.stringify(loadResponse('shellybulbduo-3494546BA551', 'cits'));
    msg.headers[3332] = 'SHBDUO-1#3494546BA551#2';
    expect(msg.payload).not.toBeUndefined();

    (coapServer as any).deviceDescription.set('192.168.1.100', desc);

    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    // console.error('data_cits:', data_cits);
    expect(data_cits).toEqual({
      'sys': { cfg_rev: 0 },
      'light:0': { state: false, brightness: 10, temp: 6386, white: 97 },
      'meter:0': { power: 0, total: 0 },
    });
  });

  test('Parse status shellycolorbulb', async () => {
    const citd = loadResponse('shellycolorbulb-485519EE12A7', 'citd');
    expect(citd).not.toBeUndefined();
    const desc = coapServer.parseDescription(citd);
    expect(desc).toEqual([
      { id: 1101, component: 'light:0', property: 'state', range: '0/1' },
      { id: 5105, component: 'light:0', property: 'red', range: '0/255' },
      { id: 5106, component: 'light:0', property: 'green', range: '0/255' },
      { id: 5107, component: 'light:0', property: 'blue', range: '0/255' },
      { id: 5108, component: 'light:0', property: 'white', range: '0/255' },
      { id: 5102, component: 'light:0', property: 'gain', range: '0/100' },
      { id: 5101, component: 'light:0', property: 'brightness', range: '0/100' },
      { id: 5103, component: 'light:0', property: 'temp', range: '3000/6500' },
      { id: 9101, component: 'light:0', property: 'mode', range: 'color/white' },
      { id: 5109, component: 'light:0', property: 'effect', range: '0/3' },
      { id: 4101, component: 'meter:0', property: 'power', range: ['0/9', '-1'] },
      { id: 4103, component: 'meter:0', property: 'total', range: ['U32', '-1'] },
      { id: 9103, component: 'sys', property: 'cfg_rev', range: 'U16' },
    ]);

    msg.payload = JSON.stringify(loadResponse('shellycolorbulb-485519EE12A7', 'cits'));
    msg.headers[3332] = 'SHCB-1#485519EE12A7#2';
    expect(msg.payload).not.toBeUndefined();

    (coapServer as any).deviceDescription.set('192.168.1.100', desc);

    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    // console.error('data_cits:', data_cits);
    expect(data_cits).toEqual({
      'sys': { cfg_rev: 25 },
      'light:0': {
        state: false,
        red: 0,
        green: 213,
        blue: 255,
        white: 0,
        gain: 1,
        brightness: 1,
        temp: 6465,
        mode: 'color',
        effect: 0,
      },
      'meter:0': { power: 0, total: 143 },
    });
  });

  test('Parse status shellyswitch25 mode relay', async () => {
    const citd = loadResponse('shellyswitch25-3494547BF36C', 'citd');
    expect(citd).not.toBeUndefined();
    const desc = coapServer.parseDescription(citd);
    expect(desc).toEqual([
      { id: 1101, component: 'relay:0', property: 'state', range: '0/1' },
      { id: 2101, component: 'input:0', property: 'input', range: '0/1' },
      { id: 2102, component: 'input:0', property: 'event', range: ['S/L', ''] },
      { id: 2103, component: 'input:0', property: 'event_cnt', range: 'U16' },
      { id: 4101, component: 'meter:0', property: 'power', range: ['0/2300', '-1'] },
      { id: 4103, component: 'meter:0', property: 'total', range: ['U32', '-1'] },
      { id: 6102, component: 'relay:0', property: 'overpower', range: ['0/1', '-1'] },
      { id: 1201, component: 'relay:1', property: 'state', range: '0/1' },
      { id: 2201, component: 'input:1', property: 'input', range: '0/1' },
      { id: 2202, component: 'input:1', property: 'event', range: ['S/L', ''] },
      { id: 2203, component: 'input:1', property: 'event_cnt', range: 'U16' },
      { id: 4201, component: 'meter:1', property: 'power', range: ['0/2300', '-1'] },
      { id: 4203, component: 'meter:1', property: 'total', range: ['U32', '-1'] },
      { id: 6202, component: 'relay:1', property: 'overpower', range: ['0/1', '-1'] },
      { id: 9103, component: 'sys', property: 'cfg_rev', range: 'U16' },
      { id: 3104, component: 'sys', property: 'temperature', range: ['-40/300', '999'] },
      { id: 6101, component: 'sys', property: 'overtemperature', range: ['0/1', '-1'] },
      { id: 9101, component: 'sys', property: 'profile', range: 'relay/roller' },
      { id: 4108, component: 'sys', property: 'voltage', range: undefined },
    ]);

    msg.payload = JSON.stringify(loadResponse('shellyswitch25-3494547BF36C', 'cits'));
    msg.headers[3332] = 'SHSW-25#3494547BF36C#2';
    expect(msg.payload).not.toBeUndefined();

    (coapServer as any).deviceDescription.set('192.168.1.100', desc);

    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    // console.error('data_cits:', data_cits);
    expect(data_cits).toEqual({
      'sys': {
        cfg_rev: 0,
        temperature: 51.52,
        overtemperature: false,
        profile: 'relay',
        voltage: 238.07,
      },
      'relay:0': { state: false, overpower: false },
      'relay:1': { state: false, overpower: false },
      'input:0': { input: 0, event: '', event_cnt: 0 },
      'input:1': { input: 0, event: '', event_cnt: 0 },
      'meter:0': { power: 0, total: 0 },
      'meter:1': { power: 0, total: 0 },
    });
  });

  test('Parse status shellyswitch25 mode roller', async () => {
    const citd = loadResponse('shellyswitch25-3494546BBF7E', 'citd');
    expect(citd).not.toBeUndefined();
    const desc = coapServer.parseDescription(citd);
    expect(desc).toEqual([
      { id: 2101, component: 'input:0', property: 'input', range: '0/1' },
      { id: 2102, component: 'input:0', property: 'event', range: ['S/L', ''] },
      { id: 2103, component: 'input:0', property: 'event_cnt', range: 'U16' },
      { id: 2201, component: 'input:1', property: 'input', range: '0/1' },
      { id: 2202, component: 'input:1', property: 'event', range: ['S/L', ''] },
      { id: 2203, component: 'input:1', property: 'event_cnt', range: 'U16' },
      { id: 1102, component: 'roller:0', property: 'state', range: 'open/close/stop' },
      { id: 1103, component: 'roller:0', property: 'current_pos', range: ['0/100', '-1'] },
      { id: 4102, component: 'meter:0', property: 'power', range: ['0/2300', '-1'] },
      { id: 4104, component: 'meter:0', property: 'total', range: ['U32', '-1'] },
      { id: 6103, component: 'roller:0', property: 'stop_reason', range: 'normal/safety_switch/obstacle/overpower' },
      { id: 9103, component: 'sys', property: 'cfg_rev', range: 'U16' },
      { id: 3104, component: 'sys', property: 'temperature', range: ['-40/300', '999'] },
      { id: 6101, component: 'sys', property: 'overtemperature', range: ['0/1', '-1'] },
      { id: 9101, component: 'sys', property: 'profile', range: 'relay/roller' },
      { id: 4108, component: 'sys', property: 'voltage', range: undefined },
    ]);

    msg.payload = JSON.stringify(loadResponse('shellyswitch25-3494546BBF7E', 'cits'));
    msg.headers[3332] = 'SHSW-25#3494546BBF7E#2';
    expect(msg.payload).not.toBeUndefined();

    (coapServer as any).deviceDescription.set('192.168.1.100', desc);

    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    // console.error('data_cits:', data_cits);
    expect(data_cits).toEqual({
      'sys': {
        cfg_rev: 0,
        temperature: 47.11,
        overtemperature: false,
        profile: 'roller',
        voltage: 240.7,
      },
      'roller:0': { state: 'stop', current_pos: 100, stop_reason: 'normal' },
      'input:0': { input: 0, event: '', event_cnt: 0 },
      'input:1': { input: 0, event: '', event_cnt: 0 },
      'meter:0': { power: 0, total: 0 },
    });
  });

  test('Parse status shellyrgbw2 mode white', async () => {
    const citd = loadResponse('shellyrgbw2-EC64C9D199AD', 'citd');
    expect(citd).not.toBeUndefined();
    const desc = coapServer.parseDescription(citd);
    expect(desc).toEqual([
      { id: 1101, component: 'light:0', property: 'state', range: '0/1' },
      { id: 5101, component: 'light:0', property: 'brightness', range: '0/100' },
      { id: 4101, component: 'meter:0', property: 'power', range: ['0/288', '-1'] },
      { id: 4103, component: 'meter:0', property: 'total', range: ['U32', '-1'] },
      { id: 1201, component: 'light:1', property: 'state', range: '0/1' },
      { id: 5201, component: 'light:1', property: 'brightness', range: '0/100' },
      { id: 4201, component: 'meter:1', property: 'power', range: ['0/288', '-1'] },
      { id: 4203, component: 'meter:1', property: 'total', range: ['U32', '-1'] },
      { id: 1301, component: 'light:2', property: 'state', range: '0/1' },
      { id: 5301, component: 'light:2', property: 'brightness', range: '0/100' },
      { id: 4301, component: 'meter:2', property: 'power', range: ['0/288', '-1'] },
      { id: 4303, component: 'meter:2', property: 'total', range: ['U32', '-1'] },
      { id: 1401, component: 'light:3', property: 'state', range: '0/1' },
      { id: 5401, component: 'light:3', property: 'brightness', range: '0/100' },
      { id: 4401, component: 'meter:3', property: 'power', range: ['0/288', '-1'] },
      { id: 4403, component: 'meter:3', property: 'total', range: ['U32', '-1'] },
      { id: 9103, component: 'sys', property: 'cfg_rev', range: 'U16' },
      { id: 6102, component: 'sys', property: 'overpower', range: ['0/1', '-1'] },
      { id: 2101, component: 'input:0', property: 'input', range: '0/1' },
      { id: 2102, component: 'input:0', property: 'event', range: ['S/L', ''] },
      { id: 2103, component: 'input:0', property: 'event_cnt', range: 'U16' },
      { id: 9101, component: 'sys', property: 'profile', range: 'color/white' },
    ]);

    msg.payload = JSON.stringify(loadResponse('shellyrgbw2-EC64C9D199AD', 'cits'));
    msg.headers[3332] = 'SHRGBW2#EC64C9D199AD#2';
    expect(msg.payload).not.toBeUndefined();

    (coapServer as any).deviceDescription.set('192.168.1.100', desc);

    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    // console.error('data_cits:', data_cits);
    expect(data_cits).toEqual({
      'sys': { cfg_rev: 0, overpower: false, profile: 'white' },
      'light:0': { state: false, brightness: 1 },
      'light:1': { state: false, brightness: 100 },
      'light:2': { state: false, brightness: 100 },
      'light:3': { state: false, brightness: 100 },
      'meter:0': { power: 0, total: 170 },
      'meter:1': { power: 0, total: 0 },
      'meter:2': { power: 0, total: 0 },
      'meter:3': { power: 0, total: 0 },
      'input:0': { input: 0, event: '', event_cnt: 0 },
    });
  });

  test('Parse status shellyrgbw2 mode color', async () => {
    const citd = loadResponse('shellyrgbw2-EC64C9D3FFEF', 'citd');
    expect(citd).not.toBeUndefined();
    const desc = coapServer.parseDescription(citd);
    expect(desc).toEqual([
      { id: 1101, component: 'light:0', property: 'state', range: '0/1' },
      { id: 5105, component: 'light:0', property: 'red', range: '0/255' },
      { id: 5106, component: 'light:0', property: 'green', range: '0/255' },
      { id: 5107, component: 'light:0', property: 'blue', range: '0/255' },
      { id: 5108, component: 'light:0', property: 'white', range: '0/255' },
      { id: 5102, component: 'light:0', property: 'gain', range: '0/100' },
      { id: 5109, component: 'light:0', property: 'effect', range: '0/3' },
      { id: 4101, component: 'meter:0', property: 'power', range: ['0/288', '-1'] },
      { id: 4103, component: 'meter:0', property: 'total', range: ['U32', '-1'] },
      { id: 6102, component: 'light:0', property: 'overpower', range: ['0/1', '-1'] },
      { id: 9103, component: 'sys', property: 'cfg_rev', range: 'U16' },
      { id: 2101, component: 'input:0', property: 'input', range: '0/1' },
      { id: 2102, component: 'input:0', property: 'event', range: ['S/L', ''] },
      { id: 2103, component: 'input:0', property: 'event_cnt', range: 'U16' },
      { id: 9101, component: 'sys', property: 'profile', range: 'color/white' },
    ]);

    msg.payload = JSON.stringify(loadResponse('shellyrgbw2-EC64C9D3FFEF', 'cits'));
    msg.headers[3332] = 'SHRGBW2#EC64C9D3FFEF#2';
    expect(msg.payload).not.toBeUndefined();

    (coapServer as any).deviceDescription.set('192.168.1.100', desc);

    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    // console.error('data_cits:', data_cits);
    expect(data_cits).toEqual({
      'sys': { cfg_rev: 0, profile: 'color' },
      'light:0': {
        state: true,
        red: 38,
        green: 45,
        blue: 255,
        white: 0,
        gain: 100,
        effect: 0,
        overpower: false,
      },
      'meter:0': { power: 1.6, total: 106 },
      'input:0': { input: 0, event: '', event_cnt: 0 },
    });
  });

  test('Parse status shellyem3', async () => {
    const citd = loadResponse('shellyem3-485519D732F4', 'citd');
    expect(citd).not.toBeUndefined();
    const desc = coapServer.parseDescription(citd);
    expect(desc).toEqual([
      { id: 1101, component: 'relay:0', property: 'state', range: '0/1' },
      { id: 6102, component: 'relay:0', property: 'overpower', range: ['0/1', '-1'] },
      { id: 4105, component: 'emeter:0', property: 'power' },
      { id: 4106, component: 'emeter:0', property: 'total' },
      { id: 4108, component: 'emeter:0', property: 'voltage' },
      { id: 4109, component: 'emeter:0', property: 'current' },
      { id: 4205, component: 'emeter:1', property: 'power' },
      { id: 4206, component: 'emeter:1', property: 'total' },
      { id: 4208, component: 'emeter:1', property: 'voltage' },
      { id: 4209, component: 'emeter:1', property: 'current' },
      { id: 4305, component: 'emeter:2', property: 'power' },
      { id: 4306, component: 'emeter:2', property: 'total' },
      { id: 4308, component: 'emeter:2', property: 'voltage' },
      { id: 4309, component: 'emeter:2', property: 'current' },
      { id: 9103, component: 'sys', property: 'cfg_rev', range: 'U16' },
    ]);

    msg.payload = JSON.stringify(loadResponse('shellyem3-485519D732F4', 'cits'));
    msg.headers[3332] = 'SHEM-3#485519D732F4#2';
    expect(msg.payload).not.toBeUndefined();

    (coapServer as any).deviceDescription.set('192.168.1.100', desc);

    const data_cits = (coapServer as any).parseShellyMessage(msg);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Parsing CoIoT (coap) response from device'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`url: ${CYAN}/cit/s${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`code: ${CYAN}2.05${db}`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`host: ${CYAN}192.168.1.100${db}`));
    expect(data_cits).toEqual({
      'sys': { cfg_rev: 0 },
      'relay:0': { state: false, overpower: false },
      'emeter:0': { power: 6.62, total: 82068.3, voltage: 235.22, current: 0.07 },
      'emeter:1': { power: 0, total: 0, voltage: 235.12, current: 0.01 },
      'emeter:2': { power: 0, total: 0, voltage: 235.15, current: 0.01 },
    });
  });

  test('Does not query a device when the server is not ready', async () => {
    const client = new CoiotServer(shelly, LogLevel.INFO);
    await expect(client.getDeviceStatus('127.0.0.1', 'dimmer')).resolves.toBeNull();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.WARN, expect.stringContaining('CoIoT (coap) server not ready requesting "/cit/s"'));
  });

  test('Queries a device description and status over CoAP from the server socket', async () => {
    const peer = await createPeer();
    const client = new CoiotServer(shelly, LogLevel.INFO, { coapPort: peer.socket.address().port, ackTimeout: 0.1, maxRetransmit: 1, maxLatency: 0.1 });
    const requests: CoapMessage[] = [];
    const sources: number[] = [];
    const payloads = [Buffer.from(JSON.stringify(msg.payloadD)), Buffer.from(JSON.stringify(msg.payloadS))];
    peer.onMessage = (data, remote): void => {
      const request = peer.decodeCoapMessage(data);
      const payload = requests.length === 0 ? payloads[0] : payloads[1];
      const options = requests.length === 1 ? request.options : [];
      requests.push(request);
      sources.push(remote.port);
      const reply = peer.encodeCoapMessage({ ...request, type: 2, code: 69, options, payload });
      peer.send(reply, remote.address, remote.port);
    };

    try {
      await startOnEphemeralPort(client);
      expect(await client.getDeviceDescription('127.0.0.1', 'dimmer')).toMatchObject({ url: '/cit/d', code: '2.05', payload: payloads[0] });
      expect(await client.getDeviceStatus('127.0.0.1', 'dimmer')).toMatchObject({ url: '/cit/s', code: '2.05', payload: payloads[1] });
      expect(await client.getDeviceStatus('127.0.0.1', 'dimmer')).toMatchObject({ url: '/', code: '2.05', payload: payloads[1] });
      expect(requests.map(({ code, type, options }) => ({ code, type, path: options.map(({ value }) => value.toString()).join('/') }))).toEqual([
        { code: 1, type: 1, path: 'cit/d' },
        { code: 1, type: 1, path: 'cit/s' },
        { code: 1, type: 1, path: 'cit/s' },
      ]);
      // The requests are sent from the CoIoT server socket
      expect(new Set(sources)).toEqual(new Set([client['coapServer']?.socket.address().port]));
    } finally {
      client.stop();
      const closed = once(peer, 'close');
      peer.socket.close();
      await closed;
    }
  });

  test('Retries a unicast status query and times out', async () => {
    const peer = await createPeer();
    const client = new CoiotServer(shelly, LogLevel.INFO, { coapPort: peer.socket.address().port, ackTimeout: 0.02, maxRetransmit: 2, maxLatency: 0.02 });
    let received = 0;
    peer.onMessage = (): void => {
      received++;
    };
    try {
      await startOnEphemeralPort(client);
      await expect(client.getDeviceStatus('127.0.0.1', 'dimmer')).resolves.toBeNull();
      expect(received).toBe(3);
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.WARN, expect.stringContaining('CoIoT (coap) timeout requesting "/cit/s"'));
    } finally {
      client.stop();
      const closed = once(peer, 'close');
      peer.socket.close();
      await closed;
    }
  });

  test('Logs an error when a query cannot be sent', async () => {
    const client = new CoiotServer(shelly, LogLevel.INFO);
    try {
      await startOnEphemeralPort(client);
      const request = vi.spyOn(Coap.prototype, 'request').mockRejectedValueOnce(new Error('send failure'));
      await expect(client.getDeviceDescription('127.0.0.1', 'dimmer')).resolves.toBeNull();
      request.mockRestore();
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.WARN, expect.stringContaining('CoIoT (coap) error requesting "/cit/d"'));
    } finally {
      client.stop();
    }
  });

  test('Collects the multicast query responses', async () => {
    const client = new CoiotServer(shelly, LogLevel.INFO);
    const remote = (address: string): RemoteInfo => ({ address, port: 5683, family: 'IPv4' as const, size: 0 });
    const message: CoapMessage = { version: 1, type: 2, tokenLength: 0, code: 69, messageId: 1, token: Buffer.alloc(0), options: [], payload: Buffer.from('{}') };
    try {
      await startOnEphemeralPort(client);
      const request = vi.spyOn(Coap.prototype, 'request').mockResolvedValueOnce([
        { message, rinfo: remote('192.168.1.1') },
        { message, rinfo: remote('192.168.1.1') },
        { message, rinfo: remote('192.168.1.2') },
      ]);
      await expect(client.getMulticastDeviceStatus(0.05)).resolves.toMatchObject({ code: '2.05', url: '/', rsinfo: { address: '192.168.1.1' } });
      expect(request).toHaveBeenCalledWith({ path: ['cit', 's'], port: 5683, timeout: 50 });
      expect(parseShellyMessageSpy).toHaveBeenCalledTimes(2);
      request.mockRestore();
    } finally {
      client.stop();
    }
  });

  test('Queries the multicast group for the device description', async () => {
    const client = new CoiotServer(shelly, LogLevel.INFO);
    const message: CoapMessage = { version: 1, type: 2, tokenLength: 0, code: 69, messageId: 1, token: Buffer.alloc(0), options: [], payload: Buffer.from('{}') };
    try {
      await startOnEphemeralPort(client);
      const request = vi.spyOn(Coap.prototype, 'request').mockResolvedValueOnce([{ message, rinfo: { address: '192.168.1.3', port: 5683, family: 'IPv4', size: 0 } }]);
      await expect(client.getMulticastDeviceDescription(0.05)).resolves.toMatchObject({ code: '2.05', rsinfo: { address: '192.168.1.3' } });
      expect(request).toHaveBeenCalledWith({ path: ['cit', 'd'], port: 5683, timeout: 50 });
      request.mockRestore();
    } finally {
      client.stop();
    }
  });

  test('Times out a multicast query with no responders', async () => {
    const peer = await createPeer();
    const client = new CoiotServer(shelly, LogLevel.INFO, { coapPort: peer.socket.address().port });
    try {
      await startOnEphemeralPort(client);
      await expect(client.getMulticastDeviceStatus(0.05)).resolves.toBeNull();
    } finally {
      client.stop();
      const closed = once(peer, 'close');
      peer.socket.close();
      await closed;
    }
  });

  test('Cancels a pending query when stopped', async () => {
    const peer = await createPeer();
    const client = new CoiotServer(shelly, LogLevel.INFO, { coapPort: peer.socket.address().port });
    try {
      await startOnEphemeralPort(client);
      const request = client.getDeviceStatus('127.0.0.1', 'dimmer');
      const stopped = Promise.all([once(client, 'stopped'), once(client, 'agent_stopped')]);
      client.stop();
      await expect(stopped).resolves.toEqual([[], []]);
      await expect(request).resolves.toBeNull();
      expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.WARN, expect.stringContaining('CoIoT (coap) error requesting'));
    } finally {
      const closed = once(peer, 'close');
      peer.socket.close();
      await closed;
    }
  });

  test('Logs the query of an ignored message', async () => {
    const client = new CoiotServer(shelly, LogLevel.DEBUG);
    try {
      await startOnEphemeralPort(client);
      const socket = client['coapServer'];
      if (!socket) throw new Error('CoIoT socket not created');
      const message: CoapMessage = {
        version: 1,
        type: 1,
        tokenLength: 0,
        code: 1,
        messageId: 1,
        token: Buffer.alloc(0),
        options: [
          { number: COAP_OPTION_URI_PATH, value: Buffer.from('cit') },
          { number: COAP_OPTION_URI_PATH, value: Buffer.from('d') },
          { number: COAP_OPTION_URI_QUERY, value: Buffer.from('a=1') },
          { number: COAP_OPTION_URI_QUERY, value: Buffer.from('b=2') },
        ],
      };
      socket.onCoapMessage(message, { address: '192.168.1.4', port: 5683, family: 'IPv4', size: 0 });
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('CoIoT (coap) server ignored message'));
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('/cit/d?a=1&b=2'));
    } finally {
      client.stop();
    }
  });

  test('Parses a response without payload', async () => {
    const client = new CoiotServer(shelly, LogLevel.INFO);
    const message: CoapMessage = { version: 1, type: 2, tokenLength: 0, code: 69, messageId: 1, token: Buffer.alloc(0), options: [] };
    try {
      await startOnEphemeralPort(client);
      const request = vi.spyOn(Coap.prototype, 'request').mockResolvedValueOnce([{ message, rinfo: { address: '192.168.1.5', port: 5683, family: 'IPv4', size: 0 } }]);
      const response = await client.getMulticastDeviceStatus(0.05);
      expect(response?.payload).toEqual(Buffer.alloc(0));
      request.mockRestore();
    } finally {
      client.stop();
    }
  });

  test('Stops retrying when the socket is replaced', async () => {
    const client = new CoiotServer(shelly, LogLevel.INFO);
    try {
      await startOnEphemeralPort(client);
      const socket = client['coapServer'];
      const request = vi.spyOn(Coap.prototype, 'request').mockImplementationOnce(async () => {
        client['coapServer'] = undefined;
        throw new Error('CoAP request timed out after 1 ms');
      });
      await expect(client.getDeviceStatus('127.0.0.1', 'dimmer')).resolves.toBeNull();
      expect(request).toHaveBeenCalledOnce();
      request.mockRestore();
      client['coapServer'] = socket;
    } finally {
      client.stop();
    }
  });

  test('Keeps the socket on an error after ready', async () => {
    const client = new CoiotServer(shelly, LogLevel.INFO);
    try {
      await startOnEphemeralPort(client);
      const socket = client['coapServer'];
      socket?.emit('error', new Error('late failure'));
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, 'CoIoT (coap) server error: late failure');
      expect(client['coapServer']).toBe(socket);
      expect(client.isReady).toBe(true);
    } finally {
      client.stop();
    }
  });

  test('Keeps the listeners when restarted while stopping', async () => {
    const client = new CoiotServer(shelly, LogLevel.INFO);
    await startOnEphemeralPort(client);
    const stopped = once(client, 'stopped');
    client.stop();
    await startOnEphemeralPort(client);
    await stopped;
    await flushAsync();
    expect(client.listenerCount('started')).toBe(0);
    expect(client.isListening).toBe(true);
    const listener = vi.fn();
    client.on('stopped', listener);
    const restopped = once(client, 'stopped');
    client.stop();
    await restopped;
    expect(listener).toHaveBeenCalledOnce();
  });

  test('Stops the listener on a setup error', () => {
    const client = new CoiotServer(shelly, LogLevel.INFO);
    const start = vi.spyOn(Coap.prototype, 'start').mockImplementationOnce(function (this: Coap): void {
      this.emit('error', new Error('setup failure'));
    });
    const stop = vi.spyOn(Coap.prototype, 'stop');
    client.start();
    expect(client.isListening).toBe(false);
    expect(client.isReady).toBe(false);
    expect(stop).toHaveBeenCalledOnce();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, 'CoIoT (coap) server error: setup failure');
    (start.mock.contexts[0] as Coap | undefined)?.emit('ready', { address: '0.0.0.0', family: 'IPv4', port: 5683 });
    expect(client.isReady).toBe(false);
    stop.mockRestore();
  });

  test('Start server', async () => {
    const start = Coap.prototype.start;
    const bind = vi.spyOn(Coap.prototype, 'start').mockImplementationOnce(function (this: Coap): void {
      expect(this.multicastPort).toBe(5683);
      this.multicastPort = 0;
      start.call(this);
    });
    try {
      await new Promise((resolve) => {
        coapServer.on('started', () => {
          resolve(true);
        });
        coapServer.start();
      });
    } finally {
      bind.mockRestore();
    }

    expect(coapServer.isListening).toBeTruthy();
    expect(coapServer.isReady).toBeTruthy();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, 'Starting CoIoT (coap) server for shelly devices...');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, 'Started CoIoT (coap) server for shelly devices.');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('CoIoT (coap) server is listening on port'));
  }, 5000);

  test('Start server when already listening', () => {
    expect(coapServer.isListening).toBeTruthy();
    loggerLogSpy.mockClear();
    coapServer.start();
    expect(loggerLogSpy).not.toHaveBeenCalled();
  });

  test('Receives unicast and multicast CoIoT status publications', async () => {
    const port = coapServer['coapServer']?.socket.address().port;
    if (!port) throw new Error('The CoIoT listener has no port');
    const peer = await createPeer();
    const packet: CoapMessage = {
      version: 1,
      type: 1,
      tokenLength: 0,
      code: 30,
      messageId: 1,
      token: Buffer.alloc(0),
      options: [
        { number: COAP_OPTION_URI_PATH, value: Buffer.from('cit') },
        { number: COAP_OPTION_URI_PATH, value: Buffer.from('s') },
        { number: COIOT_OPTION_DEVID, value: Buffer.from('SHDW-2#483FDA825476#2') },
        { number: COIOT_OPTION_VALIDITY, value: Buffer.from([0x96, 0x00]) },
        { number: COIOT_OPTION_SERIAL, value: Buffer.from([0x02, 0x01]) },
      ],
      payload: Buffer.from(JSON.stringify({ G: [[0, 3108, 1]] })),
    };

    try {
      // The listener joins the multicast group on the external interfaces only: send the multicast packet from the first external IPv4 address
      const externalAddress = peer.getIpv4InterfaceAddress();
      if (!externalAddress) throw new Error('No external IPv4 address');
      peer.socket.setMulticastInterface(externalAddress);
      await coapServer.registerDevice('127.0.0.1', 'shellydw2-483FDA825476', true);
      await coapServer.registerDevice(externalAddress, 'shellydw2-483FDA825476', true);
      peer.send(Buffer.from([0]), '127.0.0.1', port);
      peer.send(peer.encodeCoapMessage({ ...packet, code: 1 }), '127.0.0.1', port);
      for (const [address, host] of [
        ['127.0.0.1', '127.0.0.1'],
        [COAP_MULTICAST_IPV4_ADDRESS, externalAddress],
      ]) {
        const status = once(coapServer, 'coapupdate');
        peer.send(peer.encodeCoapMessage(packet), address, port);
        await expect(status).resolves.toEqual([host, { sensor: { contact_open: true } }]);
      }
      expect(parseShellyMessageSpy).toHaveBeenCalledTimes(2);
      expect(parseShellyMessageSpy).toHaveBeenCalledWith(
        expect.objectContaining({ headers: { [COIOT_OPTION_DEVID]: 'SHDW-2#483FDA825476#2', [COIOT_OPTION_VALIDITY]: 150, [COIOT_OPTION_SERIAL]: 258 } }),
      );
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `validFor (150): ${CYAN}15${db} seconds`);
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, expect.stringContaining('Error decoding CoAP message'));
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('server ignored message code'));
    } finally {
      const closed = once(peer, 'close');
      peer.socket.close();
      await closed;
    }
  });

  test('Register device with registerOnly', async () => {
    loggerLogSpy.mockClear();
    await coapServer.registerDevice(dimmerIp, 'shellydimmer2-98CDAC0D01BB', true);
    expect((coapServer as any).deviceId.get(dimmerIp)).toBe('shellydimmer2-98CDAC0D01BB');
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Registering device'));
  });

  test('Register device with fetch', async () => {
    loggerLogSpy.mockClear();
    // Nothing listens on port 80 of the loopback, so the fetch fails fast and resolves with null
    await coapServer.registerDevice('127.0.0.1', 'shellydimmer2-98CDAC0D01BB', false);
    expect((coapServer as any).deviceId.get('127.0.0.1')).toBe('shellydimmer2-98CDAC0D01BB');
    // oxfmt-ignore
    await waiter('Register device with fetch', () => loggerLogSpy.mock.calls.some((call) => call[1].includes('Invalid response registering device')), true, 25000, 50);
    (coapServer as any).deviceId.delete('127.0.0.1');
  }, 30000);

  test('Stops the server', async () => {
    const closed = Promise.all([once(coapServer, 'stopped'), once(coapServer, 'agent_stopped')]);
    coapServer.stop();
    await expect(closed).resolves.toEqual([[], []]);
    expect(coapServer.isListening).toBeFalsy();
    expect(coapServer.isReady).toBeFalsy();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, 'Stopping CoIoT (coap) server for shelly devices...');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, 'Stopped CoIoT (coap) server for shelly devices.');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('CoIoT (coap) server closed'));
  });
});
