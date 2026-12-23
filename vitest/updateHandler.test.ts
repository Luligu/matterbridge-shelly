/**
 * @file vitest/updateHandler.test.ts
 * @description This file contains the tests for the ShellyPlatform update handler.
 * @author Luca Liguori
 */

const NAME = 'PlatformUpdateHandler';
const MATTER_PORT = 6100;
const MATTER_CREATE_ONLY = false;

import path from 'node:path';

import { featuresFor, type MatterbridgeEndpoint, type PlatformMatterbridge } from 'matterbridge';
import { CYAN, db, dn, hk, idn, LogLevel, nf, rs, zb } from 'matterbridge/logger';
import { ColorControl, ElectricalEnergyMeasurement, ElectricalPowerMeasurement, IlluminanceMeasurement, LevelControl, PowerSource } from 'matterbridge/matter/clusters';
import { flushAsync } from 'matterbridge/test-utils';
import {
  addMatterbridge,
  createServerNode,
  createTestEnvironment,
  destroyTestEnvironment,
  flushServerNode,
  getMatterbridge,
  log,
  loggerDebugSpy,
  loggerInfoSpy,
  loggerLogSpy,
  setDebug,
  setupTest,
  startServerNode,
  stopServerNode,
} from 'matterbridge/test-utils/vitest';
import { waiter } from 'matterbridge/utils';

import { CoiotServer } from '../src/coiotServer.js';
import { MdnsScanner } from '../src/mdnsScanner.js';
import { ShellyPlatform, type ShellyPlatformConfig } from '../src/module.js';
import type { Shelly } from '../src/shelly.js';
import { ShellyComponent } from '../src/shellyComponent.js';
import { ShellyDevice } from '../src/shellyDevice.js';
import { ShellyProperty } from '../src/shellyProperty.js';
import { UdpServer } from '../src/udpServer.js';
import { findChildEndpointById, shellyUpdateHandler, updateShellyColorTemperature } from '../src/updateHandler.js';
import { WsClient } from '../src/wsClient.js';
import { WsServer } from '../src/wsServer.js';

// Setup the test environment
await setupTest(NAME, false);

const mockConfig: ShellyPlatformConfig = {
  caBundlePath: '',
  rejectUnauthorized: false,
  name: 'matterbridge-shelly',
  type: 'DynamicPlatform',
  version: '1.1.2',
  username: 'admin',
  password: 'tango',
  switchList: [],
  lightList: [],
  inputContactList: [],
  inputMomentaryList: [],
  inputLatchingList: [],
  nocacheList: [],
  blackList: [],
  whiteList: [],
  entityBlackList: [],
  deviceEntityBlackList: {},
  enableMdnsDiscover: false,
  enableStorageDiscover: false,
  resetStorageDiscover: false,
  enableBleDiscover: true,
  failsafeCount: 0,
  postfix: '',
  expertMode: true,
  debug: true,
  debugMdns: true,
  debugCoap: true,
  debugWs: true,
  debugUdp: true,
  unregisterOnShutdown: false,
};

describe('ShellyPlatform', () => {
  let matterbridge: PlatformMatterbridge;
  let shellyPlatform: ShellyPlatform;
  let shelly: Shelly;

  const address = 'c4:cb:76:b3:cd:1f';

  const coapServerStartSpy = vi.spyOn(CoiotServer.prototype, 'start').mockImplementation(() => {});
  const coapServerStopSpy = vi.spyOn(CoiotServer.prototype, 'stop').mockImplementation(() => {});
  const coapServerRegisterDeviceSpy = vi.spyOn(CoiotServer.prototype, 'registerDevice').mockImplementation(async (host: string, id: string, registerOnly: boolean) => {});
  const udpServerStartSpy = vi.spyOn(UdpServer.prototype, 'start').mockImplementation(() => {});
  const udpServerStopSpy = vi.spyOn(UdpServer.prototype, 'stop').mockImplementation(() => {});
  const wsServerStartSpy = vi.spyOn(WsServer.prototype, 'start').mockImplementation(() => {});
  const wsServerStopSpy = vi.spyOn(WsServer.prototype, 'stop').mockImplementation(() => {});
  const wsClientStartSpy = vi.spyOn(WsClient.prototype, 'start').mockImplementation(() => {});
  const wsClientStopSpy = vi.spyOn(WsClient.prototype, 'stop').mockImplementation(() => {});
  const mdnsScannerStartSpy = vi.spyOn(MdnsScanner.prototype, 'start').mockImplementation(() => {});
  const mdnsScannerStopSpy = vi.spyOn(MdnsScanner.prototype, 'stop').mockImplementation(() => {});

  const cleanup = (): void => {
    // Clean up the platform
    shellyPlatform.discoveredDevices.clear();
    shellyPlatform.storedDevices.clear();
    shellyPlatform.changedDevices.clear();
    shellyPlatform.gatewayDevices.clear();
    shellyPlatform.bridgedDevices.clear();
    shellyPlatform.bluBridgedDevices.clear();
    (shellyPlatform as any).saveStoredDevices();
    (shellyPlatform as any).failsafeCount = 0;

    // Clean up the shelly instance
    shelly.devices.forEach((device: ShellyDevice) => {
      shelly.removeDevice(device);
      device.destroy();
    });
    (shelly as any)._devices.clear();
    clearInterval((shelly as any).fetchInterval);
  };

  beforeAll(async () => {
    // Create Matterbridge environment
    await createTestEnvironment();
    await createServerNode(MATTER_PORT);
    if (!MATTER_CREATE_ONLY) await startServerNode();
    matterbridge = getMatterbridge();
  }, 30000);

  beforeEach(async () => {
    // Clear all mocks before each test
    vi.clearAllMocks();
  });

  afterEach(async () => {
    // Clear the debug
    await setDebug(false);
  });

  afterAll(async () => {
    // Destroy Matterbridge environment
    if (MATTER_CREATE_ONLY) await flushServerNode();
    else await stopServerNode();
    await destroyTestEnvironment();
    // Restore all mocks
    vi.restoreAllMocks();
  }, 30000);

  it('should initialize platform with config name and version', () => {
    shellyPlatform = new ShellyPlatform(matterbridge, log, mockConfig);
    addMatterbridge(shellyPlatform);
    shelly = (shellyPlatform as any).shelly;
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Initializing platform: ${idn}${mockConfig.name}${rs}${db} v.${CYAN}${mockConfig.version}`);
    clearInterval((shelly as any).fetchInterval);
    shellyPlatform.config.entityBlackList = []; // First run turn off entity black list
    shellyPlatform.config.inputMomentaryList = ['shelly1-34945472A643', 'shelly1g4-A085E3BCA4C8']; // Add to input momentary list for testing
    shellyPlatform.config.inputLatchingList = ['shelly1pmg4-A085E3BD0544']; // Add to input latching list for testing
    shellyPlatform.config.inputContactList = ['shellyi4g3-5432045661B4']; // Add to input contact list for testing
  });

  const shellies = [
    // Shelly Gen1
    { id: 'shelly1-34945472A643', host: '192.168.1.240', port: 80, gen: 1 },
    { id: 'shelly1l-E8DB84AAD781', host: '192.168.1.241', port: 80, gen: 1 },
    { id: 'shellybulbduo-3494546BA551', host: '192.168.68.87', port: 80, gen: 1 },
    { id: 'shellybutton1-485519F31EA3', host: '192.168.1.233', port: 80, gen: 1 },
    { id: 'shellycolorbulb-485519EE12A7', host: '192.168.1.155', port: 80, gen: 1 },
    { id: 'shellydimmer2-98CDAC0D01BB', host: '192.168.1.184', port: 80, gen: 1 },
    { id: 'shellydw2-483FDA825476', host: '192.168.1.247', port: 80, gen: 1 },
    { id: 'shellyem3-485519D732F4', host: '192.168.1.249', port: 80, gen: 1 },
    { id: 'shellyflood-EC64C9C1DA9A', host: '192.168.1.248', port: 80, gen: 1 },
    { id: 'shellygas-7C87CEBCECE4', host: '192.168.68.165', port: 80, gen: 1 },
    { id: 'shellyht-703523', host: '192.168.1.176', port: 80, gen: 1 },
    { id: 'shellymotion2-8CF68108A6F5', host: '192.168.1.246', port: 80, gen: 1 },
    { id: 'shellymotionsensor-60A42386E566', host: '192.168.1.245', port: 80, gen: 1 },
    { id: 'shellyplug-s-C38EAB', host: '192.168.68.75', port: 80, gen: 1 },
    { id: 'shellyrgbw2-EC64C9D199AD', host: '192.168.1.152', port: 80, gen: 1 },
    { id: 'shellyrgbw2-EC64C9D3FFEF', host: '192.168.1.226', port: 80, gen: 1 },
    { id: 'shellyswitch25-3494546BBF7E', host: '192.168.1.222', port: 80, gen: 1 },
    { id: 'shellyswitch25-3494547BF36C', host: '192.168.1.236', port: 80, gen: 1 },
    { id: 'shellytrv-60A423D0E032', host: '192.168.24.122', port: 80, gen: 1 },
    { id: 'shellysmoke-XXXXXXXXXXXX', host: '192.168.33.3', port: 80, gen: 1 },

    // Gen2
    { id: 'shelly1mini-348518E0E804', host: '192.168.1.238', port: 80, gen: 2 },
    { id: 'shelly1pmmini-348518E04D44', host: '192.168.1.239', port: 80, gen: 2 },
    { id: 'shellyblugw-B0B21CFAAD18', host: '192.168.1.168', port: 80, gen: 2 },
    { id: 'shellywalldisplay-00082261E102', host: '192.168.1.167', port: 80, gen: 2 },

    // Gen2 plus
    { id: 'shellyplus010v-80646FE1FAC4', host: '192.168.1.160', port: 80, gen: 2 },
    { id: 'shellyplus1-E465B8F3028C', host: '192.168.1.237', port: 80, gen: 2 },
    { id: 'shellyplus1pm-441793D69718', host: '192.168.1.217', port: 80, gen: 2 },
    { id: 'shellyplus2pm-30C922810DA0', host: '192.168.1.85', port: 80, gen: 2 },
    { id: 'shellyplus2pm-30C92286CB68', host: '192.168.1.86', port: 80, gen: 2 },
    { id: 'shellyplus2pm-5443B23D81F8', host: '192.168.1.218', port: 80, gen: 2 },
    { id: 'shellyplus2pm-C4D8D5517C68', host: '192.168.1.163', port: 80, gen: 2 },
    { id: 'shellyplusi4-CC7B5C8AEA2C', host: '192.168.1.224', port: 80, gen: 2 },
    { id: 'shellyplusi4-D48AFC41B6F4', host: '192.168.1.161', port: 80, gen: 2 },
    { id: 'shellyplusplugs-E86BEAEAA000', host: '192.168.1.153', port: 80, gen: 2 },
    { id: 'shellyplusrgbwpm-A0A3B35C7024', host: '192.168.1.180', port: 80, gen: 2 },
    { id: 'shellyplusrgbwpm-ECC9FF4CEAF0', host: '192.168.1.171', port: 80, gen: 2 },
    { id: 'shellyplussmoke-E08CFE8BD798', host: '192.168.68.164', port: 80, gen: 2 },
    { id: 'shellyplus2pm-1C692044F140', host: '192.168.70.20', port: 80, gen: 2 },

    // Gen2 pro
    { id: 'shellypro1pm-EC6260927F7C', host: '192.168.68.56', port: 80, gen: 2 },
    { id: 'shellypro2cover-0CB815FC11B4', host: '192.168.68.104', port: 80, gen: 2 },
    { id: 'shellypro2pm-EC62608C9C00', host: '192.168.68.95', port: 80, gen: 2 },
    { id: 'shellypro3em-A0DD6CA0C27C', host: '192.168.68.93', port: 80, gen: 2 },
    { id: 'shellypro4pm-34987A67D7D0', host: '192.168.68.54', port: 80, gen: 2 },
    { id: 'shellyprodm1pm-34987A4957C4', host: '192.168.68.57', port: 80, gen: 2 },
    { id: 'shellyproem50-A0DD6CA09158', host: '192.168.70.24', port: 80, gen: 2 },
    { id: 'shellyprorgbwwpm-2CBCBBA78F00', host: '10.101.9.36', port: 80, gen: 2 },
    { id: 'shellyprorgbwwpm-AC1518784844', host: '192.168.70.24', port: 80, gen: 2 },

    // Gen3
    { id: 'shelly1g3-34B7DACAC830', host: '192.168.70.7', port: 80, gen: 3 },
    { id: 'shelly1minig3-543204547478', host: '192.168.70.5', port: 80, gen: 3 },
    { id: 'shelly1pmg3-34B7DAC68344', host: '192.168.68.89', port: 80, gen: 3 },
    { id: 'shelly1pmminig3-543204519264', host: '192.168.68.96', port: 80, gen: 3 },
    { id: 'shelly2pmg3-34CDB0770C4C', host: '192.168.68.91', port: 80, gen: 3 },
    { id: 'shelly2pmg3-34CDB0770C4E', host: '192.168.68.92', port: 80, gen: 3 },
    { id: 'shellyblugwg3-34CDB077BCD4', host: '192.168.68.90', port: 80, gen: 3 },
    { id: 'shellyddimmerg3-84FCE636832C', host: '192.168.68.80', port: 80, gen: 3 },
    { id: 'shellyemg3-84FCE636582C', host: '192.168.68.83', port: 80, gen: 3 },
    { id: 'shellyhtg3-3030F9EC8468', host: '192.168.70.12', port: 80, gen: 3 },
    { id: 'shellyi4g3-5432045661B4', host: '192.168.68.76', port: 80, gen: 3 },
    { id: 'shellyplugsg3-8CBFEAA133F0', host: '192.168.68.59', port: 80, gen: 3 },
    { id: 'shellypmminig3-84FCE63957F4', host: '192.168.68.50', port: 80, gen: 3 },

    // Gen4
    { id: 'shelly1g4-A085E3BCA4C8', host: '192.168.70.1', port: 80, gen: 4 },
    { id: 'shelly1pmg4-A085E3BD0544', host: '192.168.70.3', port: 80, gen: 4 },
    { id: 'shelly1minig4-A085E3BB944C', host: '192.168.70.2', port: 80, gen: 4 },
    { id: 'shelly1pmminig4-CCBA97C64580', host: '192.168.70.4', port: 80, gen: 4 },
    { id: 'shellyemminig4-D885ACEF41A8', host: '192.168.68.95', port: 80, gen: 4 },
    { id: 'shelly2pmg4-98A316721128', host: '192.168.68.75', port: 80, gen: 4 },
    { id: 'shellypstripg4-D885ACE52518', host: '192.168.68.93', port: 80, gen: 4 },
    { id: 'shellyfloodg4-D885ACE9173C', host: '192.168.70.28', port: 80, gen: 4 },
  ];

  const debugDevice = '';

  for (const shellyId of shellies) {
    if (debugDevice && shellyId.id !== debugDevice) continue;
    let device: ShellyDevice | undefined;
    let endpoint: MatterbridgeEndpoint | undefined;

    it(`should load shelly ${shellyId.id}`, async () => {
      if (shellyId.id === debugDevice) await setDebug(true);
      device = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', `${shellyId.id}.json`));
      expect(device).not.toBeUndefined();
      if (!device) return;
    });

    it(`should add shelly ${shellyId.id}`, async () => {
      if (shellyId.id === debugDevice) await setDebug(true);
      expect(device).not.toBeUndefined();
      if (!device) return;
      await shelly.addDevice(device);
      const id = device.id;
      await waiter(`Shelly ${id} added`, () => shellyPlatform.bridgedDevices.has(id), true, 5000, 10);
      expect(loggerInfoSpy).toHaveBeenCalledWith(`Shelly added ${idn}${device.name}${rs} device id ${hk}${device.id}${rs}${nf} host ${zb}${device.host}${nf}`);
      expect(shelly.hasDevice(device.id)).toBe(true);
      expect(shellyPlatform.bridgedDevices.has(device.id)).toBe(true);
      endpoint = shellyPlatform.bridgedDevices.get(device.id);
    });

    if (shellyId.id === 'shelly1-34945472A643') {
      it(`should not update and log errors`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'unknown', 'unknown', null);
        expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`shellyUpdateHandler error: endpoint unknown not found for shelly device ${dn}${device.id}${db}`));
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'unknown', 'unknown', null, 'PowerSource');
        expect(loggerDebugSpy).toHaveBeenCalledWith(expect.stringContaining(`shellyUpdateHandler error: component unknown not found for shelly device ${dn}${device.id}${db}`));
      });

      it(`should trigger input events Gen1 devices`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('input:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('input:0')).not.toBeUndefined();
        device.getComponent('input:0')?.setValue('event', ''); // Invalid event
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'input:0', 'event_cnt', 1);
        device.getComponent('input:0')?.setValue('event', 'S'); // Single
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'input:0', 'event_cnt', 1);
        device.getComponent('input:0')?.setValue('event', 'SS'); // Double
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'input:0', 'event_cnt', 1);
        device.getComponent('input:0')?.setValue('event', 'L'); // Long
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'input:0', 'event_cnt', 1);
      });
    }

    if (shellyId.id === 'shellypro3em-A0DD6CA0C27C') {
      it(`should nest the phase endpoints under the em:0 Tree Topology total`, async () => {
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        // Device Library § 14.9.6.1 (figure 31): em:0 (total) is a Tree Topology endpoint whose PartsList holds the three phases
        const em0 = endpoint.getChildEndpointById('em:0');
        expect(em0).not.toBeUndefined();
        if (!em0) return;
        expect(featuresFor(em0, 'powerTopology')).toEqual(expect.objectContaining({ treeTopology: true, nodeTopology: false }));
        const phases = ['em:1', 'em:2', 'em:3'].map((id) => em0.getChildEndpointById(id));
        expect(phases.map((phase) => phase?.id)).toEqual(['em:1', 'em:2', 'em:3']);
        expect(em0.getAttribute('descriptor', 'partsList')).toEqual(phases.map((phase) => phase?.number));
        expect(['em:1', 'em:2', 'em:3'].map((id) => endpoint?.getChildEndpointById(id))).toEqual([undefined, undefined, undefined]);
        expect(findChildEndpointById(endpoint, 'em:2')).toBe(phases[1]);
        expect(findChildEndpointById(endpoint, 'unknown')).toBeUndefined();
      });

      it(`should route the phase updates to the nested phase endpoints`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        const phaseB = findChildEndpointById(endpoint, 'em:2');
        expect(phaseB).not.toBeUndefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'em:0', 'b_act_power', 123.4);
        await flushAsync();
        expect(phaseB?.getAttribute(ElectricalPowerMeasurement.id, 'activePower')).toBe(123400);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'em:3', 'act_power', 56.7);
        await flushAsync();
        expect(findChildEndpointById(endpoint, 'em:3')?.getAttribute(ElectricalPowerMeasurement.id, 'activePower')).toBe(56700);
      });

      it(`should list the total and the nested phases in the bridged node PartsList and PowerSource EndpointList`, async () => {
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        const root = endpoint;
        const meters = ['em:0', 'em:1', 'em:2', 'em:3'].map((id) => findChildEndpointById(root, id)?.number);
        expect(meters).not.toContain(undefined);
        // Device Library § 2.5.6: a Bridged Node lists all its descendants, not only its direct children
        expect(endpoint.getAttribute('descriptor', 'partsList')).toEqual(expect.arrayContaining(meters));
        // Core § 11.7.7.32: the list includes the endpoint of the PowerSource cluster and all the endpoints it powers
        expect(endpoint.getAttribute(PowerSource.id, 'endpointList')).toEqual(expect.arrayContaining([endpoint.number, ...meters]));
      });

      it(`should configure the total and the nested phase endpoints in onConfigure`, async () => {
        if (!device || !endpoint) throw new Error('Missing triphase fixture');
        const root = endpoint;
        const meters = [
          { id: 'em:0', power: 600, energy: 6000 },
          { id: 'em:1', power: 100, energy: 1000 },
          { id: 'em:2', power: 200, energy: 2000 },
          { id: 'em:3', power: 300, energy: 3000 },
        ].map((meter) => ({ ...meter, child: findChildEndpointById(root, meter.id) }));
        for (const { id, power, energy } of meters) {
          device.getComponent(id)?.setValue('act_power', power);
          device.getComponent(id)?.setValue('total_act_energy', energy);
        }
        await flushAsync();
        // Overwrite what the live updates wrote, so only onConfigure() can restore the values
        for (const { child } of meters) {
          await child?.setAttribute(ElectricalPowerMeasurement.id, 'activePower', null);
          await child?.setAttribute(ElectricalEnergyMeasurement.id, 'cumulativeEnergyImported', null);
          expect(child?.getAttribute(ElectricalPowerMeasurement.id, 'activePower')).toBeNull();
        }
        await shellyPlatform.onConfigure();
        await flushAsync();
        for (const { child, power, energy } of meters) {
          expect(child?.getAttribute(ElectricalPowerMeasurement.id, 'activePower')).toBe(power * 1000);
          expect(child?.getAttribute(ElectricalEnergyMeasurement.id, 'cumulativeEnergyImported')).toEqual(expect.objectContaining({ energy: energy * 1000 }));
        }
      });
    }

    if (shellyId.id === 'shellybulbduo-3494546BA551') {
      it('should report the reciprocal color temperature for a Gen 1 light', async () => {
        if (!device || !endpoint) throw new Error('Missing Gen 1 light fixture');
        const light = endpoint.getChildEndpointById('light:0');
        if (!light) throw new Error('Missing Gen 1 light endpoint');

        expect(light.getAttribute(ColorControl, 'colorTempPhysicalMinMireds')).toBe(154);
        expect(light.getAttribute(ColorControl, 'colorTempPhysicalMaxMireds')).toBe(370);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'light:0', 'temp', 5000);
        await flushAsync();
        expect(light.getAttribute(ColorControl, 'colorTemperatureMireds')).toBe(200);

        const component = device.getComponent('light:0');
        if (!component) throw new Error('Missing Gen 1 light component');
        component.setValue('temp', 4000);
        await shellyPlatform.onConfigure();
        expect(light.getAttribute(ColorControl, 'colorTemperatureMireds')).toBe(250);
      });

      it.each([
        { minMireds: undefined, maxMireds: 370 },
        { minMireds: 154, maxMireds: undefined },
      ])('should skip a Kelvin report with missing Matter bounds ($minMireds, $maxMireds)', async ({ minMireds, maxMireds }) => {
        if (!device || !endpoint) throw new Error('Missing Gen 1 light fixture');
        const light = endpoint.getChildEndpointById('light:0');
        if (!light) throw new Error('Missing Gen 1 light endpoint');

        const getAttribute = vi.spyOn(light, 'getAttribute').mockReturnValueOnce(minMireds).mockReturnValueOnce(maxMireds);
        const setCluster = vi.spyOn(light, 'setCluster');
        try {
          await updateShellyColorTemperature(light, 5000, device);
          expect(setCluster).not.toHaveBeenCalled();
        } finally {
          getAttribute.mockRestore();
          setCluster.mockRestore();
        }
      });

      it('should skip a Kelvin report on an endpoint without Color Control', async () => {
        if (!device || !endpoint) throw new Error('Missing Gen 1 light fixture');
        const setCluster = vi.spyOn(endpoint, 'setCluster');
        try {
          await updateShellyColorTemperature(endpoint, 5000, device);
          expect(setCluster).not.toHaveBeenCalled();
        } finally {
          setCluster.mockRestore();
        }
      });

      it(`should keep the exact level when the brightness is the echo of the level and update it when the brightness changes`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        const light = endpoint.getChildEndpointById('light:0');
        expect(light).not.toBeUndefined();
        if (!light) return;

        // Echo of Level(1) sent for level 1: shellyToMatter(1) would be 3
        await light.setAttribute(LevelControl, 'currentLevel', 1);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'light:0', 'brightness', 1);
        await flushAsync();
        expect(light.getAttribute(LevelControl, 'currentLevel')).toBe(1);

        // Echo of Level(79) sent for level 200: shellyToMatter(79) would be 201
        await light.setAttribute(LevelControl, 'currentLevel', 200);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'light:0', 'brightness', 79);
        await flushAsync();
        expect(light.getAttribute(LevelControl, 'currentLevel')).toBe(200);

        // A brightness changed on the device updates the level
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'light:0', 'brightness', 50);
        await flushAsync();
        expect(light.getAttribute(LevelControl, 'currentLevel')).toBe(127);
      });
    }

    if (shellyId.id === 'shelly1pmg4-A085E3BD0544') {
      it(`should trigger a latching Press event for shelly1pmg4`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('input:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('input:0')).not.toBeUndefined();
        // shelly1pmg4 is on the inputLatchingList (see config above): a true state should trigger the 'Press' event
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'input:0', 'state', true);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'input:0', 'state', false);
      });
    }

    if (shellyId.id === 'shellybutton1-485519F31EA3') {
      it(`should update charging Gen1 battery devices`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('battery')).not.toBeUndefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'battery', 'level', 9, 'PowerSource');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'battery', 'level', 19, 'PowerSource');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'battery', 'level', 100, 'PowerSource');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'battery', 'charging', 0, 'PowerSource');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'battery', 'charging', 1, 'PowerSource');
      });
    }

    if (shellyId.id === 'shellyhtg3-3030F9EC8468') {
      it(`should update charging Gen3 battery devices`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('devicepower:0')).not.toBeUndefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'devicepower:0', 'battery', { V: 12, percent: 9 }, 'PowerSource');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'devicepower:0', 'battery', { V: 12, percent: 19 }, 'PowerSource');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'devicepower:0', 'battery', { V: 12, percent: 100 }, 'PowerSource');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'devicepower:0', 'charging', 0, 'PowerSource');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'devicepower:0', 'charging', 1, 'PowerSource');
        // Out-of-range voltage should be skipped
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'devicepower:0', 'battery', { V: 20, percent: 50 }, 'PowerSource');
      });
    }

    if (shellyId.id === 'shellysmoke-XXXXXXXXXXXX') {
      it(`should update alarm for shellysmoke`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('smoke')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('smoke')).not.toBeUndefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'smoke', 'smoke', false);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'smoke', 'smoke', true);

        // The smoke child PowerSource starts from the device battery and follows the bridged node PowerSource
        const smoke = endpoint.getChildEndpointByOriginalId('smoke');
        expect(smoke?.hasClusterServer(PowerSource)).toBe(true);
        expect(smoke?.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(endpoint.getAttribute(PowerSource.id, 'batPercentRemaining'));
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'battery', 'level', 15, 'PowerSource');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'battery', 'voltage', 2.9, 'PowerSource');
        await flushAsync();
        expect(smoke?.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(30);
        expect(smoke?.getAttribute(PowerSource.id, 'batChargeLevel')).toBe(PowerSource.BatChargeLevel.Warning);
        expect(smoke?.getAttribute(PowerSource.id, 'batVoltage')).toBe(2900);
        expect(endpoint.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(30);
      });
    }

    if (shellyId.id === 'shellyplussmoke-E08CFE8BD798') {
      it(`should update alarm for shellyplussmoke`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('smoke:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('smoke:0')).not.toBeUndefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'smoke:0', 'alarm', false);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'smoke:0', 'alarm', true);

        // The smoke child PowerSource starts from the device battery and follows the bridged node PowerSource
        const smoke = endpoint.getChildEndpointByOriginalId('smoke:0');
        expect(smoke?.hasClusterServer(PowerSource)).toBe(true);
        expect(smoke?.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(endpoint.getAttribute(PowerSource.id, 'batPercentRemaining'));
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'devicepower:0', 'battery', { V: 2.9, percent: 15 }, 'PowerSource');
        await flushAsync();
        expect(smoke?.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(30);
        expect(smoke?.getAttribute(PowerSource.id, 'batChargeLevel')).toBe(PowerSource.BatChargeLevel.Warning);
        expect(smoke?.getAttribute(PowerSource.id, 'batVoltage')).toBe(2900);
        expect(endpoint.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(30);
      });
    }

    if (shellyId.id === 'shellydw2-483FDA825476') {
      it(`should update lux and vibration for shellydw2`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('vibration')).not.toBeUndefined();
        expect(device.getComponent('vibration')?.hasProperty('vibration')).toBeTruthy();
        expect(device.getComponent('lux')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('vibration')).not.toBeUndefined();
        const lux = endpoint.getChildEndpointByOriginalId('lux');
        expect(lux).toBeDefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'vibration', 'vibration', true);
        for (const [value, expected] of [
          [0, 0],
          [0.5, 0],
          [1, 1],
          [4000000, 0xfffe],
        ]) {
          shellyUpdateHandler(shellyPlatform, endpoint, device, 'lux', 'value', value);
          await flushAsync(3, 10, 0);
          expect(lux?.getAttribute(IlluminanceMeasurement.id, 'measuredValue')).toBe(expected);
        }
      });
    }

    if (shellyId.id === 'shellytrv-60A423D0E032') {
      it(`should update thermostat for shellytrv`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('thermostat:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('thermostat:0')).not.toBeUndefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'target_t', { enabled: false, value: 21 });
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'target_t', { enabled: true, value: 21 });
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'tmp', { value: 21, is_valid: true });
        // enabled is neither strictly true nor false: neither systemMode branch should fire
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'target_t', { enabled: undefined, value: 50 }); // value also out of range (4-31)
        // is_valid false: the localTemperature update should be skipped
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'tmp', { value: 21, is_valid: false });
      });

      it(`should not update thermostat when the device gen is not yet known`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        const originalGen = device.gen;
        device.gen = 0; // Simulate a device whose generation has not been detected yet
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'target_t', { enabled: true, value: 21 });
        device.gen = originalGen;
      });
    }

    if (shellyId.id === 'shellywalldisplay-00082261E102') {
      it(`should update thermostat for shellywalldisplay`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('thermostat:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('thermostat:0')).not.toBeUndefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'enable', false);
        device.getComponent('thermostat:0')?.setValue('type', 'heating');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'enable', true);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'target_C', 21);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'current_C', 21);
        const dataEndpoint = endpoint.getChildEndpointByOriginalId('thermostat:0');
        if (!dataEndpoint) return;
        dataEndpoint.setAttribute = async (): Promise<boolean> => {
          return true;
        };
        device.getComponent('thermostat:0')?.setValue('type', 'cooling');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'enable', true);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'target_C', 23);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'current_C', 23);
        // type is neither 'heating' nor 'cooling': no systemMode branch should fire
        device.getComponent('thermostat:0')?.setValue('type', 'auto');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'thermostat:0', 'enable', true);
      });
    }

    if (shellyId.id === 'shellyswitch25-3494546BBF7E') {
      it(`should update roller for shellyswitch25`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('sys')).not.toBeUndefined();
        device.getComponent('sys')?.setValue('voltage', 230);
        expect(device.getComponent('roller:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('roller:0')).not.toBeUndefined();
        device.coverUpdateTimeoutMs = 1; // Set shorter cover update timeout for testing
        await endpoint.getChildEndpointByOriginalId('roller:0')?.setAttribute('WindowCovering', 'currentPositionLiftPercent100ths', 3000, shellyPlatform.log); // Set feature to support stop command
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'roller:0', 'state', 'stop');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'roller:0', 'state', 'open');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'roller:0', 'state', 'close');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'roller:0', 'current_pos', 50);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'roller:0', 'target_pos', 50);

        // An out-of-range sys voltage should not be forwarded to the ElectricalPowerMeasurement cluster
        expect(device.getComponent('meter:0')).not.toBeUndefined();
        device.getComponent('sys')?.setValue('voltage', 5); // Below the minimum of 10
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'meter:0', 'power', 50);
        device.getComponent('sys')?.setValue('voltage', 230); // Restore a valid voltage for subsequent tests
      });
    }

    if (shellyId.id === 'shellycolorbulb-485519EE12A7') {
      it('should keep hue and saturation mode when configuring a Gen 1 bulb in its color profile', async () => {
        if (!device || !endpoint) throw new Error('Missing Gen 1 color bulb fixture');
        const light = endpoint.getChildEndpointById('light:0');
        if (!light) throw new Error('Missing Gen 1 color bulb endpoint');

        expect(device.getComponent('light:0')?.getProperty('temp')?.value).toBe(6465);
        expect(light.getAttribute(ColorControl, 'colorTempPhysicalMinMireds')).toBe(154);
        expect(light.getAttribute(ColorControl, 'colorTempPhysicalMaxMireds')).toBe(333);
        // Set the profile explicitly because this fixture supplies the mode in its status payload.
        const originalProfile = device.profile;
        device.profile = 'color';
        try {
          // White has no hue: onConfigure() sets the saturation to 0 and keeps the stored hue
          const component = device.getComponent('light:0');
          component?.setValue('red', 255);
          component?.setValue('green', 255);
          component?.setValue('blue', 255);
          await light.setAttribute(ColorControl, 'currentHue', 100);
          await shellyPlatform.onConfigure();
          expect(light.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
          expect(light.getAttribute(ColorControl, 'colorTemperatureMireds')).toBe(333);
          expect(light.getAttribute(ColorControl, 'currentHue')).toBe(100);
          expect(light.getAttribute(ColorControl, 'currentSaturation')).toBe(0);
          // A saturated color sets the hue again
          component?.setValue('green', 0);
          component?.setValue('blue', 0);
          await shellyPlatform.onConfigure();
          expect(light.getAttribute(ColorControl, 'currentHue')).toBe(0);
          expect(light.getAttribute(ColorControl, 'currentSaturation')).toBe(254);

          // A temp update in the color profile is not reported, as in onConfigure()
          shellyUpdateHandler(shellyPlatform, endpoint, device, 'light:0', 'temp', 4000);
          await flushAsync();
          expect(light.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
          expect(light.getAttribute(ColorControl, 'colorTemperatureMireds')).toBe(333);

          // Outside the color profile the temp update switches to color temperature mode
          device.profile = 'white';
          shellyUpdateHandler(shellyPlatform, endpoint, device, 'light:0', 'temp', 4000);
          await flushAsync();
          expect(light.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.ColorTemperatureMireds);
          expect(light.getAttribute(ColorControl, 'colorTemperatureMireds')).toBe(250);
        } finally {
          device.profile = originalProfile;
        }
      });

      it(`should update light for shellycolorbulb`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('light:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('light:0')).not.toBeUndefined();
        device.colorUpdateTimeoutMs = 10; // Set shorter color update timeout for testing
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'light:0', 'red', 128);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'light:0', 'green', 128);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'light:0', 'blue', 128);
        await flushAsync(undefined, undefined, 50);
      });

      it('should keep the hue when a Gen 1 color update has saturation 0', async () => {
        if (!device || !endpoint) throw new Error('Missing Gen 1 color bulb fixture');
        const light = endpoint.getChildEndpointById('light:0');
        const component = device.getComponent('light:0');
        if (!light || !component) throw new Error('Missing Gen 1 color bulb endpoint');
        device.colorUpdateTimeoutMs = 10; // Set shorter color update timeout for testing
        await light.setAttribute(ColorControl, 'currentHue', 100);
        await light.setAttribute(ColorControl, 'currentSaturation', 100);
        await light.setAttribute(ColorControl, 'colorMode', ColorControl.ColorMode.CurrentXAndCurrentY);
        await light.setAttribute(ColorControl, 'enhancedColorMode', ColorControl.EnhancedColorMode.CurrentXAndCurrentY);
        // White and gray have no hue: the saturation goes to 0 and the hue stays 100
        component.setValue('red', 255);
        component.setValue('green', 255);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'light:0', 'blue', 255);
        await vi.waitFor(() => expect(light.getAttribute(ColorControl, 'currentSaturation')).toBe(0));
        expect(light.getAttribute(ColorControl, 'currentHue')).toBe(100);
        // The color update sets ColorMode and EnhancedColorMode to hue and saturation
        await vi.waitFor(() => expect(light.getAttribute(ColorControl, 'enhancedColorMode')).toBe(ColorControl.EnhancedColorMode.CurrentHueAndCurrentSaturation));
        expect(light.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
        // A saturated color sets the hue again
        component.setValue('green', 0);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'light:0', 'blue', 0);
        await vi.waitFor(() => expect(light.getAttribute(ColorControl, 'currentSaturation')).toBe(254));
        expect(light.getAttribute(ColorControl, 'currentHue')).toBe(0);
      });
    }

    if (shellyId.id === 'shellyfloodg4-D885ACE9173C') {
      it(`should update alarm for shellyfloodg4`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('flood:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('flood:0')).not.toBeUndefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'flood:0', 'alarm', false);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'flood:0', 'alarm', true);
      });
    }

    if (shellyId.id === 'shellypstripg4-D885ACE52518') {
      it(`should update power for shellypstripg4`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('switch:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('switch:0')).not.toBeUndefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'switch:0', 'apower', 100);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'switch:1', 'apower', 200);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'switch:2', 'apower', 50);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'switch:3', 'apower', 0);
      });
    }

    if (shellyId.id === 'shellyemminig4-D885ACEF41A8') {
      it('should update frequency only when the reading is between 0 and 100 Hz', () => {
        expect(device).toBeDefined();
        expect(endpoint).toBeDefined();
        if (!device || !endpoint) return;
        const meter = endpoint.getChildEndpointByOriginalId('em1:0');
        expect(meter).toBeDefined();
        if (!meter) return;
        const setAttributeSpy = vi.spyOn(meter, 'setAttribute').mockResolvedValue(true);
        try {
          for (const value of [0, 50.1, 100]) {
            setAttributeSpy.mockClear();
            shellyUpdateHandler(shellyPlatform, endpoint, device, 'em1:0', 'freq', value);
            expect(setAttributeSpy).toHaveBeenCalledWith(expect.any(Number), 'frequency', Math.round(value * 1000), device.log);
          }
          for (const value of [-0.1, 100.1]) {
            setAttributeSpy.mockClear();
            shellyUpdateHandler(shellyPlatform, endpoint, device, 'em1:0', 'freq', value);
            expect(setAttributeSpy).not.toHaveBeenCalled();
          }
        } finally {
          setAttributeSpy.mockRestore();
        }
      });

      it(`should update power for shellyemminig4`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('em1:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('em1:0')).not.toBeUndefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'em1:0', 'act_power', 100);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'em1:0', 'voltage', 230);
      });
    }

    if (shellyId.id === 'shellyplus2pm-1C692044F140') {
      it(`should update cover for shellyplus2pm cover`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('cover:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('cover:0')).not.toBeUndefined();
        device.coverUpdateTimeoutMs = 1; // Set shorter cover update timeout for testing
        await endpoint.getChildEndpointByOriginalId('cover:0')?.setAttribute('WindowCovering', 'currentPositionLiftPercent100ths', 3000, shellyPlatform.log);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'cover:0', 'state', 'stopped');
        await flushAsync(undefined, undefined, 10);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'cover:0', 'state', 'open');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'cover:0', 'state', 'closed');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'cover:0', 'state', 'opening');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'cover:0', 'state', 'closing');
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'cover:0', 'current_pos', 50);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'cover:0', 'target_pos', 50);
      });
    }

    if (shellyId.id === 'shelly2pmg3-34CDB0770C4E') {
      it(`should update cover tilt for shelly2pmg3 with slat control enabled`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('cover:0')).not.toBeUndefined();
        expect(device.getComponent('cover:0')?.hasProperty('slat_pos')).toBe(true);
        const coverEndpoint = endpoint.getChildEndpointByOriginalId('cover:0');
        expect(coverEndpoint).not.toBeUndefined();
        if (!coverEndpoint) return;
        expect(coverEndpoint.hasAttributeServer('WindowCovering', 'currentPositionTiltPercent100ths')).toBe(true);
        expect(coverEndpoint.hasAttributeServer('WindowCovering', 'targetPositionTiltPercent100ths')).toBe(true);
        // Matter uses 10000 = fully closed   0 = fully opened
        // Shelly uses 0 = fully closed   100 = fully opened
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'cover:0', 'slat_pos', 50);
        await waiter('Cover tilt target', () => coverEndpoint.getAttribute('WindowCovering', 'targetPositionTiltPercent100ths') === 5000, true, 5000, 10);
        expect(coverEndpoint.getAttribute('WindowCovering', 'currentPositionTiltPercent100ths')).toBe(5000);
        expect(coverEndpoint.getAttribute('WindowCovering', 'targetPositionTiltPercent100ths')).toBe(5000);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'cover:0', 'slat_pos', 100); // Slats fully open
        await waiter('Cover tilt target', () => coverEndpoint.getAttribute('WindowCovering', 'targetPositionTiltPercent100ths') === 0, true, 5000, 10);
        expect(coverEndpoint.getAttribute('WindowCovering', 'currentPositionTiltPercent100ths')).toBe(0);
        expect(coverEndpoint.getAttribute('WindowCovering', 'targetPositionTiltPercent100ths')).toBe(0);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'cover:0', 'slat_pos', 0); // Slats fully closed
        await waiter('Cover tilt target', () => coverEndpoint.getAttribute('WindowCovering', 'targetPositionTiltPercent100ths') === 10000, true, 5000, 10);
        expect(coverEndpoint.getAttribute('WindowCovering', 'currentPositionTiltPercent100ths')).toBe(10000);
        expect(coverEndpoint.getAttribute('WindowCovering', 'targetPositionTiltPercent100ths')).toBe(10000);
        // Invalid slat_pos values are ignored
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'cover:0', 'slat_pos', null);
        await flushAsync(undefined, undefined, 10);
        expect(coverEndpoint.getAttribute('WindowCovering', 'currentPositionTiltPercent100ths')).toBe(10000);
      });
    }

    if (shellyId.id === 'shelly2pmg4-98A316721128') {
      it(`should update power for shelly2pmg4`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('switch:0')).not.toBeUndefined();
        expect(endpoint.getChildEndpointByOriginalId('switch:0')).not.toBeUndefined();
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'switch:0', 'apower', 100);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'switch:1', 'apower', 200);
      });
    }

    if (shellyId.id === 'shellyplug-s-C38EAB') {
      it(`should calculate current from a component's own power and voltage`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        const meter = device.getComponent('meter:0');
        expect(meter).not.toBeUndefined();
        if (!meter) return;
        // shellyplug-s meters do not report their own voltage: add it directly to exercise the fallback calculation
        meter.addProperty(new ShellyProperty(meter, 'voltage', 230));
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'meter:0', 'power', 50);
      });
    }

    if (shellyId.id === 'shellyplus1pm-441793D69718') {
      it(`should update current for a component without act_power`, async () => {
        expect(device).not.toBeUndefined();
        if (!device) return;
        expect(endpoint).not.toBeUndefined();
        if (!endpoint) return;
        expect(device.getComponent('switch:0')).not.toBeUndefined();
        // shellyplus1pm reports 'apower', not 'act_power'
        expect(device.getComponent('switch:0')?.hasProperty('act_power')).toBe(false);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'switch:0', 'current', 1);

        // No real mock device reports 'current' without any of act_power/apower/power: build a synthetic
        // PowerMeter component to exercise the fallback power-from-current-and-voltage calculation.
        const synthetic = new ShellyComponent(device, 'synthetic:0', 'PowerMeter', { current: 1 });
        device.addComponent(synthetic);
        shellyUpdateHandler(shellyPlatform, endpoint, device, 'synthetic:0', 'current', 1, 'PowerSource');
      });
    }

    it(`should update shelly ${shellyId.id}`, async () => {
      if (shellyId.id === debugDevice) await setDebug(true);
      expect(device).not.toBeUndefined();
      if (!device) return;
      expect(endpoint).not.toBeUndefined();
      if (!endpoint) return;
      /*
      matterbridge.setLogLevel(LogLevel.NOTICE);
      log.logLevel = LogLevel.NOTICE;
      device.log.logLevel = LogLevel.NOTICE;
      */
      // await setDebug(true);
      for (const component of device.components) {
        for (const property of component.properties) {
          let dataEndpoint: MatterbridgeEndpoint | undefined;
          let endpointName: string | undefined;
          if (component.id === 'battery' || component.id === 'devicepower:0') {
            // console.warn(`Found component ${component.id} property ${property.key}`);
            endpointName = 'PowerSource';
            dataEndpoint = endpoint;
          }
          dataEndpoint ??= endpoint.getChildEndpointById(component.id);
          dataEndpoint ??= endpoint.getChildEndpointById(component.id.replace(':', ''));
          if (!dataEndpoint) {
            // console.warn(`No endpoint found for component ${component.id} property ${property.key}`);
            continue;
          }
          // console.warn(`Testing update for component ${component.id} property ${property.key} endpointName ${endpointName}`);
          shellyUpdateHandler(shellyPlatform, endpoint, device, component.id, property.key, property.value, endpointName);
          expect(loggerInfoSpy).toHaveBeenCalledWith(expect.stringContaining(`${db}Shelly message for device ${idn}${device.id}${rs}${db}`));
          await flushAsync(undefined, undefined, 0);
        }
      }
      await flushAsync(undefined, undefined, 50);
    }, 60000);

    it(`should destroy shelly ${shellyId.id}`, async () => {
      if (shellyId.id === debugDevice) await setDebug(true);
      expect(device).not.toBeUndefined();
      if (!device) return;
      device.destroy();
    });
  }

  it('should call onShutdown with reason', async () => {
    await shellyPlatform.onShutdown('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Shutting down platform ${mockConfig.name} with reason: Test reason...`);
  });
});
