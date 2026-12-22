/**
 * @file vitest/module.test.ts
 * @description This file contains the tests for the ShellyPlatform class.
 * @author Luca Liguori
 */

/* oxlint-disable typescript/no-non-null-assertion -- endpoints/components are known to exist at these points in the test flow */
/* oxlint-disable typescript/no-misused-promises -- spying on a method via 'name' as any erases its async signature */

const NAME = 'Platform';
const MATTER_PORT = 6000;
const MATTER_CREATE_ONLY = false;

import { mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { featuresFor, invokeSubscribeHandler, type MatterbridgeEndpoint, type PlatformMatterbridge } from 'matterbridge';
import { CYAN, db, dn, er, GREEN, hk, idn, LogLevel, nf, or, rs, wr, YELLOW, zb } from 'matterbridge/logger';
import { ElectricalMeasurementTag, PowerSourceTag } from 'matterbridge/matter';
import { OnOffBehavior, RelativeHumidityMeasurementBehavior, TemperatureMeasurementBehavior } from 'matterbridge/matter/behaviors';
import {
  Binding,
  BooleanState,
  BridgedDeviceBasicInformation,
  ColorControl,
  Descriptor,
  ElectricalEnergyMeasurement,
  ElectricalPowerMeasurement,
  Groups,
  Identify,
  IlluminanceMeasurement,
  LevelControl,
  ModeSelect,
  OccupancySensing,
  OnOff,
  PowerSource,
  PowerTopology,
  RelativeHumidityMeasurement,
  SmokeCoAlarm,
  Switch,
  TemperatureMeasurement,
  Thermostat,
} from 'matterbridge/matter/clusters';
import { flushAsync } from 'matterbridge/test-utils';
import { getMoveRequest, getMoveToHueRequest, getMoveToLevelRequest, getMoveToSaturationRequest, getStepRequest, getStopRequest } from 'matterbridge/test-utils/matter';
import {
  addMatterbridge,
  createServerNode,
  createTestEnvironment,
  destroyTestEnvironment,
  flushServerNode,
  getMatterbridge,
  log,
  loggerLogSpy,
  setDebug,
  setupTest,
  startServerNode,
  stopServerNode,
} from 'matterbridge/test-utils/vitest';
import { waiter } from 'matterbridge/utils';
import { onTestFinished } from 'vitest';

import { CoiotServer } from '../src/coiotServer.js';
import { type DiscoveredDevice, MdnsScanner } from '../src/mdnsScanner.js';
import initializePlugin, { ShellyPlatform, type ShellyPlatformConfig } from '../src/module.js';
import type { Shelly } from '../src/shelly.js';
import { ShellyDevice } from '../src/shellyDevice.js';
import { shellyFetch } from '../src/shellyFetch.js';
import { WsClient } from '../src/wsClient.js';
import { WsServer } from '../src/wsServer.js';

// Matterbridge adds the IndexBehavior ('index' cluster server) right after 'descriptor' on every endpoint with the BridgedNode device type.
const expectedClusterNames = (names: string[]): string[] => ['descriptor', 'index', ...names.slice(1)];

// Setup the test environment
await setupTest(NAME, false);

vi.mock('../src/shellyFetch.js', { spy: true });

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

function expectUnorderedNumberArray(actual: unknown, expected: number[]): void {
  expect(Array.isArray(actual)).toBe(true);
  expect((actual as number[]).toSorted((a, b) => a - b)).toEqual(expected.toSorted((a, b) => a - b));
}

describe('ShellyPlatform', () => {
  let matterbridge: PlatformMatterbridge;
  let shellyPlatform: ShellyPlatform;
  let shelly: Shelly;

  // const address = 'c4:cb:76:b3:cd:1f';

  const coapServerStartSpy = vi.spyOn(CoiotServer.prototype, 'start').mockImplementation(() => {});
  const coapServerStopSpy = vi.spyOn(CoiotServer.prototype, 'stop').mockImplementation(() => {});
  const coapServerRegisterDeviceSpy = vi.spyOn(CoiotServer.prototype, 'registerDevice').mockImplementation(async (host: string, id: string, registerOnly: boolean) => {});
  const wsServerStartSpy = vi.spyOn(WsServer.prototype, 'start').mockImplementation(() => {});
  const wsServerStopSpy = vi.spyOn(WsServer.prototype, 'stop').mockImplementation(() => {});
  const wsClientStartSpy = vi.spyOn(WsClient.prototype, 'start').mockImplementation(() => {});
  const wsClientStopSpy = vi.spyOn(WsClient.prototype, 'stop').mockImplementation(() => {});
  const mdnsScannerStartSpy = vi.spyOn(MdnsScanner.prototype, 'start');
  const mdnsScannerStopSpy = vi.spyOn(MdnsScanner.prototype, 'stop');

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
    // const shelly = (shellyPlatform as any).shelly as Shelly;
    shelly.devices.forEach((device: ShellyDevice) => {
      shelly.removeDevice(device);
      device.destroy();
    });
    (shelly as any)._devices.clear();
    clearInterval((shelly as any).fetchInterval);
  };

  // Call the async platform listeners directly and await them, so the test resumes as soon as the handlers are done
  const emitDiscovered = async (device: DiscoveredDevice): Promise<void> => {
    await Promise.all(shelly.listeners('discovered').map(async (listener) => (listener as (device: DiscoveredDevice) => Promise<void>)(device)));
  };

  const emitAdded = async (device: ShellyDevice): Promise<void> => {
    await Promise.all(shelly.listeners('add').map(async (listener) => (listener as (device: ShellyDevice) => Promise<void>)(device)));
  };

  const waitBridged = async (device: ShellyDevice): Promise<void> => {
    await waiter(`Shelly ${device.id} bridged`, () => shellyPlatform.bridgedDevices.has(device.id), true, 5000, 10);
  };

  // Add a device from the mock folder with a unique name, so the endpoint ids don't collide between the tests
  const addMockDevice = async (id: string, suffix: string): Promise<{ shellyDevice: ShellyDevice; device: MatterbridgeEndpoint }> => {
    onTestFinished(cleanup);
    const shellyDevice = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', `${id}.json`));
    if (!shellyDevice) throw new Error(`Failed to create ${id}`);
    shellyDevice.name = `${shellyDevice.name} ${suffix}`;
    await shelly.addDevice(shellyDevice);
    await waitBridged(shellyDevice);
    return { shellyDevice, device: shellyPlatform.bridgedDevices.get(id)! };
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
    // Clear debug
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

  it('should return an instance of ShellyPlatform', async () => {
    const platform = initializePlugin(matterbridge, log, mockConfig);
    expect(platform).toBeDefined();
    expect(platform).toBeInstanceOf(ShellyPlatform);
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.ERROR, expect.any(String));

    vi.clearAllMocks();
    await platform.onShutdown();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Shutting down platform'));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, 'NodeStorage is not initialized');
    (platform as any).shelly.destroy();
  });

  it('should initialize platform with config name and version', () => {
    shellyPlatform = new ShellyPlatform(matterbridge, log, mockConfig);
    addMatterbridge(shellyPlatform);
    shelly = (shellyPlatform as any).shelly;
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Initializing platform: ${idn}${mockConfig.name}${rs}${db} v.${CYAN}${mockConfig.version}`);
    clearInterval((shelly as any).fetchInterval);
    shellyPlatform.config.entityBlackList = []; // First run turn off entity black list
  });

  it('should reject Matterbridge versions below 3.11.8', () => {
    expect(() => new ShellyPlatform({ ...matterbridge, matterbridgeVersion: '3.11.7' }, log, mockConfig)).toThrow('This plugin requires Matterbridge version >= "3.11.8".');
  });

  it('should call onStart with reason and start mDNS', async () => {
    expect(shellyPlatform).toBeDefined();
    shellyPlatform.config.enableMdnsDiscover = true;

    await shellyPlatform.onStart('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, 'Started MdnsScanner for shelly devices.');
    expect((shellyPlatform as any).nodeStorageManager).toBeDefined();
    expect((shelly as any).mdnsScanner).toBeDefined();
    expect((shelly as any).mdnsScanner.isScanning).toBe(true);
    expect((shelly as any).coapServer).toBeDefined();
    expect((shelly as any).coapServer.isListening).toBe(false);
    expect((shelly as any).wsServer).toBeDefined();
    expect((shelly as any).wsServer.isListening).toBe(false);
    shellyPlatform.config.enableMdnsDiscover = false;
    (shelly as any).mdnsScanner?.stop();
    expect((shelly as any).mdnsScanner.isScanning).toBe(false);

    cleanup();
  });

  it('should call onStart with reason and reset the storage', async () => {
    shellyPlatform.config.enableStorageDiscover = false;
    shellyPlatform.config.resetStorageDiscover = true;
    await shellyPlatform.onStart('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Resetting the Shellies storage...`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Reset of Shellies storage done!`);
    expect((shellyPlatform as any).nodeStorageManager).toBeDefined();
    expect((shellyPlatform as any).storedDevices.size).toBe(0);
    shellyPlatform.config.resetStorageDiscover = false;

    cleanup();
  });

  it('should call onStart with reason and load from storageDiscover', async () => {
    shellyPlatform.config.enableStorageDiscover = true;
    shellyPlatform.storedDevices.clear();
    shellyPlatform.storedDevices.set('shellyemg3-84FCE636582C', { id: 'shellyemg3-84FCE636582C', host: 'invalid', port: 80, gen: 1 });
    shellyPlatform.storedDevices.set('shellyplus-34FCE636582C', { id: 'shellyplus-34FCE636582C', host: '192.168.255.1', port: 80, gen: 2 });
    expect(await (shellyPlatform as any).saveStoredDevices()).toBeTruthy();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Saving ${CYAN}2${db} discovered Shelly devices to the storage`);
    expect((shellyPlatform as any).storedDevices.size).toBe(2);

    const create = vi.spyOn(ShellyDevice, 'create' as any).mockImplementation(async () => {
      return Promise.resolve();
    });
    await shellyPlatform.onStart('Test reason');

    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Loading from storage 2 Shelly devices`);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.ERROR,
      `Stored Shelly device id ${hk}shellyemg3-84FCE636582C${er} host ${zb}invalid${er} is not valid. Please remove it from the storage.`,
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.DEBUG,
      `Loading from storage Shelly device ${hk}shellyplus-34FCE636582C${db} host ${zb}192.168.255.1${db} port ${CYAN}80${db} gen ${CYAN}2${db}`,
    );
    expect(shellyPlatform.storedDevices.size).toBe(2);
    shellyPlatform.config.enableStorageDiscover = false;

    create.mockRestore();
    cleanup();
  });

  it('should call onStart with reason and check failsafeCount', async () => {
    shellyPlatform.config.failsafeCount = 2;
    (shellyPlatform as any).failsafeCountSeconds = 1;

    await expect(shellyPlatform.onStart('Test reason')).rejects.toThrow();

    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.NOTICE, `Waiting for the configured number of 0/2 devices to be loaded.`);
    shellyPlatform.config.failsafeCount = 0;

    cleanup();
  });

  it('should call onStart with reason and add discovered devices', async () => {
    await shellyPlatform.onStart('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${mockConfig.name} with reason: Test reason...`);

    const create = vi.spyOn(ShellyDevice, 'create' as any).mockImplementation(async () => {
      return Promise.resolve();
    });

    await emitDiscovered({ id: 'shelly1l-E8DB84AAD781', host: '192.168.1.241', port: 80, gen: 1 });
    expect((shellyPlatform as any).discoveredDevices.size).toBe(1);
    expect((shelly as any)._devices.size).toBe(0);

    create.mockRestore();
    cleanup();
  });

  test('should reject every invalid added-device field', async () => {
    const createDevice = (): any => ({
      name: 'Test device',
      id: 'shellytest-AABBCC',
      host: '192.168.1.100',
      gen: 2,
      mac: 'AABBCC',
      model: 'TEST',
      firmware: '1.0.0',
      profile: undefined,
      sleepMode: false,
      log: { info: vi.fn() },
      logDevice: vi.fn(),
      getComponentNames: vi.fn(() => ['Sys']),
      *[Symbol.iterator](): Generator<never> {},
    });
    const invalidCases: [string, (device: any) => void][] = [
      [
        'name',
        (device): void => {
          device.name = '';
        },
      ],
      [
        'id',
        (device): void => {
          device.id = '';
        },
      ],
      [
        'host',
        (device): void => {
          device.host = '';
        },
      ],
      [
        'generation',
        (device): void => {
          device.gen = 0;
        },
      ],
      [
        'mac',
        (device): void => {
          device.mac = '';
        },
      ],
      [
        'model',
        (device): void => {
          device.model = '';
        },
      ],
      [
        'firmware',
        (device): void => {
          device.firmware = '';
        },
      ],
      [
        'components',
        (device): void => {
          device.getComponentNames.mockReturnValue([]);
        },
      ],
    ];

    for (const [, invalidate] of invalidCases) {
      const device = createDevice();
      invalidate(device);
      loggerLogSpy.mockClear();

      await emitAdded(device);

      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, expect.stringContaining('is not valid. Please put it in the blackList and open an issue.'));
    }
  });

  test('should log optional added-device details and stop when filtered', async () => {
    const component = { name: 'Sys' };
    const device = {
      name: 'Filtered device',
      id: 'shellytest-FILTERED',
      host: '192.168.1.101',
      gen: 2,
      mac: 'AABBCC',
      model: 'TEST',
      firmware: '1.0.0',
      profile: 'switch',
      sleepMode: true,
      bthomeDevices: new Map(),
      bthomeSensors: new Map(),
      log: { info: vi.fn() },
      logDevice: vi.fn(),
      getComponentNames: vi.fn(() => ['Sys']),
      *[Symbol.iterator]() {
        yield ['sys', component];
      },
    } as any;
    const validateDeviceSpy = vi.spyOn(shellyPlatform as any, 'validateDevice').mockReturnValue(false);
    shellyPlatform.config.enableBleDiscover = false;

    await emitAdded(device);

    expect(device.log.info).toHaveBeenCalledWith(`- profile: ${CYAN}switch${nf}`);
    expect(device.log.info).toHaveBeenCalledWith(`- sleep: ${CYAN}true${nf}`);
    expect(device.log.info).toHaveBeenCalledWith(`  - ${CYAN}sys${nf} (${GREEN}Sys${nf})`);
    expect(device.logDevice).toHaveBeenCalledOnce();
    expect(validateDeviceSpy).toHaveBeenCalledWith([device.id, device.mac, device.name]);
    expect(shellyPlatform.bridgedDevices.has(device.id)).toBe(false);

    shellyPlatform.config.enableBleDiscover = true;
    validateDeviceSpy.mockRestore();
  });

  it('should add shelly1', async () => {
    expect(shellyPlatform).toBeDefined();
    shellyPlatform.config.enableMdnsDiscover = false;
    shellyPlatform.config.inputMomentaryList = ['shelly1-34945472A643'];

    await shellyPlatform.onStart('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${mockConfig.name} with reason: Test reason...`);

    const shelly1 = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shelly1-34945472A643.json'));
    expect(shelly1).not.toBeUndefined();
    if (!shelly1) return;

    await shelly.addDevice(shelly1);
    await waitBridged(shelly1);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Shelly added ${idn}${shelly1.name}${rs} device id ${hk}${shelly1.id}${rs}${nf} host ${zb}${shelly1.host}${nf}`);
    expect(shellyPlatform.discoveredDevices.size).toBe(0);
    expect(shellyPlatform.storedDevices.size).toBe(0);
    expect(shelly.devices).toHaveLength(1);
    expect(shellyPlatform.bridgedDevices.size).toBe(1);
    expect(shellyPlatform.bridgedDevices.has('shelly1-34945472A643')).toBe(true);

    const device = shellyPlatform.bridgedDevices.get('shelly1-34945472A643');
    expect(device).toBeDefined();
    if (!device) return;
    // await aggregator.add(device);

    expect(device.getAllClusterServerNames()).toEqual(expectedClusterNames(['descriptor', 'matterbridge', 'bridgedDeviceBasicInformation', 'powerSource', 'fixedLabel']));
    expect(device.getChildEndpoints()).toHaveLength(3);
    expect(device.getChildEndpointById('relay:0')).toBeDefined();
    expect(device.getChildEndpointById('relay:0')?.hasClusterServer(Descriptor)).toBeTruthy();
    expect(device.getChildEndpointById('relay:0')?.hasClusterServer(Binding)).not.toBeTruthy();
    expect(device.getChildEndpointById('relay:0')?.hasClusterServer(Identify)).toBeTruthy();
    expect(device.getChildEndpointById('relay:0')?.hasClusterServer(Groups)).toBeTruthy();
    expect(device.getChildEndpointById('relay:0')?.hasClusterServer(OnOff)).toBeTruthy();
    expect(device.getChildEndpointById('meter:0')).toBeDefined();
    expect(device.getChildEndpointById('meter:0')?.hasClusterServer(Descriptor)).toBeTruthy();
    expect(device.getChildEndpointById('meter:0')?.hasClusterServer(PowerTopology)).toBeTruthy();
    expect(device.getChildEndpointById('meter:0')?.hasClusterServer(ElectricalPowerMeasurement)).toBeTruthy();
    expect(device.getChildEndpointById('meter:0')?.hasClusterServer(ElectricalEnergyMeasurement)).toBeTruthy();
    expect(device.getChildEndpointById('input:0')).toBeDefined();
    expect(device.getChildEndpointById('input:0')?.hasClusterServer(Descriptor)).toBeTruthy();
    expect(device.getChildEndpointById('input:0')?.hasClusterServer(Binding)).not.toBeTruthy();
    expect(device.getChildEndpointById('input:0')?.hasClusterServer(Identify)).toBeTruthy();
    expect(device.getChildEndpointById('input:0')?.hasClusterServer(Switch)).toBeTruthy();

    // Test online and offline handlers installed by the add event
    const setAttributeSpy = vi.spyOn(device, 'setAttribute');
    const triggerEventSpy = vi.spyOn(device, 'triggerEvent');
    shelly1.emit('online');
    expect(setAttributeSpy).toHaveBeenCalledWith('BridgedDeviceBasicInformation', 'reachable', true, device.log);
    expect(triggerEventSpy).toHaveBeenCalledWith(BridgedDeviceBasicInformation.id, 'reachableChanged', { reachableNewValue: true }, device.log);
    shelly1.emit('offline');
    expect(setAttributeSpy).toHaveBeenCalledWith('BridgedDeviceBasicInformation', 'reachable', false, device.log);
    expect(triggerEventSpy).toHaveBeenCalledWith(BridgedDeviceBasicInformation.id, 'reachableChanged', { reachableNewValue: false }, device.log);

    // Test updates on switch and power meter from Shelly to Matter
    const switchEndpoint = device.getChildEndpointById('relay:0')!;
    expect(switchEndpoint).toBeDefined();
    if (!switchEndpoint) return;
    expect(switchEndpoint.behaviors.has(OnOffBehavior)).toBeTruthy();
    await switchEndpoint.setStateOf(OnOffBehavior, { onOff: true });
    expect(switchEndpoint.stateOf(OnOffBehavior).onOff).toBe(true);
    await switchEndpoint.setStateOf(OnOffBehavior, { onOff: false });
    expect(switchEndpoint.stateOf(OnOffBehavior).onOff).toBe(false);
    shelly.coapServer.emit('coapupdate', shelly1.host, { 'relay:0': { state: true } });
    await waiter('Switch on', () => switchEndpoint.stateOf(OnOffBehavior).onOff, true, 5000, 10);
    expect(switchEndpoint.stateOf(OnOffBehavior).onOff).toBe(true);
    shelly1.getComponent('meter:0')?.setValue('power', 50);
    await flushAsync();
    expect(device.getChildEndpointById('meter:0')?.getAttribute(ElectricalPowerMeasurement.id, 'activePower')).toBe(50000);

    // Test commands for switch from Matter to Shelly
    const fetch = vi.mocked(shellyFetch).mockImplementation(async () => {
      return Promise.resolve(null);
    });

    // The platform forwards the executed commands with subscribeCommand(), so the tests invoke the behavior commands
    await switchEndpoint.invokeBehaviorCommand(Identify, 'identify', { identifyTime: 0 });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`Identify command received for endpoint ${or}OnOffPlugInUnit${nf}`));

    fetch.mockClear();
    await switchEndpoint.invokeBehaviorCommand(OnOff, 'on');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledExactlyOnceWith(shelly1.shelly, shelly1.log, shelly1.host, shelly1.port, 'relay/0', { turn: 'on' }));

    fetch.mockClear();
    await switchEndpoint.invokeBehaviorCommand(OnOff, 'off');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledExactlyOnceWith(shelly1.shelly, shelly1.log, shelly1.host, shelly1.port, 'relay/0', { turn: 'off' }));

    // Toggle delegates to off() or on(): the relay was Off, so the Toggle is forwarded as On()
    fetch.mockClear();
    await switchEndpoint.invokeBehaviorCommand(OnOff, 'toggle');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledExactlyOnceWith(shelly1.shelly, shelly1.log, shelly1.host, shelly1.port, 'relay/0', { turn: 'on' }));

    fetch.mockRestore();

    await shellyPlatform.onConfigure();

    cleanup();
    shelly1.destroy();
  });

  it.each([
    { file: 'shelly1-34945472A643.json', build: '20230913-112003', version: 'v1.14.0-gcb84623' },
    { file: 'shellyplus1pm-441793D69718.json', build: '20261026-143025', version: '1.7.6-g01e9e18' },
    { file: 'shelly0110dimg3-34B7DA902E24.json', build: '20240807-142723', version: '1.4.2-beta1-g84969a6' },
    { file: 'shelly1g4-A085E3BCA4C8.json', build: '20261109-150521', version: '2.2.0-g7968dca' },
    { file: 'shelly1g4-A085E3BCA4C8.json', build: '', version: '2.2.0-g7968dca' },
  ])('should report firmware build and software version for $file (build: $build)', async ({ file, build, version }) => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', file));
    expect(device).toBeDefined();
    if (!device) return;
    try {
      expect(device.firmwareBuild).toBe(file.startsWith('shelly1g4') ? '20261109-150521' : build);
      expect(device.firmware).toBe(version);
      device.firmwareBuild = build;
      device.name = `${device.name} firmware build ${build || 'fallback'}`;
      await shelly.addDevice(device);
      await waitBridged(device);
      const endpoint = shellyPlatform.bridgedDevices.get(device.id);
      expect(endpoint).toBeDefined();
      expect(endpoint?.getAttribute('bridgedDeviceBasicInformation', 'hardwareVersionString')).toBe(build || '1.0.0');
      expect(endpoint?.getAttribute('bridgedDeviceBasicInformation', 'softwareVersionString')).toBe(version);
      expect(endpoint?.getAttribute('bridgedDeviceBasicInformation', 'productId')).toBe(0x8000);
    } finally {
      cleanup();
      device.destroy();
    }
  });

  it.each([
    { file: 'shelly1-34945472A643.json', battery: false, excluded: false },
    { file: 'shellyht-703523.json', battery: true, excluded: false },
    { file: 'shellyplusht-FCB467261FD4.json', battery: true, excluded: false },
    { file: 'shellywalldisplay-00082261E102.json', battery: false, excluded: false },
    { file: 'shellypro3em-A0DD6CA0C27C.json', battery: false, excluded: false },
    { file: 'shellypro3em-A0DD6CA0C27C.json', battery: false, excluded: true },
  ])('should tag the device power supply and preserve meter roles for $file (excluded: $excluded)', async ({ file, battery, excluded }) => {
    const previousBlacklist = shellyPlatform.config.entityBlackList;
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', file));
    expect(device).toBeDefined();
    if (!device) return;
    device.name = `${device.name} semantic tags ${excluded ? 'excluded' : 'enabled'}`;
    try {
      shellyPlatform.config.entityBlackList = excluded ? ['PowerSource'] : [];
      await shelly.addDevice(device);
      await waitBridged(device);
      const endpoint = shellyPlatform.bridgedDevices.get(device.id);
      expect(endpoint).toBeDefined();
      if (!endpoint) return;
      expect(endpoint.hasClusterServer(PowerSource)).toBe(!excluded);
      const tag = battery ? PowerSourceTag.Battery : PowerSourceTag.Grid;
      const expectedTag = expect.objectContaining({ namespaceId: tag.namespaceId, tag: tag.tag });
      const expectedTags = excluded ? undefined : [expectedTag];
      expect(endpoint.getAttribute('descriptor', 'tagList')).toEqual(expectedTags);
      const powerFeatures = excluded ? undefined : featuresFor(endpoint, 'powerSource');
      expect(powerFeatures?.[battery ? 'battery' : 'wired']).toBe(excluded ? undefined : true);
      const meterLabels =
        device.profile === 'triphase'
          ? ([
              ['em:0', [{ label: 'ha_entitylabel', value: 'Total' }]],
              ['em:1', [{ label: 'ha_entitylabel', value: 'Phase A' }]],
              ['em:2', [{ label: 'ha_entitylabel', value: 'Phase B' }]],
              ['em:3', [{ label: 'ha_entitylabel', value: 'Phase C' }]],
            ] as const)
          : file === 'shelly1-34945472A643.json'
            ? ([['meter:0', undefined]] as const)
            : [];
      const em0 = endpoint.getChildEndpointById('em:0');
      // A triphase device tags em:0 (total) with Ac and em:1/em:2/em:3 (phase A/B/C) with AcPhase1/2/3 of the Electrical Measurement namespace, without Label
      const phaseTags =
        device.profile === 'triphase'
          ? ([
              [em0, ElectricalMeasurementTag.Ac],
              [em0?.getChildEndpointById('em:1'), ElectricalMeasurementTag.AcPhase1],
              [em0?.getChildEndpointById('em:2'), ElectricalMeasurementTag.AcPhase2],
              [em0?.getChildEndpointById('em:3'), ElectricalMeasurementTag.AcPhase3],
            ] as const)
          : [];
      for (const [meter, phaseTag] of phaseTags) {
        // The standard Electrical Measurement tags describe themselves, so they carry no Label (Matter 1.6.1 Core § 7.19.2.46)
        expect(meter?.getAttribute('descriptor', 'tagList')).toEqual([{ mfgCode: null, namespaceId: phaseTag.namespaceId, tag: phaseTag.tag }]);
      }
      for (const [id, labels] of meterLabels) {
        const meter = device.profile === 'triphase' && id !== 'em:0' ? em0?.getChildEndpointById(id) : endpoint.getChildEndpointById(id);
        expect(meter).toBeDefined();
        expect(meter?.hasClusterServer(PowerSource)).toBe(false);
        expect(meter?.getAttribute('descriptor', 'tagList') ?? []).not.toContainEqual(expect.objectContaining({ namespaceId: PowerSourceTag.Grid.namespaceId }));
        expect(meter?.getAttribute('fixedLabel', 'labelList')).toEqual(labels);
      }
      if (!excluded && file === 'shellyplusht-FCB467261FD4.json') {
        device.getComponent('devicepower:0')?.setValue('battery', { V: 5.5, percent: 50 });
        device.getComponent('temperature:0')?.setValue('tC', 21.5);
        device.getComponent('humidity:0')?.setValue('rh', 60);
        await flushAsync();
      }
      const illuminance = endpoint.getChildEndpointById('illuminance:0');
      expect(illuminance?.getAttribute(IlluminanceMeasurement.id, 'measuredValue')).toBe(file === 'shellywalldisplay-00082261E102.json' ? 33011 : undefined); // 2000 lux
      if (!excluded && file === 'shellywalldisplay-00082261E102.json') {
        device.getComponent('illuminance:0')?.setValue('lux', 100);
        await flushAsync();
      }
      expect(endpoint.getChildEndpointById('temperature:0')?.getAttribute(TemperatureMeasurement.id, 'measuredValue')).toBe(
        file === 'shellyplusht-FCB467261FD4.json' ? 2150 : file === 'shellypro3em-A0DD6CA0C27C.json' || file === 'shellywalldisplay-00082261E102.json' ? null : undefined,
      );
      expect(endpoint.getChildEndpointById('humidity:0')?.getAttribute(RelativeHumidityMeasurement.id, 'measuredValue')).toBe(
        file === 'shellyplusht-FCB467261FD4.json' ? 6000 : file === 'shellywalldisplay-00082261E102.json' ? null : undefined,
      );
      expect(illuminance?.getAttribute(IlluminanceMeasurement.id, 'measuredValue')).toBe(file === 'shellywalldisplay-00082261E102.json' ? 20001 : undefined);
    } finally {
      shellyPlatform.config.entityBlackList = previousBlacklist;
      cleanup();
      device.destroy();
    }
  });

  it.each([
    { case: 'missing', external: undefined },
    { case: 'present false', external: { present: false } },
    { case: 'invalid', external: 'unknown' },
    { case: 'present true', external: { present: true } },
  ])('should tag Grid and add a wired PowerSource when devicepower:0 has no battery and external is $case', async ({ case: externalCase, external }) => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shellywalldisplay-00082261E102.json'));
    expect(device).toBeDefined();
    if (!device) return;
    device.name = `${device.name} grid fallback ${externalCase}`;
    const devicepower = device.getComponent('devicepower:0');
    expect(devicepower).toBeDefined();
    if (!devicepower) return;
    expect(devicepower.hasProperty('battery')).toBe(false);
    if (external === undefined) (devicepower as any)._properties.delete('external');
    else devicepower.setValue('external', external);
    expect(devicepower.hasProperty('external')).toBe(external !== undefined);
    try {
      await shelly.addDevice(device);
      await waitBridged(device);
      const endpoint = shellyPlatform.bridgedDevices.get(device.id);
      expect(endpoint).toBeDefined();
      if (!endpoint) return;
      // With no battery the grid is the only power source, whatever the transient external.present value
      expect(endpoint.getAttribute('descriptor', 'tagList')).toEqual([expect.objectContaining({ namespaceId: PowerSourceTag.Grid.namespaceId, tag: PowerSourceTag.Grid.tag })]);
      expect(endpoint.hasClusterServer(PowerSource)).toBe(true);
      expect(featuresFor(endpoint, 'powerSource')).toEqual(expect.objectContaining({ wired: true, battery: false }));
    } finally {
      cleanup();
      device.destroy();
    }
  });

  test('should handle Matterbridge registration failure for an added device', async () => {
    const device = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shelly1-34945472A643.json'));
    expect(device).toBeDefined();
    if (!device) return;
    const registerDeviceSpy = vi.spyOn(shellyPlatform, 'registerDevice').mockRejectedValue(new Error('Test registration failure'));

    await shelly.addDevice(device);
    // oxfmt-ignore
    await waiter('Registration failure logged', () => loggerLogSpy.mock.calls.some((call) => call[0] === LogLevel.ERROR && call[1].includes('failed to register with Matterbridge: Test registration failure')), true, 5000, 10);

    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, expect.stringContaining('failed to register with Matterbridge: Test registration failure'));
    expect(shellyPlatform.bridgedDevices.has(device.id)).toBe(false);

    registerDeviceSpy.mockRestore();
    cleanup();
    device.destroy();
  });

  it('should add shellyht', async () => {
    expect(shellyPlatform).toBeDefined();
    shellyPlatform.config.enableMdnsDiscover = false;
    shellyPlatform.config.inputMomentaryList = ['shellyht-703523'];

    await shellyPlatform.onStart('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${mockConfig.name} with reason: Test reason...`);

    const shellyHt = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shellyht-703523.json'));
    expect(shellyHt).not.toBeUndefined();
    if (!shellyHt) return;

    await shelly.addDevice(shellyHt);
    await waitBridged(shellyHt);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Shelly added ${idn}${shellyHt.name}${rs} device id ${hk}${shellyHt.id}${rs}${nf} host ${zb}${shellyHt.host}${nf}`);
    expect(shellyPlatform.discoveredDevices.size).toBe(0);
    expect(shellyPlatform.storedDevices.size).toBe(0);
    expect(shelly.devices).toHaveLength(1);
    expect(shellyPlatform.bridgedDevices.size).toBe(1);
    expect(shellyPlatform.bridgedDevices.has('shellyht-703523')).toBe(true);

    const device = shellyPlatform.bridgedDevices.get('shellyht-703523');
    expect(device).toBeDefined();
    if (!device) return;
    // await aggregator.add(device);

    expect(device.getAllClusterServerNames()).toEqual(expectedClusterNames(['descriptor', 'matterbridge', 'bridgedDeviceBasicInformation', 'powerSource', 'fixedLabel']));
    expect(device.getChildEndpoints()).toHaveLength(2);
    expect(device.getChildEndpointById('temperature')).toBeDefined();
    expect(device.getChildEndpointById('temperature')?.hasClusterServer(Descriptor)).toBeTruthy();
    expect(device.getChildEndpointById('temperature')?.hasClusterServer(Identify)).toBeTruthy();
    expect(device.getChildEndpointById('temperature')?.hasClusterServer(TemperatureMeasurement)).toBeTruthy();
    expect(device.getChildEndpointById('humidity')).toBeDefined();
    expect(device.getChildEndpointById('humidity')?.hasClusterServer(Descriptor)).toBeTruthy();
    expect(device.getChildEndpointById('humidity')?.hasClusterServer(Identify)).toBeTruthy();
    expect(device.getChildEndpointById('humidity')?.hasClusterServer(RelativeHumidityMeasurement)).toBeTruthy();

    // Test updates on switch from Shelly to Matter
    shelly.coapServer.emit('coapupdate', shellyHt.host, { temperature: { tC: 20.75, tF: 71.15 }, humidity: { value: 60.5 } });
    // oxfmt-ignore
    await waiter('Temperature and humidity', () => device.getChildEndpointById('temperature')?.stateOf(TemperatureMeasurementBehavior).measuredValue === 2075 && device.getChildEndpointById('humidity')?.stateOf(RelativeHumidityMeasurementBehavior).measuredValue === 6050, true, 5000, 10);
    const temperatureEndpoint = device.getChildEndpointById('temperature')!;
    expect(temperatureEndpoint.stateOf(TemperatureMeasurementBehavior).measuredValue).toBe(2075);
    const humidityEndpoint = device.getChildEndpointById('humidity')!;
    expect(humidityEndpoint.stateOf(RelativeHumidityMeasurementBehavior).measuredValue).toBe(6050);

    // Test battery update on PowerSource
    shellyHt.getComponent('battery')?.setValue('level', 50);
    await flushAsync();
    expect(device.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(100);

    // Test onConfigure restores measuredValue from the Shelly components
    await temperatureEndpoint.setAttribute(TemperatureMeasurement.id, 'measuredValue', null);
    await humidityEndpoint.setAttribute(RelativeHumidityMeasurement.id, 'measuredValue', null);
    expect(temperatureEndpoint.stateOf(TemperatureMeasurementBehavior).measuredValue).toBeNull();
    expect(humidityEndpoint.stateOf(RelativeHumidityMeasurementBehavior).measuredValue).toBeNull();
    await shellyPlatform.onConfigure();
    expect(temperatureEndpoint.stateOf(TemperatureMeasurementBehavior).measuredValue).toBe(2075);
    expect(humidityEndpoint.stateOf(RelativeHumidityMeasurementBehavior).measuredValue).toBe(6050);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Configuring device ${dn}${device.deviceName}${nf} component ${hk}temperature${nf}:${zb}measuredValue ${YELLOW}2075${nf}`,
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Configuring device ${dn}${device.deviceName}${nf} component ${hk}humidity${nf}:${zb}measuredValue ${YELLOW}6050${nf}`,
    );

    cleanup();
    shellyHt.destroy();
  });

  test('should report a Critical battery when a device is added with the battery at 0%', async () => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shellyht-703523.json'));
    expect(device).toBeDefined();
    if (!device) return;
    device.name = `${device.name} battery empty`;
    device.getComponent('battery')?.setValue('level', 0);
    try {
      await shelly.addDevice(device);
      await waitBridged(device);
      const endpoint = shellyPlatform.bridgedDevices.get(device.id);
      expect(endpoint?.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(0);
      expect(endpoint?.getAttribute(PowerSource.id, 'batChargeLevel')).toBe(PowerSource.BatChargeLevel.Critical);
    } finally {
      cleanup();
      device.destroy();
    }
  });

  test.each([
    { percent: 0, status: PowerSource.BatChargeLevel.Critical },
    { percent: 9, status: PowerSource.BatChargeLevel.Critical },
    { percent: 10, status: PowerSource.BatChargeLevel.Warning },
    { percent: 19, status: PowerSource.BatChargeLevel.Warning },
    { percent: 20, status: PowerSource.BatChargeLevel.Ok },
  ])('should report charge level $status when a device is added with devicepower:0 at $percent%', async ({ percent, status }) => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shellyplusht-FCB467261FD4.json'));
    expect(device).toBeDefined();
    if (!device) return;
    device.name = `${device.name} battery ${percent}`;
    device.getComponent('devicepower:0')?.setValue('battery', { V: 5.5, percent });
    try {
      await shelly.addDevice(device);
      await waitBridged(device);
      const endpoint = shellyPlatform.bridgedDevices.get(device.id);
      expect(endpoint?.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(percent * 2);
      expect(endpoint?.getAttribute(PowerSource.id, 'batChargeLevel')).toBe(status);
    } finally {
      cleanup();
      device.destroy();
    }
  });

  it('should keep the smoke alarm PowerSource updated with the PowerSource entity blacklisted', async () => {
    expect(shellyPlatform).toBeDefined();
    shellyPlatform.config.enableMdnsDiscover = false;
    shellyPlatform.config.deviceEntityBlackList = { 'shellyplussmoke-E08CFE8BD798': ['PowerSource'] };

    await shellyPlatform.onStart('Test reason');

    const shellySmoke = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shellyplussmoke-E08CFE8BD798.json'));
    expect(shellySmoke).not.toBeUndefined();
    if (!shellySmoke) return;

    await shelly.addDevice(shellySmoke);
    await waitBridged(shellySmoke);
    const device = shellyPlatform.bridgedDevices.get('shellyplussmoke-E08CFE8BD798');
    expect(device).toBeDefined();
    if (!device) return;

    // The bridged node has no PowerSource, the smoke alarm endpoint has its mandatory one
    expect(device.hasClusterServer(PowerSource)).toBe(false);
    const smoke = device.getChildEndpointById('smoke:0');
    expect(smoke?.hasClusterServer(PowerSource)).toBe(true);

    shellySmoke.getComponent('devicepower:0')?.setValue('battery', { V: 2.9, percent: 15 });
    shellySmoke.getComponent('smoke:0')?.setValue('alarm', true);
    await flushAsync();
    expect(smoke?.getAttribute(PowerSource.id, 'batPercentRemaining')).toBe(30);
    expect(smoke?.getAttribute(PowerSource.id, 'batChargeLevel')).toBe(PowerSource.BatChargeLevel.Warning);
    expect(smoke?.getAttribute(PowerSource.id, 'batVoltage')).toBe(2900);
    expect(smoke?.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Critical);

    shellyPlatform.config.deviceEntityBlackList = {};
    cleanup();
    shellySmoke.destroy();
  });

  it('should report the smoke alarm when the status of a Gen 1 device changes', async () => {
    const { shellyDevice, device } = await addMockDevice('shellysmoke-XXXXXXXXXXXX', 'status');
    const smoke = device.getChildEndpointById('smoke');
    expect(smoke?.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Normal);

    shellyDevice.onUpdate({ smoke: true });
    await flushAsync();
    expect(smoke?.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Critical);

    shellyDevice.onUpdate({ smoke: false });
    await flushAsync();
    expect(smoke?.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Normal);
  });

  it('should report the smoke alarm when it is the first CoIoT message of a Gen 1 device', async () => {
    const { shellyDevice, device } = await addMockDevice('shellysmoke-XXXXXXXXXXXX', 'coiot');
    const smoke = device.getChildEndpointById('smoke');
    expect(smoke?.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Normal);

    const citd = JSON.parse(readFileSync(path.join('src', 'mock', 'shellysmoke-XXXXXXXXXXXX.coap.citd.json'), 'utf8'));
    const descriptions = shelly.coapServer.parseDescription(citd);
    const emitSmoke = (value: number): void => {
      shelly.coapServer.emit('coapupdate', shellyDevice.host, shelly.coapServer.parseStatus(descriptions, { G: [[0, 6105, value]] }));
    };

    emitSmoke(1);
    await flushAsync();
    expect(smoke?.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Critical);

    emitSmoke(0);
    await flushAsync();
    expect(smoke?.getAttribute(SmokeCoAlarm.id, 'smokeState')).toBe(SmokeCoAlarm.AlarmState.Normal);
  });

  test.each([
    {
      sensor: 'contact',
      id: 'shellydw2-483FDA825476',
      component: 'sensor',
      property: 'contact_open',
      from: true,
      to: false,
      cluster: BooleanState,
      attribute: 'stateValue',
      before: false,
      after: true,
    },
    {
      sensor: 'motion',
      id: 'shellymotion2-8CF68108A6F5',
      component: 'sensor',
      property: 'motion',
      from: false,
      to: true,
      cluster: OccupancySensing,
      attribute: 'occupancy',
      before: { occupied: false },
      after: { occupied: true },
    },
    {
      sensor: 'flood Gen 1',
      id: 'shellyflood-EC64C9C1DA9A',
      component: 'flood',
      property: 'flood',
      from: false,
      to: true,
      cluster: BooleanState,
      attribute: 'stateValue',
      before: false,
      after: true,
    },
    {
      sensor: 'flood Gen 4',
      id: 'shellyfloodg4-D885ACE9173C',
      component: 'flood:0',
      property: 'alarm',
      from: false,
      to: true,
      cluster: BooleanState,
      attribute: 'stateValue',
      before: false,
      after: true,
    },
    {
      sensor: 'gas',
      id: 'shellygas-7C87CEBCECE4',
      component: 'gas',
      property: 'alarm_state',
      from: 'none',
      to: 'mild',
      cluster: BooleanState,
      attribute: 'stateValue',
      before: true,
      after: false,
    },
    {
      sensor: 'lux Gen 1',
      id: 'shellydw2-483FDA825476',
      component: 'lux',
      property: 'value',
      from: 33,
      to: 100,
      cluster: IlluminanceMeasurement,
      attribute: 'measuredValue',
      before: 15186,
      after: 20001,
    },
  ])('should update Matter when the $sensor sensor changes', async ({ sensor, id, component, property, from, to, cluster, attribute, before, after }) => {
    const { shellyDevice, device } = await addMockDevice(id, sensor);
    const endpoint = device.getChildEndpointById(component);
    expect(endpoint?.getAttribute(cluster.id, attribute)).toEqual(before);

    shellyDevice.getComponent(component)?.setValue(property, to);
    await flushAsync();
    expect(endpoint?.getAttribute(cluster.id, attribute)).toEqual(after);

    shellyDevice.getComponent(component)?.setValue(property, from);
    await flushAsync();
    expect(endpoint?.getAttribute(cluster.id, attribute)).toEqual(before);
  });

  it('should trigger a single press only when the vibration starts', async () => {
    const { shellyDevice, device } = await addMockDevice('shellymotion2-8CF68108A6F5', 'vibration');
    const endpoint = device.getChildEndpointById('vibration')!;
    expect(endpoint.hasClusterServer(Switch)).toBe(true);
    const triggerSwitchEventSpy = vi.spyOn(endpoint, 'triggerSwitchEvent');
    onTestFinished(() => triggerSwitchEventSpy.mockRestore());

    shellyDevice.getComponent('vibration')?.setValue('vibration', true);
    await flushAsync();
    expect(triggerSwitchEventSpy).toHaveBeenCalledTimes(1);
    expect(triggerSwitchEventSpy).toHaveBeenCalledWith('Single', shellyDevice.log);

    shellyDevice.getComponent('vibration')?.setValue('vibration', false);
    await flushAsync();
    expect(triggerSwitchEventSpy).toHaveBeenCalledTimes(1);
  });

  it('should add shellyprorgbwwpm mode rgbctt', async () => {
    expect(shellyPlatform).toBeDefined();
    shellyPlatform.config.enableMdnsDiscover = false;
    shellyPlatform.config.inputMomentaryList = ['shellyprorgbwwpm-AC1518784844'];

    await shellyPlatform.onStart('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${mockConfig.name} with reason: Test reason...`);

    const shellyPro = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shellyprorgbwwpm-AC1518784844.json'));
    expect(shellyPro).not.toBeUndefined();
    if (!shellyPro) return;

    await shelly.addDevice(shellyPro);
    await waitBridged(shellyPro);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Shelly added ${idn}${shellyPro.name}${rs} device id ${hk}${shellyPro.id}${rs}${nf} host ${zb}${shellyPro.host}${nf}`);
    expect(shellyPlatform.discoveredDevices.size).toBe(0);
    expect(shellyPlatform.storedDevices.size).toBe(0);
    expect(shelly.devices).toHaveLength(1);
    expect(shellyPlatform.bridgedDevices.size).toBe(1);
    expect(shellyPlatform.bridgedDevices.has('shellyprorgbwwpm-AC1518784844')).toBe(true);

    const device = shellyPlatform.bridgedDevices.get('shellyprorgbwwpm-AC1518784844');
    expect(device).toBeDefined();
    if (!device) return;
    // await aggregator.add(device);

    expect(device.getAllClusterServerNames()).toEqual(expectedClusterNames(['descriptor', 'matterbridge', 'bridgedDeviceBasicInformation', 'powerSource', 'fixedLabel']));
    expect(featuresFor(device, 'powerSource').wired).toBe(true);

    expect(device.getChildEndpoints()).toHaveLength(7);
    expect(device.getChildEndpointById('input:0')).toBeDefined();
    expect(device.getChildEndpointById('input:1')).toBeDefined();
    expect(device.getChildEndpointById('input:2')).toBeDefined();
    expect(device.getChildEndpointById('input:3')).toBeDefined();
    expect(device.getChildEndpointById('input:4')).toBeDefined();

    let child = device.getChildEndpointById('rgb:0');
    expect(child?.getAllClusterServerNames()).toEqual([
      'descriptor',
      'matterbridge',
      'identify',
      'groups',
      'scenesManagement',
      'onOff',
      'levelControl',
      'colorControl',
      'powerTopology',
      'electricalPowerMeasurement',
      'electricalEnergyMeasurement',
    ]);
    expect(featuresFor(child!, 'colorControl').hueSaturation).toBe(true);
    expect(featuresFor(child!, 'colorControl').colorTemperature).toBe(true);

    child = device.getChildEndpointById('cct:0');
    expect(child?.getAllClusterServerNames()).toEqual([
      'descriptor',
      'matterbridge',
      'identify',
      'groups',
      'scenesManagement',
      'onOff',
      'levelControl',
      'colorControl',
      'powerTopology',
      'electricalPowerMeasurement',
      'electricalEnergyMeasurement',
    ]);
    expect(featuresFor(child!, 'colorControl').hueSaturation).toBe(false);
    expect(featuresFor(child!, 'colorControl').colorTemperature).toBe(true);

    // Test updates on cct
    const cctEndpoint = device.getChildEndpointById('cct:0')!;
    expect(cctEndpoint).toBeDefined();
    if (!cctEndpoint) return;
    expect(cctEndpoint.getAttribute(ColorControl, 'colorTempPhysicalMinMireds')).toBe(200);
    expect(cctEndpoint.getAttribute(ColorControl, 'colorTempPhysicalMaxMireds')).toBe(370);
    expect(cctEndpoint.getAttribute(ColorControl, 'colorTemperatureMireds')).toBe(370);
    expect(cctEndpoint.getAttribute(ColorControl, 'coupleColorTempToLevelMinMireds')).toBe(200);
    await cctEndpoint.setAttribute('onOff', 'onOff', false);
    await cctEndpoint.setAttribute('levelControl', 'currentLevel', 100);
    await cctEndpoint.setAttribute('colorControl', 'colorTemperatureMireds', 300);
    expect(cctEndpoint.getAttribute('onOff', 'onOff')).toBe(false);
    expect(cctEndpoint.getAttribute('levelControl', 'currentLevel')).toBe(100);
    expect(cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(300);
    shelly.wsServer.emit('wssupdate', shellyPro.id, { 'cct:0': { state: true, brightness: 50, ct: 3000 } });
    // oxfmt-ignore
    await waiter('Cct on', () => cctEndpoint.getAttribute('onOff', 'onOff') === true && cctEndpoint.getAttribute('levelControl', 'currentLevel') === 127 && cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds') === 333, true, 5000, 10);
    expect(cctEndpoint.getAttribute('onOff', 'onOff')).toBe(true);
    expect(cctEndpoint.getAttribute('levelControl', 'currentLevel')).toBe(127);
    expect(cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(333);
    expect(cctEndpoint.getAttribute('colorControl', 'colorMode')).toBe(ColorControl.ColorMode.ColorTemperatureMireds);
    expect(cctEndpoint.getAttribute('colorControl', 'enhancedColorMode')).toBe(ColorControl.ColorMode.ColorTemperatureMireds);
    shelly.wsServer.emit('wssupdate', shellyPro.id, { 'cct:0': { ct: 2700 } });
    await waiter('Cct ct 2700', () => cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds') === 370, true, 5000, 10);
    expect(cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(370);
    shelly.wsServer.emit('wssupdate', shellyPro.id, { 'cct:0': { ct: 6500 } });
    await waiter('Cct ct 6500', () => cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds') === 200, true, 5000, 10);
    expect(cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(200);
    shelly.wsServer.emit('wssupdate', shellyPro.id, { 'cct:0': { ct: 6600 } });
    await waiter('Cct ct 6600', () => cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds') === 200, true, 5000, 10);
    expect(cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(200);
    shelly.wsServer.emit('wssupdate', shellyPro.id, { 'cct:0': { ct: 1600 } });
    await waiter('Cct ct 1600', () => cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds') === 200, true, 5000, 10);
    expect(cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(200);
    shelly.wsServer.emit('wssupdate', shellyPro.id, { 'cct:0': { ct: 1600 } });
    await waiter('Cct ct 1600', () => cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds') === 200, true, 5000, 10);
    expect(cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(200);
    shelly.wsServer.emit('wssupdate', shellyPro.id, { 'cct:0': { ct: 1600 } });
    await waiter('Cct ct 1600', () => cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds') === 200, true, 5000, 10);
    expect(cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(200);
    shelly.wsServer.emit('wssupdate', shellyPro.id, { 'cct:0': { ct: 4329 } });
    await waiter('Cct ct 4329', () => cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds') === 231, true, 5000, 10);
    expect(cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(231);
    shelly.wsServer.emit('wssupdate', shellyPro.id, { 'cct:0': { ct: 4000 } });
    await waiter('Cct ct 4000', () => cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds') === 250, true, 5000, 10);
    expect(cctEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(250);

    // Test updates on rgb
    const rgbEndpoint = device.getChildEndpointById('rgb:0')!;
    expect(rgbEndpoint).toBeDefined();
    if (!rgbEndpoint) return;
    await rgbEndpoint.setAttribute('onOff', 'onOff', false);
    await rgbEndpoint.setAttribute('levelControl', 'currentLevel', 100);
    await rgbEndpoint.setAttribute('colorControl', 'currentHue', 100);
    await rgbEndpoint.setAttribute('colorControl', 'currentSaturation', 100);
    expect(rgbEndpoint.getAttribute('onOff', 'onOff')).toBe(false);
    expect(rgbEndpoint.getAttribute('levelControl', 'currentLevel')).toBe(100);
    expect(rgbEndpoint.getAttribute('colorControl', 'currentHue')).toBe(100);
    expect(rgbEndpoint.getAttribute('colorControl', 'currentSaturation')).toBe(100);
    shelly.wsServer.emit('wssupdate', shellyPro.id, { 'rgb:0': { state: true, brightness: 50, rgb: [100, 200, 255] } });
    // oxfmt-ignore
    await waiter('Rgb on', () => rgbEndpoint.getAttribute('onOff', 'onOff') === true && rgbEndpoint.getAttribute('levelControl', 'currentLevel') === 127 && rgbEndpoint.getAttribute('colorControl', 'currentHue') === 142 && rgbEndpoint.getAttribute('colorControl', 'currentSaturation') === 154, true, 5000, 10);
    expect(rgbEndpoint.getAttribute('onOff', 'onOff')).toBe(true);
    expect(rgbEndpoint.getAttribute('levelControl', 'currentLevel')).toBe(127);
    expect(rgbEndpoint.getAttribute('colorControl', 'currentHue')).toBe(142);
    expect(rgbEndpoint.getAttribute('colorControl', 'currentSaturation')).toBe(154);
    expect(rgbEndpoint.getAttribute('colorControl', 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
    expect(rgbEndpoint.getAttribute('colorControl', 'enhancedColorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);

    const fetch = vi.mocked(shellyFetch).mockImplementation(async () => {
      return Promise.resolve(null);
    });

    // Test commands for light from Matter to Shelly: the platform forwards the executed On and Off commands with subscribeCommand(),
    // so the tests invoke the behavior commands and a Toggle is forwarded as the On() or Off() it delegates to
    loggerLogSpy.mockClear();

    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(OnOff, 'on');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledExactlyOnceWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Rgb.Set', { id: 0, on: true }));

    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(OnOff, 'off');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledExactlyOnceWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Rgb.Set', { id: 0, on: false }));

    // Toggle delegates to off() or on(): the light was Off, so the Toggle is forwarded as On()
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(OnOff, 'toggle');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledExactlyOnceWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Rgb.Set', { id: 0, on: true }));

    await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'moveToLevel', { level: 50, transitionTime: 0, optionsMask: {} as any, optionsOverride: {} as any });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Rgb${db}:${hk}rgb:0${db}:${hk}Level(${YELLOW}20${hk})${db} to shelly device ${idn}${shellyPro.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Rgb.Set', { id: 0, brightness: 20 });

    // moveToHue runs first with no pending color timeout, then moveToSaturation clears the previous one (the shellyplusrgbwpm test runs them in the opposite order)
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToHue', getMoveToHueRequest(50, 0, false));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Rgb.Set', { id: 0, rgb: [227, 255, 100] }));
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToSaturation', getMoveToSaturationRequest(50, 0, false));
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Rgb.Set', { id: 0, rgb: [246, 255, 205] }));

    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToHueAndSaturation', {
      hue: 50,
      saturation: 50,
      transitionTime: 0,
      optionsMask: {} as any,
      optionsOverride: {} as any,
    });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Rgb${db}:${hk}rgb:0${db}:${hk}ColorRGB(${YELLOW}246${hk}, ${YELLOW}255${hk}, ${YELLOW}205${hk})${db} to shelly device ${idn}${shellyPro.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Rgb.Set', { id: 0, rgb: [246, 255, 205] });

    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToColorTemperature', {
      colorTemperatureMireds: 250,
      transitionTime: 0,
      optionsMask: {} as any,
      optionsOverride: {} as any,
    });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Rgb${db}:${hk}rgb:0${db}:${hk}ColorRGB(${YELLOW}255${hk}, ${YELLOW}206${hk}, ${YELLOW}166${hk})${db} to shelly device ${idn}${shellyPro.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Rgb.Set', { id: 0, rgb: [255, 206, 166] });

    fetch.mockClear();
    await cctEndpoint.invokeBehaviorCommand(OnOff, 'on');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledExactlyOnceWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Cct.Set', { id: 0, on: true }));

    fetch.mockClear();
    await cctEndpoint.invokeBehaviorCommand(OnOff, 'off');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledExactlyOnceWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Cct.Set', { id: 0, on: false }));

    // Toggle delegates to off() or on(): the light was Off, so the Toggle is forwarded as On()
    fetch.mockClear();
    await cctEndpoint.invokeBehaviorCommand(OnOff, 'toggle');
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledExactlyOnceWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Cct.Set', { id: 0, on: true }));

    await cctEndpoint.invokeBehaviorCommand(LevelControl, 'moveToLevel', { level: 50, transitionTime: 0, optionsMask: {} as any, optionsOverride: {} as any });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Cct${db}:${hk}cct:0${db}:${hk}Level(${YELLOW}20${hk})${db} to shelly device ${idn}${shellyPro.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Cct.Set', { id: 0, brightness: 20 });

    loggerLogSpy.mockClear();
    await cctEndpoint.invokeBehaviorCommand(ColorControl, 'moveToColorTemperature', {
      colorTemperatureMireds: 250,
      transitionTime: 0,
      optionsMask: {} as any,
      optionsOverride: {} as any,
    });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Cct${db}:${hk}cct:0${db}:${hk}ColorTemp(for model ${shellyPro.model} range 2700-5000 ${YELLOW}250${hk}->${YELLOW}4000${hk})${db} to shelly device ${idn}${shellyPro.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Cct.Set', { id: 0, ct: 4000 });

    loggerLogSpy.mockClear();
    await cctEndpoint.invokeBehaviorCommand(ColorControl, 'moveToColorTemperature', {
      colorTemperatureMireds: 500,
      transitionTime: 0,
      optionsMask: {} as any,
      optionsOverride: {} as any,
    });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Cct${db}:${hk}cct:0${db}:${hk}ColorTemp(for model ${shellyPro.model} range 2700-5000 ${YELLOW}370${hk}->${YELLOW}2700${hk})${db} to shelly device ${idn}${shellyPro.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Cct.Set', { id: 0, ct: 2700 });

    loggerLogSpy.mockClear();
    await cctEndpoint.invokeBehaviorCommand(ColorControl, 'moveToColorTemperature', {
      colorTemperatureMireds: 147,
      transitionTime: 0,
      optionsMask: {} as any,
      optionsOverride: {} as any,
    });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Cct${db}:${hk}cct:0${db}:${hk}ColorTemp(for model ${shellyPro.model} range 2700-5000 ${YELLOW}200${hk}->${YELLOW}5000${hk})${db} to shelly device ${idn}${shellyPro.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Cct.Set', { id: 0, ct: 5000 });

    // moveColorTemperature, stepColorTemperature and stopMoveStep send the final ColorTemperatureMireds: Matterbridge does not manage the transitions
    const ctArgs = [shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Cct.Set'] as const;
    const ctOptions = { optionsMask: {} as any, optionsOverride: {} as any };
    const ctCases = [
      [
        async (): Promise<void> =>
          cctEndpoint.invokeBehaviorCommand(ColorControl, 'moveColorTemperature', {
            moveMode: ColorControl.MoveMode.Up,
            rate: 10,
            colorTemperatureMinimumMireds: 0,
            colorTemperatureMaximumMireds: 0,
            ...ctOptions,
          }),
        370,
        2700,
      ],
      [
        async (): Promise<void> =>
          cctEndpoint.invokeBehaviorCommand(ColorControl, 'stepColorTemperature', {
            stepMode: ColorControl.StepMode.Down,
            stepSize: 120,
            transitionTime: 0,
            colorTemperatureMinimumMireds: 0,
            colorTemperatureMaximumMireds: 0,
            ...ctOptions,
          }),
        250,
        4000,
      ],
      [async (): Promise<void> => cctEndpoint.invokeBehaviorCommand(ColorControl, 'stopMoveStep', ctOptions), 250, 4000],
      [
        async (): Promise<void> =>
          cctEndpoint.invokeBehaviorCommand(ColorControl, 'moveColorTemperature', {
            moveMode: ColorControl.MoveMode.Down,
            rate: 10,
            colorTemperatureMinimumMireds: 0,
            colorTemperatureMaximumMireds: 0,
            ...ctOptions,
          }),
        200,
        5000,
      ],
      [
        async (): Promise<void> =>
          cctEndpoint.invokeBehaviorCommand(ColorControl, 'stepColorTemperature', {
            stepMode: ColorControl.StepMode.Up,
            stepSize: 170,
            transitionTime: 0,
            colorTemperatureMinimumMireds: 0,
            colorTemperatureMaximumMireds: 0,
            ...ctOptions,
          }),
        370,
        2700,
      ],
    ] as const;
    for (const [invoke, mireds, ct] of ctCases) {
      fetch.mockClear();
      await invoke();
      expect(cctEndpoint.getAttribute(ColorControl, 'colorTemperatureMireds')).toBe(mireds);
      expect(fetch).toHaveBeenCalledExactlyOnceWith(...ctArgs, { id: 0, ct });
    }

    // stopMoveStep in hue and saturation mode sends the current CurrentHue and CurrentSaturation again
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToHueAndSaturation', { hue: 50, saturation: 50, transitionTime: 0, ...ctOptions });
    expect(rgbEndpoint.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'stopMoveStep', ctOptions);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(shellyPro.shelly, shellyPro.log, shellyPro.host, shellyPro.port, 'Rgb.Set', { id: 0, rgb: [246, 255, 205] });

    fetch.mockRestore();

    // White has no hue: onConfigure() sets the saturation to 0 and keeps the stored hue
    shellyPro.getComponent('rgb:0')?.setValue('rgb', [255, 255, 255]);
    await rgbEndpoint.setAttribute(ColorControl, 'currentHue', 100);
    await shellyPlatform.onConfigure();
    expect(cctEndpoint.getAttribute(ColorControl, 'colorTemperatureMireds')).toBe(250);
    expect(rgbEndpoint.getAttribute(ColorControl, 'currentHue')).toBe(100);
    expect(rgbEndpoint.getAttribute(ColorControl, 'currentSaturation')).toBe(0);

    cleanup();
    shellyPro.destroy();
  });

  it('should add shellyplusrgbwpm mode rgb', async () => {
    expect(shellyPlatform).toBeDefined();
    shellyPlatform.config.enableMdnsDiscover = false;
    shellyPlatform.config.inputMomentaryList = ['shellyplusrgbwpm-A0A3B35C7024'];

    await shellyPlatform.onStart('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${mockConfig.name} with reason: Test reason...`);

    const shellyPlusRgbwPm = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shellyplusrgbwpm-A0A3B35C7024.json'));
    expect(shellyPlusRgbwPm).not.toBeUndefined();
    if (!shellyPlusRgbwPm) return;

    await shelly.addDevice(shellyPlusRgbwPm);
    await waitBridged(shellyPlusRgbwPm);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Shelly added ${idn}${shellyPlusRgbwPm.name}${rs} device id ${hk}${shellyPlusRgbwPm.id}${rs}${nf} host ${zb}${shellyPlusRgbwPm.host}${nf}`,
    );
    expect(shellyPlatform.discoveredDevices.size).toBe(0);
    expect(shellyPlatform.storedDevices.size).toBe(0);
    expect(shelly.devices).toHaveLength(1);
    expect(shellyPlatform.bridgedDevices.size).toBe(1);
    expect(shellyPlatform.bridgedDevices.has('shellyplusrgbwpm-A0A3B35C7024')).toBe(true);

    const device = shellyPlatform.bridgedDevices.get('shellyplusrgbwpm-A0A3B35C7024');
    expect(device).toBeDefined();
    if (!device) return;
    // await aggregator.add(device);

    expect(device.getAllClusterServerNames()).toEqual(expectedClusterNames(['descriptor', 'matterbridge', 'bridgedDeviceBasicInformation', 'powerSource', 'fixedLabel']));
    expect(featuresFor(device, 'powerSource')).toEqual({
      battery: false,
      rechargeable: false,
      replaceable: false,
      wired: true,
    });

    expect(device.getChildEndpoints()).toHaveLength(5);
    expect(device.getChildEndpointById('input:0')).toBeDefined();
    expect(device.getChildEndpointById('input:1')).toBeDefined();
    expect(device.getChildEndpointById('input:2')).toBeDefined();
    expect(device.getChildEndpointById('input:3')).toBeDefined();

    const child = device.getChildEndpointById('rgb:0');
    expect(child?.getAllClusterServerNames()).toEqual([
      'descriptor',
      'matterbridge',
      'identify',
      'groups',
      'scenesManagement',
      'onOff',
      'levelControl',
      'colorControl',
      'powerTopology',
      'electricalPowerMeasurement',
      'electricalEnergyMeasurement',
    ]);
    expect(featuresFor(child!, 'descriptor')).toEqual({ tagList: true });
    expect(featuresFor(child!, 'onOff')).toEqual({ lighting: true, deadFrontBehavior: false, offOnly: false });
    expect(featuresFor(child!, 'levelControl')).toEqual({ onOff: true, lighting: true, frequency: false });
    expect(featuresFor(child!, 'colorControl')).toEqual({
      colorLoop: false,
      colorTemperature: true,
      enhancedHue: false,
      hueSaturation: true,
      xy: true,
    });
    expect(featuresFor(child!, 'powerTopology')).toEqual({ nodeTopology: false, treeTopology: true, setTopology: false, dynamicPowerFlow: false });
    expect(featuresFor(child!, 'electricalPowerMeasurement')).toEqual({
      alternatingCurrent: true,
      directCurrent: false,
      harmonics: false,
      polyphasePower: false,
      powerQuality: false,
    });
    expect(featuresFor(child!, 'electricalEnergyMeasurement')).toEqual({
      apparentEnergy: false,
      cumulativeEnergy: true,
      exportedEnergy: true,
      importedEnergy: true,
      periodicEnergy: false,
      reactiveEnergy: false,
    });
    expect(child?.getAttribute('Descriptor', 'tagList')).toEqual([{ mfgCode: null, namespaceId: 7, tag: 0, label: 'rgb:0' }]);
    expect(child?.getAttribute('Descriptor', 'deviceTypeList')).toEqual([
      { deviceType: 269, revision: 5 },
      { deviceType: 1296, revision: 1 },
    ]);
    expectUnorderedNumberArray(child?.getAttribute('Identify', 'acceptedCommandList'), [0, 64]);
    expectUnorderedNumberArray(child?.getAttribute('OnOff', 'acceptedCommandList'), [0, 64, 65, 66, 1, 2]);
    expectUnorderedNumberArray(child?.getAttribute('LevelControl', 'acceptedCommandList'), [0, 1, 2, 3, 4, 5, 6, 7]);
    expectUnorderedNumberArray(child?.getAttribute('ColorControl', 'acceptedCommandList'), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 75, 76, 71]);

    // Test updates on rgb
    const rgbEndpoint = device.getChildEndpointById('rgb:0')!;
    expect(rgbEndpoint).toBeDefined();
    if (!rgbEndpoint) return;
    await rgbEndpoint.setAttribute('onOff', 'onOff', false);
    await rgbEndpoint.setAttribute('levelControl', 'currentLevel', 100);
    await rgbEndpoint.setAttribute('colorControl', 'currentHue', 100);
    await rgbEndpoint.setAttribute('colorControl', 'currentSaturation', 100);
    await rgbEndpoint.setAttribute('colorControl', 'colorTemperatureMireds', 250);
    expect(rgbEndpoint.getAttribute('onOff', 'onOff')).toBe(false);
    expect(rgbEndpoint.getAttribute('levelControl', 'currentLevel')).toBe(100);
    expect(rgbEndpoint.getAttribute('colorControl', 'currentHue')).toBe(100);
    expect(rgbEndpoint.getAttribute('colorControl', 'currentSaturation')).toBe(100);
    expect(rgbEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(250);
    shelly.wsServer.emit('wssupdate', shellyPlusRgbwPm.id, { 'rgb:0': { id: 0, state: true, brightness: 60, rgb: [255, 111, 128] } });
    // oxfmt-ignore
    await waiter('Rgb on', () => rgbEndpoint.getAttribute('onOff', 'onOff') === true && rgbEndpoint.getAttribute('levelControl', 'currentLevel') === 152 && rgbEndpoint.getAttribute('colorControl', 'currentHue') === 249 && rgbEndpoint.getAttribute('colorControl', 'currentSaturation') === 143, true, 5000, 10);
    expect(rgbEndpoint.getAttribute('onOff', 'onOff')).toBe(true);
    expect(rgbEndpoint.getAttribute('levelControl', 'currentLevel')).toBe(152);
    expect(rgbEndpoint.getAttribute('colorControl', 'currentHue')).toBe(249);
    expect(rgbEndpoint.getAttribute('colorControl', 'currentSaturation')).toBe(143);
    expect(rgbEndpoint.getAttribute('colorControl', 'colorTemperatureMireds')).toBe(250);
    expect(rgbEndpoint.getAttribute('colorControl', 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
    expect(rgbEndpoint.getAttribute('colorControl', 'enhancedColorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);

    // White has no hue: the saturation goes to 0 and the hue stays 249, then the previous color sets them again
    shelly.wsServer.emit('wssupdate', shellyPlusRgbwPm.id, { 'rgb:0': { id: 0, rgb: [255, 255, 255] } });
    await waiter('Rgb white', () => rgbEndpoint.getAttribute('colorControl', 'currentSaturation') === 0, true, 5000, 10);
    expect(rgbEndpoint.getAttribute('colorControl', 'currentHue')).toBe(249);
    shelly.wsServer.emit('wssupdate', shellyPlusRgbwPm.id, { 'rgb:0': { id: 0, rgb: [255, 111, 128] } });
    await waiter('Rgb color', () => rgbEndpoint.getAttribute('colorControl', 'currentSaturation') === 143, true, 5000, 10);
    expect(rgbEndpoint.getAttribute('colorControl', 'currentHue')).toBe(249);

    shelly.wsServer.emit('wssupdate', shellyPlusRgbwPm.id, {
      'rgb:0': { id: 0, aenergy: { total: 55.774, by_minute: [Array], minute_ts: 1745084640 }, apower: 12.85, current: 0.15, voltage: 12.8 },
    });
    // oxfmt-ignore
    await waiter('Rgb power', () => rgbEndpoint.getAttribute('ElectricalPowerMeasurement', 'voltage') === 12800 && rgbEndpoint.getAttribute('ElectricalPowerMeasurement', 'activeCurrent') === 150 && rgbEndpoint.getAttribute('ElectricalPowerMeasurement', 'activePower') === 12850 && rgbEndpoint.getAttribute('ElectricalEnergyMeasurement', 'cumulativeEnergyImported')?.energy === 55774, true, 5000, 10);
    expect(rgbEndpoint.getAttribute('ElectricalPowerMeasurement', 'voltage')).toBe(12800);
    expect(rgbEndpoint.getAttribute('ElectricalPowerMeasurement', 'activeCurrent')).toBe(150);
    expect(rgbEndpoint.getAttribute('ElectricalPowerMeasurement', 'activePower')).toBe(12850);
    expect(rgbEndpoint.getAttribute('ElectricalEnergyMeasurement', 'cumulativeEnergyImported')?.energy).toBe(55774);

    const fetch = vi.mocked(shellyFetch).mockImplementation(async () => {
      return Promise.resolve(null);
    });

    // Test commands for light from Matter to Shelly: the platform forwards the executed On and Off commands with subscribeCommand(),
    // so the tests invoke the behavior commands and a Toggle is forwarded as the On() or Off() it delegates to
    loggerLogSpy.mockClear();
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(OnOff, 'on');
    await vi.waitFor(() =>
      expect(fetch).toHaveBeenCalledExactlyOnceWith(shellyPlusRgbwPm.shelly, shellyPlusRgbwPm.log, shellyPlusRgbwPm.host, shellyPlusRgbwPm.port, 'Rgb.Set', { id: 0, on: true }),
    );

    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(OnOff, 'off');
    await vi.waitFor(() =>
      expect(fetch).toHaveBeenCalledExactlyOnceWith(shellyPlusRgbwPm.shelly, shellyPlusRgbwPm.log, shellyPlusRgbwPm.host, shellyPlusRgbwPm.port, 'Rgb.Set', { id: 0, on: false }),
    );

    // Toggle delegates to off() or on(): the light was Off, so the Toggle is forwarded as On()
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(OnOff, 'toggle');
    await vi.waitFor(() =>
      expect(fetch).toHaveBeenCalledExactlyOnceWith(shellyPlusRgbwPm.shelly, shellyPlusRgbwPm.log, shellyPlusRgbwPm.host, shellyPlusRgbwPm.port, 'Rgb.Set', { id: 0, on: true }),
    );

    await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'moveToLevel', { level: 50, transitionTime: 0, optionsMask: {} as any, optionsOverride: {} as any });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Rgb${db}:${hk}rgb:0${db}:${hk}Level(${YELLOW}20${hk})${db} to shelly device ${idn}${shellyPlusRgbwPm.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPlusRgbwPm.shelly, shellyPlusRgbwPm.log, shellyPlusRgbwPm.host, shellyPlusRgbwPm.port, 'Rgb.Set', { id: 0, brightness: 20 });

    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToHueAndSaturation', {
      hue: 50,
      saturation: 50,
      transitionTime: 0,
      optionsMask: {} as any,
      optionsOverride: {} as any,
    });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Rgb${db}:${hk}rgb:0${db}:${hk}ColorRGB(${YELLOW}246${hk}, ${YELLOW}255${hk}, ${YELLOW}205${hk})${db} to shelly device ${idn}${shellyPlusRgbwPm.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPlusRgbwPm.shelly, shellyPlusRgbwPm.log, shellyPlusRgbwPm.host, shellyPlusRgbwPm.port, 'Rgb.Set', { id: 0, rgb: [246, 255, 205] });

    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToColorTemperature', {
      colorTemperatureMireds: 250,
      transitionTime: 0,
      optionsMask: {} as any,
      optionsOverride: {} as any,
    });
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Rgb${db}:${hk}rgb:0${db}:${hk}ColorRGB(${YELLOW}255${hk}, ${YELLOW}206${hk}, ${YELLOW}166${hk})${db} to shelly device ${idn}${shellyPlusRgbwPm.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPlusRgbwPm.shelly, shellyPlusRgbwPm.log, shellyPlusRgbwPm.host, shellyPlusRgbwPm.port, 'Rgb.Set', { id: 0, rgb: [255, 206, 166] });

    await rgbEndpoint.invokeBehaviorCommand(Identify, 'identify', { identifyTime: 0 });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Identify command received for endpoint'));

    // moveToLevelWithOnOff sends Level() and On() above MinLevel, and Level() and Off() at MinLevel
    const args = [shellyPlusRgbwPm.shelly, shellyPlusRgbwPm.log, shellyPlusRgbwPm.host, shellyPlusRgbwPm.port, 'Rgb.Set'] as const;
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(127, 0, false));
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Rgb${db}:${hk}rgb:0${db}:${hk}Level(${YELLOW}50${hk})${db} to shelly device ${idn}${shellyPlusRgbwPm.id}${rs}${db}`,
    );
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Rgb${db}:${hk}rgb:0${db}:${hk}On()${db} to shelly device ${idn}${shellyPlusRgbwPm.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenNthCalledWith(1, ...args, { id: 0, brightness: 50 });
    expect(fetch).toHaveBeenNthCalledWith(2, ...args, { id: 0, on: true });

    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(1, 0, false));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenNthCalledWith(1, ...args, { id: 0, brightness: 1 });
    expect(fetch).toHaveBeenNthCalledWith(2, ...args, { id: 0, on: false });

    // The Level below MinLevel is clipped to MinLevel: the final CurrentLevel is sent
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(0, 0, false));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenNthCalledWith(1, ...args, { id: 0, brightness: 1 });
    expect(fetch).toHaveBeenNthCalledWith(2, ...args, { id: 0, on: false });
    expect(rgbEndpoint.getAttribute(LevelControl, 'currentLevel')).toBe(1);

    // moveWithOnOff and stepWithOnOff send the final CurrentLevel with On() above MinLevel and Off() at MinLevel
    const moveStepCases = [
      [LevelControl.MoveMode.Up, undefined, 100, true],
      [LevelControl.MoveMode.Down, undefined, 1, false],
      [undefined, LevelControl.StepMode.Up, 50, true],
      [undefined, LevelControl.StepMode.Down, 1, false],
    ] as const;
    for (const [moveMode, stepMode, brightness, on] of moveStepCases) {
      fetch.mockClear();
      if (moveMode !== undefined) await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'moveWithOnOff', getMoveRequest(moveMode, 10, false));
      if (stepMode !== undefined) await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'stepWithOnOff', getStepRequest(stepMode, 127, 0, false));
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(fetch).toHaveBeenNthCalledWith(1, ...args, { id: 0, brightness });
      expect(fetch).toHaveBeenNthCalledWith(2, ...args, { id: 0, on });
    }

    // move and step are not executed while off (ExecuteIfOff = 0): nothing is sent
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'move', getMoveRequest(LevelControl.MoveMode.Up, 10, false));
    await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'step', getStepRequest(LevelControl.StepMode.Up, 127, 0, false));
    expect(fetch).not.toHaveBeenCalled();

    // Restore the on state for the color commands that follow
    await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(127, 0, false));

    // move and step send only the final CurrentLevel while on: the OnOff state is unchanged, also at MinLevel
    const plainMoveStepCases = [
      [LevelControl.MoveMode.Up, undefined, 100],
      [LevelControl.MoveMode.Down, undefined, 1],
      [undefined, LevelControl.StepMode.Up, 50],
      [undefined, LevelControl.StepMode.Down, 1],
    ] as const;
    for (const [moveMode, stepMode, brightness] of plainMoveStepCases) {
      fetch.mockClear();
      if (moveMode !== undefined) await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'move', getMoveRequest(moveMode, 10, false));
      if (stepMode !== undefined) await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'step', getStepRequest(stepMode, 127, 0, false));
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenCalledWith(...args, { id: 0, brightness });
      expect(rgbEndpoint.getAttribute(OnOff, 'onOff')).toBe(true);
    }
    await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(127, 0, false));

    // stop and stopWithOnOff send only the current level again and leave the OnOff state unchanged: stop is skipped while off, stopWithOnOff is not
    const stopCases = [
      [true, 'stop', [{ id: 0, brightness: 50 }]],
      [true, 'stopWithOnOff', [{ id: 0, brightness: 50 }]],
      [false, 'stop', []],
      [false, 'stopWithOnOff', [{ id: 0, brightness: 1 }]],
    ] as const;
    for (const [on, command, calls] of stopCases) {
      await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(on ? 127 : 1, 0, false));
      fetch.mockClear();
      await rgbEndpoint.invokeBehaviorCommand(LevelControl, command, getStopRequest(false));
      expect(fetch).toHaveBeenCalledTimes(calls.length);
      calls.forEach((call, index) => expect(fetch).toHaveBeenNthCalledWith(index + 1, ...args, call));
      expect(rgbEndpoint.getAttribute(OnOff, 'onOff')).toBe(on);
    }
    await rgbEndpoint.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(127, 0, false));

    // From hue 30: moveToSaturation runs first with no pending color timeout, then moveToHue clears the previous one
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToSaturation', getMoveToSaturationRequest(100, 0, false));
    // oxfmt-ignore
    await waiter('moveToSaturation sent', () => loggerLogSpy.mock.calls.some((call) => call[1].includes(`ColorRGB(${YELLOW}255${hk}, ${YELLOW}226${hk}, ${YELLOW}155${hk})`)), true, 5000, 10);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Rgb${db}:${hk}rgb:0${db}:${hk}ColorRGB(${YELLOW}255${hk}, ${YELLOW}226${hk}, ${YELLOW}155${hk})${db} to shelly device ${idn}${shellyPlusRgbwPm.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPlusRgbwPm.shelly, shellyPlusRgbwPm.log, shellyPlusRgbwPm.host, shellyPlusRgbwPm.port, 'Rgb.Set', { id: 0, rgb: [255, 226, 155] });

    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToHue', getMoveToHueRequest(40, 0, false));
    // oxfmt-ignore
    await waiter('moveToHue sent', () => loggerLogSpy.mock.calls.some((call) => call[1].includes(`ColorRGB(${YELLOW}255${hk}, ${YELLOW}249${hk}, ${YELLOW}155${hk})`)), true, 5000, 10);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Rgb${db}:${hk}rgb:0${db}:${hk}ColorRGB(${YELLOW}255${hk}, ${YELLOW}249${hk}, ${YELLOW}155${hk})${db} to shelly device ${idn}${shellyPlusRgbwPm.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shellyPlusRgbwPm.shelly, shellyPlusRgbwPm.log, shellyPlusRgbwPm.host, shellyPlusRgbwPm.port, 'Rgb.Set', { id: 0, rgb: [255, 249, 155] });

    // stepHue, stepSaturation, moveSaturation and stopMoveStep in hue and saturation mode send the final CurrentHue and CurrentSaturation:
    // Matterbridge applies the steps at once and moves CurrentSaturation to 254 (Up) or 0 (Down). MoveHue has no end point: it sends nothing and logs a warning.
    const hsArgs = [shellyPlusRgbwPm.shelly, shellyPlusRgbwPm.log, shellyPlusRgbwPm.host, shellyPlusRgbwPm.port, 'Rgb.Set'] as const;
    const hsOptions = { optionsMask: {} as any, optionsOverride: {} as any };
    const hsCases = [
      [
        async (): Promise<void> =>
          rgbEndpoint.invokeBehaviorCommand(ColorControl, 'stepHue', { stepMode: ColorControl.StepMode.Up, stepSize: 10, transitionTime: 0, ...hsOptions }),
        50,
        100,
        [237, 255, 155],
      ],
      [
        async (): Promise<void> =>
          rgbEndpoint.invokeBehaviorCommand(ColorControl, 'stepSaturation', { stepMode: ColorControl.StepMode.Down, stepSize: 10, transitionTime: 0, ...hsOptions }),
        50,
        90,
        [239, 255, 165],
      ],
      [
        async (): Promise<void> => rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveSaturation', { moveMode: ColorControl.MoveMode.Up, rate: 5, ...hsOptions }),
        50,
        254,
        [209, 255, 0],
      ],
      [
        async (): Promise<void> => rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveSaturation', { moveMode: ColorControl.MoveMode.Down, rate: 5, ...hsOptions }),
        50,
        0,
        [255, 255, 255],
      ],
      [
        async (): Promise<void> => rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveSaturation', { moveMode: ColorControl.MoveMode.Stop, rate: 0, ...hsOptions }),
        50,
        0,
        [255, 255, 255],
      ],
      [async (): Promise<void> => rgbEndpoint.invokeBehaviorCommand(ColorControl, 'stopMoveStep', hsOptions), 50, 0, [255, 255, 255]],
    ] as const;
    for (const [invoke, hue, saturation, rgb] of hsCases) {
      fetch.mockClear();
      await invoke();
      expect(rgbEndpoint.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
      expect(rgbEndpoint.getAttribute(ColorControl, 'currentHue')).toBe(hue);
      expect(rgbEndpoint.getAttribute(ColorControl, 'currentSaturation')).toBe(saturation);
      expect(fetch).toHaveBeenCalledExactlyOnceWith(...hsArgs, { id: 0, rgb });
    }
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveHue', { moveMode: ColorControl.MoveMode.Up, rate: 5, ...hsOptions });
    expect(rgbEndpoint.getAttribute(ColorControl, 'currentHue')).toBe(50);
    expect(fetch).not.toHaveBeenCalled();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.WARN, expect.stringContaining('Command moveHue is not supported'));
    loggerLogSpy.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveHue', { moveMode: ColorControl.MoveMode.Stop, rate: 0, ...hsOptions });
    expect(fetch).not.toHaveBeenCalled();
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.WARN, expect.stringContaining('Command moveHue is not supported'));

    // moveToColor, stepColor, moveColor and stopMoveStep in xy mode send the final CurrentX and CurrentY: Matterbridge does not manage the transitions
    const xyArgs = [shellyPlusRgbwPm.shelly, shellyPlusRgbwPm.log, shellyPlusRgbwPm.host, shellyPlusRgbwPm.port, 'Rgb.Set'] as const;
    const xyOptions = { optionsMask: {} as any, optionsOverride: {} as any };
    const moveColorTemperatureStop = { moveMode: ColorControl.MoveMode.Stop, rate: 0, colorTemperatureMinimumMireds: 0, colorTemperatureMaximumMireds: 0, ...xyOptions };
    const moveSaturationStop = { moveMode: ColorControl.MoveMode.Stop, rate: 0, ...xyOptions };
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToColor', { colorX: 16384, colorY: 16384, transitionTime: 0, ...xyOptions });
    expect(rgbEndpoint.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.CurrentXAndCurrentY);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Rgb${db}:${hk}rgb:0${db}:${hk}ColorRGB(${YELLOW}171${hk}, ${YELLOW}191${hk}, ${YELLOW}255${hk})${db} to shelly device ${idn}${shellyPlusRgbwPm.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledExactlyOnceWith(...xyArgs, { id: 0, rgb: [171, 191, 255] });
    // Matterbridge moves each axis of moveColor to its own limit: from 20480/20480 with rates 100/-50 the end point is 65279/0 (CurrentY 0 is converted as 1)
    const xyCases = [
      [
        async (): Promise<void> => rgbEndpoint.invokeBehaviorCommand(ColorControl, 'stepColor', { stepX: 4096, stepY: 4096, transitionTime: 0, ...xyOptions }),
        20480,
        20480,
        [240, 239, 255],
      ],
      [async (): Promise<void> => rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveColor', { rateX: 100, rateY: -50, ...xyOptions }), 65279, 0, [255, 0, 51]],
      [async (): Promise<void> => rgbEndpoint.invokeBehaviorCommand(ColorControl, 'stopMoveStep', xyOptions), 65279, 0, [255, 0, 51]],
      [async (): Promise<void> => rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveColor', { rateX: 0, rateY: 0, ...xyOptions }), 65279, 0, [255, 0, 51]],
      // MoveMode Stop of the other color modes leaves ColorMode unchanged and sends the xy color, not the stale color temperature or hue and saturation
      [async (): Promise<void> => rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveColorTemperature', moveColorTemperatureStop), 65279, 0, [255, 0, 51]],
      [async (): Promise<void> => rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveSaturation', moveSaturationStop), 65279, 0, [255, 0, 51]],
    ] as const;
    for (const [invoke, x, y, rgb] of xyCases) {
      fetch.mockClear();
      await invoke();
      expect(rgbEndpoint.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.CurrentXAndCurrentY);
      expect(rgbEndpoint.getAttribute(ColorControl, 'currentX')).toBe(x);
      expect(rgbEndpoint.getAttribute(ColorControl, 'currentY')).toBe(y);
      expect(fetch).toHaveBeenCalledExactlyOnceWith(...xyArgs, { id: 0, rgb });
    }
    expect(rgbEndpoint.getAttribute(ColorControl, 'enhancedColorMode')).toBe(ColorControl.EnhancedColorMode.CurrentXAndCurrentY);

    // The Shelly color update sets ColorMode and EnhancedColorMode to hue and saturation and leaves CurrentX and CurrentY stale
    shelly.wsServer.emit('wssupdate', shellyPlusRgbwPm.id, { 'rgb:0': { id: 0, rgb: [0, 255, 0] } });
    // EnhancedColorMode is written last
    await vi.waitFor(() => expect(rgbEndpoint.getAttribute(ColorControl, 'enhancedColorMode')).toBe(ColorControl.EnhancedColorMode.CurrentHueAndCurrentSaturation));
    expect(rgbEndpoint.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
    expect(rgbEndpoint.getAttribute(ColorControl, 'currentHue')).toBe(85);
    expect(rgbEndpoint.getAttribute(ColorControl, 'currentSaturation')).toBe(254);
    expect(rgbEndpoint.getAttribute(ColorControl, 'currentX')).toBe(65279);
    expect(rgbEndpoint.getAttribute(ColorControl, 'currentY')).toBe(0);
    // moveColor with both rates at zero leaves ColorMode unchanged and sends the hue and saturation color, not the stale CurrentX and CurrentY
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveColor', { rateX: 0, rateY: 0, ...xyOptions });
    expect(rgbEndpoint.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(...xyArgs, { id: 0, rgb: [0, 255, 2] });

    // moveColorTemperature with MoveMode Stop in hue and saturation mode sends the hue and saturation color, not the stale color temperature
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveColorTemperature', moveColorTemperatureStop);
    expect(rgbEndpoint.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.CurrentHueAndCurrentSaturation);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(...xyArgs, { id: 0, rgb: [0, 255, 2] });

    // moveSaturation with MoveMode Stop in color temperature mode sends the color temperature, not the stale hue and saturation
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToColorTemperature', { colorTemperatureMireds: 250, transitionTime: 0, ...xyOptions });
    expect(fetch).toHaveBeenCalledTimes(1);
    const colorTemperatureCall = fetch.mock.calls[0];
    expect(colorTemperatureCall[5]).not.toEqual({ id: 0, rgb: [0, 255, 2] });
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveSaturation', moveSaturationStop);
    expect(rgbEndpoint.getAttribute(ColorControl, 'colorMode')).toBe(ColorControl.ColorMode.ColorTemperatureMireds);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(...colorTemperatureCall);

    // A color sent at once cancels the pending debounced moveToHue, which would otherwise overwrite it 500 ms later
    fetch.mockClear();
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToHue', getMoveToHueRequest(100, 0, false));
    expect(shellyPlusRgbwPm.colorCommandTimeout).toBeDefined();
    await rgbEndpoint.invokeBehaviorCommand(ColorControl, 'moveToHueAndSaturation', { hue: 0, saturation: 254, transitionTime: 0, ...hsOptions });
    expect(shellyPlusRgbwPm.colorCommandTimeout).toBeUndefined();
    expect(fetch).toHaveBeenCalledExactlyOnceWith(...hsArgs, { id: 0, rgb: [255, 0, 0] });

    fetch.mockRestore();

    // Test Sys component update and event handlers
    const sysComponent = shellyPlusRgbwPm.getComponent('sys');
    expect(sysComponent).toBeDefined();
    if (!sysComponent) return;

    loggerLogSpy.mockClear();
    sysComponent.emit('update', 'sys', 'cfg_rev', 45);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.NOTICE, expect.stringContaining('sent config changed rev:'));
    expect(shellyPlatform.changedDevices.has(shellyPlusRgbwPm.id)).toBe(true);

    loggerLogSpy.mockClear();
    sysComponent.emit('event', 'sys', 'component_added', { component: 'sys', event: 'component_added', ts: 0, target: 'switch:2' });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.NOTICE, expect.stringContaining('added a component:'));

    loggerLogSpy.mockClear();
    sysComponent.emit('event', 'sys', 'component_removed', { component: 'sys', event: 'component_removed', ts: 0, target: 'switch:2' });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.NOTICE, expect.stringContaining('removed a component:'));

    loggerLogSpy.mockClear();
    sysComponent.emit('event', 'sys', 'scheduled_restart', { component: 'sys', event: 'scheduled_restart', ts: 0, time_ms: 5000 });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.NOTICE, expect.stringContaining('is restarting in'));

    loggerLogSpy.mockClear();
    sysComponent.emit('event', 'sys', 'config_changed', { component: 'sys', event: 'config_changed', ts: 0, cfg_rev: 45 });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.NOTICE, expect.stringContaining('sent config changed rev:'));

    loggerLogSpy.mockClear();
    sysComponent.emit('event', 'sys', 'ota_begin', { component: 'sys', event: 'ota_begin', ts: 0 });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.NOTICE, expect.stringContaining('is starting OTA'));

    loggerLogSpy.mockClear();
    sysComponent.emit('event', 'sys', 'ota_progress', { component: 'sys', event: 'ota_progress', ts: 0, progress_percent: 50 });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.NOTICE, expect.stringContaining('OTA is progressing:'));

    loggerLogSpy.mockClear();
    sysComponent.emit('event', 'sys', 'ota_success', { component: 'sys', event: 'ota_success', ts: 0 });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.NOTICE, expect.stringContaining('finished succesfully OTA'));

    loggerLogSpy.mockClear();
    sysComponent.emit('event', 'sys', 'sleep', { component: 'sys', event: 'sleep', ts: 0 });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('is sleeping'));

    // Test Ble component event handler
    const bleComponent = shellyPlusRgbwPm.getComponent('ble');
    expect(bleComponent).toBeDefined();
    loggerLogSpy.mockClear();
    bleComponent?.emit('event', 'ble', 'config_changed', { component: 'ble', event: 'config_changed', ts: 0 });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining('Received event'));

    // Test Input button component event handler (single_push, double_push, long_push, and missing child endpoint error)
    const input0Component = shellyPlusRgbwPm.getComponent('input:0');
    expect(input0Component).toBeDefined();
    const input0Endpoint = device.getChildEndpointById('input:0')!;
    const triggerSwitchEventSpy = vi.spyOn(input0Endpoint, 'triggerSwitchEvent');
    input0Component?.emit('event', 'input:0', 'single_push', { component: 'input:0', event: 'single_push', ts: 0 });
    input0Component?.emit('event', 'input:0', 'double_push', { component: 'input:0', event: 'double_push', ts: 0 });
    input0Component?.emit('event', 'input:0', 'long_push', { component: 'input:0', event: 'long_push', ts: 0 });
    expect(triggerSwitchEventSpy).toHaveBeenCalledWith('Single', shellyPlusRgbwPm.log);
    expect(triggerSwitchEventSpy).toHaveBeenCalledWith('Double', shellyPlusRgbwPm.log);
    expect(triggerSwitchEventSpy).toHaveBeenCalledWith('Long', shellyPlusRgbwPm.log);
    triggerSwitchEventSpy.mockRestore();

    const getChildSpy = vi.spyOn(device, 'getChildEndpointById').mockImplementationOnce(() => {});
    loggerLogSpy.mockClear();
    input0Component?.emit('event', 'input:0', 'single_push', { component: 'input:0', event: 'single_push', ts: 0 });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, expect.stringContaining('getChildEndpointById(input:0)'));
    getChildSpy.mockRestore();

    await shellyPlatform.onConfigure();

    cleanup();
    shellyPlusRgbwPm.destroy();
  });

  it('should add a distinct tagList to the add-on temperature and humidity endpoints', async () => {
    expect(shellyPlatform).toBeDefined();
    shellyPlatform.config.enableMdnsDiscover = false;
    shellyPlatform.config.inputMomentaryList = [];

    await shellyPlatform.onStart('Test reason');

    // Shelly 1 Gen3 with two DS18B20 probes on the add-on: two sibling temperatureSensor endpoints
    const shelly1Gen3 = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shelly1g3-DCDA0CDEEC20.json'));
    expect(shelly1Gen3).not.toBeUndefined();
    if (!shelly1Gen3) return;
    await shelly.addDevice(shelly1Gen3);
    await waitBridged(shelly1Gen3);
    const device1 = shellyPlatform.bridgedDevices.get('shelly1g3-DCDA0CDEEC20');
    expect(device1).toBeDefined();
    if (!device1) return;
    for (const [key, tag] of [
      ['temperature:100', 0],
      ['temperature:101', 1],
    ] as const) {
      const child = device1.getChildEndpointById(key);
      expect(child).toBeDefined();
      expect(featuresFor(child!, 'descriptor')).toEqual({ tagList: true });
      expect(child?.getAttribute('Descriptor', 'tagList')).toEqual([{ mfgCode: null, namespaceId: 7, tag, label: key }]);
    }
    cleanup();
    shelly1Gen3.destroy();

    // Shelly Plus i4 with a DHT22 on the add-on: temperature:100 and humidity:100
    const shellyPlusI4 = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shellyplusi4-CC7B5C8AEA2C.json'));
    expect(shellyPlusI4).not.toBeUndefined();
    if (!shellyPlusI4) return;
    await shelly.addDevice(shellyPlusI4);
    await waitBridged(shellyPlusI4);
    const device2 = shellyPlatform.bridgedDevices.get('shellyplusi4-CC7B5C8AEA2C');
    expect(device2).toBeDefined();
    if (!device2) return;
    for (const key of ['temperature:100', 'humidity:100']) {
      const child = device2.getChildEndpointById(key);
      expect(child).toBeDefined();
      expect(featuresFor(child!, 'descriptor')).toEqual({ tagList: true });
      expect(child?.getAttribute('Descriptor', 'tagList')).toEqual([{ mfgCode: null, namespaceId: 7, tag: 0, label: key }]);
    }
    cleanup();
    shellyPlusI4.destroy();
  });

  it('should add shelly2pmg3 mode cover', async () => {
    expect(shellyPlatform).toBeDefined();
    shellyPlatform.config.enableMdnsDiscover = false;
    shellyPlatform.config.inputMomentaryList = [];

    await shellyPlatform.onStart('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${mockConfig.name} with reason: Test reason...`);

    const shelly2PMGen3 = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shelly2pmg3-34CDB0770C4C.json'));
    expect(shelly2PMGen3).not.toBeUndefined();
    if (!shelly2PMGen3) return;

    await shelly.addDevice(shelly2PMGen3);
    await waitBridged(shelly2PMGen3);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `Shelly added ${idn}${shelly2PMGen3.name}${rs} device id ${hk}${shelly2PMGen3.id}${rs}${nf} host ${zb}${shelly2PMGen3.host}${nf}`,
    );
    expect(shellyPlatform.discoveredDevices.size).toBe(0);
    expect(shellyPlatform.storedDevices.size).toBe(0);
    expect(shelly.devices).toHaveLength(1);
    expect(shellyPlatform.bridgedDevices.size).toBe(1);
    expect(shellyPlatform.bridgedDevices.has('shelly2pmg3-34CDB0770C4C')).toBe(true);

    const device = shellyPlatform.bridgedDevices.get('shelly2pmg3-34CDB0770C4C');
    expect(device).toBeDefined();
    if (!device) return;
    // await aggregator.add(device);

    expect(device.getAllClusterServerNames()).toEqual(expectedClusterNames(['descriptor', 'matterbridge', 'bridgedDeviceBasicInformation', 'powerSource', 'fixedLabel']));
    expect(featuresFor(device, 'powerSource').wired).toBe(true);

    expect(device.getChildEndpoints()).toHaveLength(1);
    expect(device.getChildEndpointById('input:0')).not.toBeDefined();
    expect(device.getChildEndpointById('input:1')).not.toBeDefined();

    const coverEndpoint = device.getChildEndpointById('cover:0');
    expect(coverEndpoint).toBeDefined();
    if (!coverEndpoint) return;
    expect(coverEndpoint?.getAllClusterServerNames()).toEqual([
      'descriptor',
      'matterbridge',
      'identify',
      'windowCovering',
      'powerTopology',
      'electricalPowerMeasurement',
      'electricalEnergyMeasurement',
    ]);
    expect(featuresFor(coverEndpoint, 'windowCovering').lift).toBe(true);
    expect(featuresFor(coverEndpoint, 'windowCovering').positionAwareLift).toBe(true);
    // Slat control is disabled on this device: the WindowCovering cluster has no Tilt features
    expect(featuresFor(coverEndpoint, 'windowCovering').tilt).toBe(false);
    expect(featuresFor(coverEndpoint, 'windowCovering').positionAwareTilt).toBe(false);

    // Test updates on cover
    // Matter uses 10000 = fully closed   0 = fully opened
    // Shelly uses 0 = fully closed   100 = fully opened
    await coverEndpoint.setAttribute('windowCovering', 'currentPositionLiftPercent100ths', 0);
    await coverEndpoint.setAttribute('windowCovering', 'targetPositionLiftPercent100ths', 0); // Fully open
    expect(coverEndpoint.getAttribute('windowCovering', 'currentPositionLiftPercent100ths')).toBe(0);
    expect(coverEndpoint.getAttribute('windowCovering', 'targetPositionLiftPercent100ths')).toBe(0);

    shelly2PMGen3.getComponent('cover:0')?.setValue('current_pos', 50);
    shelly2PMGen3.getComponent('cover:0')?.setValue('target_pos', 50);

    shelly.wsServer.emit('wssupdate', shelly2PMGen3.id, { 'cover:0': { current_pos: 0, target_pos: 0 } }); // Fully closed
    // oxfmt-ignore
    await waiter('Cover position 10000', () => coverEndpoint.getAttribute('windowCovering', 'currentPositionLiftPercent100ths') === 10000 && coverEndpoint.getAttribute('windowCovering', 'targetPositionLiftPercent100ths') === 10000, true, 5000, 20);
    expect(coverEndpoint.getAttribute('windowCovering', 'currentPositionLiftPercent100ths')).toBe(10000);
    expect(coverEndpoint.getAttribute('windowCovering', 'targetPositionLiftPercent100ths')).toBe(10000);

    shelly.wsServer.emit('wssupdate', shelly2PMGen3.id, { 'cover:0': { current_pos: 50, target_pos: 50 } }); // Fully open
    // oxfmt-ignore
    await waiter('Cover position 5000', () => coverEndpoint.getAttribute('windowCovering', 'currentPositionLiftPercent100ths') === 5000 && coverEndpoint.getAttribute('windowCovering', 'targetPositionLiftPercent100ths') === 5000, true, 5000, 20);
    expect(coverEndpoint.getAttribute('windowCovering', 'currentPositionLiftPercent100ths')).toBe(5000);
    expect(coverEndpoint.getAttribute('windowCovering', 'targetPositionLiftPercent100ths')).toBe(5000);

    shelly.wsServer.emit('wssupdate', shelly2PMGen3.id, { 'cover:0': { current_pos: 100, target_pos: 100 } }); // Fully open
    // oxfmt-ignore
    await waiter('Cover position 0', () => coverEndpoint.getAttribute('windowCovering', 'currentPositionLiftPercent100ths') === 0 && coverEndpoint.getAttribute('windowCovering', 'targetPositionLiftPercent100ths') === 0, true, 5000, 20);
    expect(coverEndpoint.getAttribute('windowCovering', 'currentPositionLiftPercent100ths')).toBe(0);
    expect(coverEndpoint.getAttribute('windowCovering', 'targetPositionLiftPercent100ths')).toBe(0);

    // Test commands for cover from Matter to Shelly
    const fetch = vi.mocked(shellyFetch).mockImplementation(async () => {
      return Promise.resolve(null);
    });

    loggerLogSpy.mockClear();

    await coverEndpoint.invokeBehaviorCommand(Identify, 'identify', { identifyTime: 0 });
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Identify command received for endpoint'));

    await coverEndpoint.executeCommandHandler('downOrClose', {}, 'windowCovering', {} as any, coverEndpoint);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Cover${db}:${hk}cover:0${db}:${hk}Close()${db} to shelly device ${idn}${shelly2PMGen3.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shelly2PMGen3.shelly, shelly2PMGen3.log, shelly2PMGen3.host, shelly2PMGen3.port, 'Cover.Close', { id: 0 });

    await coverEndpoint.executeCommandHandler('upOrOpen', {}, 'windowCovering', {} as any, coverEndpoint);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Cover${db}:${hk}cover:0${db}:${hk}Open()${db} to shelly device ${idn}${shelly2PMGen3.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shelly2PMGen3.shelly, shelly2PMGen3.log, shelly2PMGen3.host, shelly2PMGen3.port, 'Cover.Open', { id: 0 });

    await coverEndpoint.executeCommandHandler('stopMotion', {}, 'windowCovering', {} as any, coverEndpoint);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Cover${db}:${hk}cover:0${db}:${hk}Stop()${db} to shelly device ${idn}${shelly2PMGen3.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shelly2PMGen3.shelly, shelly2PMGen3.log, shelly2PMGen3.host, shelly2PMGen3.port, 'Cover.Stop', { id: 0 });

    await coverEndpoint.executeCommandHandler('goToLiftPercentage', { liftPercent100thsValue: 5000 }, 'windowCovering', {} as any, coverEndpoint);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Cover${db}:${hk}cover:0${db}:${hk}GoToPosition(${YELLOW}50${hk})${db} to shelly device ${idn}${shelly2PMGen3.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shelly2PMGen3.shelly, shelly2PMGen3.log, shelly2PMGen3.host, shelly2PMGen3.port, 'Cover.GoToPosition', { id: 0, pos: 50 });

    await coverEndpoint.executeCommandHandler('goToLiftPercentage', { liftPercent100thsValue: 0 }, 'windowCovering', {} as any, coverEndpoint);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Cover${db}:${hk}cover:0${db}:${hk}Open()${db} to shelly device ${idn}${shelly2PMGen3.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shelly2PMGen3.shelly, shelly2PMGen3.log, shelly2PMGen3.host, shelly2PMGen3.port, 'Cover.Open', { id: 0 });

    await coverEndpoint.executeCommandHandler('goToLiftPercentage', { liftPercent100thsValue: 10000 }, 'windowCovering', {} as any, coverEndpoint);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Cover${db}:${hk}cover:0${db}:${hk}Close()${db} to shelly device ${idn}${shelly2PMGen3.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shelly2PMGen3.shelly, shelly2PMGen3.log, shelly2PMGen3.host, shelly2PMGen3.port, 'Cover.Close', { id: 0 });

    fetch.mockRestore();

    // Test cover:0 component electrical update events
    const coverComponent = shelly2PMGen3.getComponent('cover:0');
    expect(coverComponent).toBeDefined();
    if (!coverComponent) return;

    coverComponent.emit('update', 'cover:0', 'apower', 12.85);
    coverComponent.emit('update', 'cover:0', 'voltage', 233.8);
    coverComponent.emit('update', 'cover:0', 'current', 1.5);
    coverComponent.emit('update', 'cover:0', 'aenergy', { total: 55.774 });
    // oxfmt-ignore
    await waiter('Cover power', () => coverEndpoint.getAttribute('ElectricalPowerMeasurement', 'activePower') === 12850 && coverEndpoint.getAttribute('ElectricalPowerMeasurement', 'voltage') === 233800 && coverEndpoint.getAttribute('ElectricalPowerMeasurement', 'activeCurrent') === 1500 && coverEndpoint.getAttribute('ElectricalEnergyMeasurement', 'cumulativeEnergyImported')?.energy === 55774, true, 5000, 10);
    expect(coverEndpoint.getAttribute('ElectricalPowerMeasurement', 'activePower')).toBe(12850);
    expect(coverEndpoint.getAttribute('ElectricalPowerMeasurement', 'voltage')).toBe(233800);
    expect(coverEndpoint.getAttribute('ElectricalPowerMeasurement', 'activeCurrent')).toBe(1500);
    expect(coverEndpoint.getAttribute('ElectricalEnergyMeasurement', 'cumulativeEnergyImported')?.energy).toBe(55774);

    await shellyPlatform.onConfigure();

    cleanup();
    shelly2PMGen3.destroy();
  });

  it('should add shelly2pmg3 mode cover with slat control enabled', async () => {
    expect(shellyPlatform).toBeDefined();
    shellyPlatform.config.enableMdnsDiscover = false;
    shellyPlatform.config.inputMomentaryList = [];

    await shellyPlatform.onStart('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Starting platform ${mockConfig.name} with reason: Test reason...`);

    const shelly2PMGen3 = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shelly2pmg3-34CDB0770C4E.json'));
    expect(shelly2PMGen3).not.toBeUndefined();
    if (!shelly2PMGen3) return;
    expect(shelly2PMGen3.getComponent('cover:0')?.hasProperty('slat_pos')).toBe(true);

    await shelly.addDevice(shelly2PMGen3);
    await waitBridged(shelly2PMGen3);
    expect(shellyPlatform.bridgedDevices.has('shelly2pmg3-34CDB0770C4E')).toBe(true);

    const device = shellyPlatform.bridgedDevices.get('shelly2pmg3-34CDB0770C4E');
    expect(device).toBeDefined();
    if (!device) return;

    const coverEndpoint = device.getChildEndpointById('cover:0');
    expect(coverEndpoint).toBeDefined();
    if (!coverEndpoint) return;
    expect(coverEndpoint?.getAllClusterServerNames()).toEqual([
      'descriptor',
      'matterbridge',
      'identify',
      'windowCovering',
      'powerTopology',
      'electricalPowerMeasurement',
      'electricalEnergyMeasurement',
    ]);
    // Slat control is enabled on this device: the WindowCovering cluster has the Lift and Tilt features
    expect(featuresFor(coverEndpoint, 'windowCovering').lift).toBe(true);
    expect(featuresFor(coverEndpoint, 'windowCovering').positionAwareLift).toBe(true);
    expect(featuresFor(coverEndpoint, 'windowCovering').tilt).toBe(true);
    expect(featuresFor(coverEndpoint, 'windowCovering').positionAwareTilt).toBe(true);

    // Test updates on cover tilt
    // Matter uses 10000 = fully closed   0 = fully opened
    // Shelly uses 0 = fully closed   100 = fully opened
    shelly.wsServer.emit('wssupdate', shelly2PMGen3.id, { 'cover:0': { slat_pos: 0 } }); // Slats fully closed
    await vi.waitFor(() => {
      expect(coverEndpoint.getAttribute('windowCovering', 'currentPositionTiltPercent100ths')).toBe(10000);
      expect(coverEndpoint.getAttribute('windowCovering', 'targetPositionTiltPercent100ths')).toBe(10000);
    });

    shelly.wsServer.emit('wssupdate', shelly2PMGen3.id, { 'cover:0': { slat_pos: 50 } });
    await vi.waitFor(() => {
      expect(coverEndpoint.getAttribute('windowCovering', 'currentPositionTiltPercent100ths')).toBe(5000);
      expect(coverEndpoint.getAttribute('windowCovering', 'targetPositionTiltPercent100ths')).toBe(5000);
    });

    shelly.wsServer.emit('wssupdate', shelly2PMGen3.id, { 'cover:0': { slat_pos: 100 } }); // Slats fully open
    await vi.waitFor(() => {
      expect(coverEndpoint.getAttribute('windowCovering', 'currentPositionTiltPercent100ths')).toBe(0);
      expect(coverEndpoint.getAttribute('windowCovering', 'targetPositionTiltPercent100ths')).toBe(0);
    });

    // Test commands for cover tilt from Matter to Shelly
    const fetch = vi.mocked(shellyFetch).mockImplementation(async () => {
      return Promise.resolve(null);
    });

    loggerLogSpy.mockClear();

    await coverEndpoint.executeCommandHandler('goToTiltPercentage', { tiltPercent100thsValue: 5000 }, 'windowCovering', {} as any, coverEndpoint);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Cover${db}:${hk}cover:0${db}:${hk}GoToTiltPosition(${YELLOW}50${hk})${db} to shelly device ${idn}${shelly2PMGen3.id}${rs}${db}`,
    );
    expect(fetch).toHaveBeenCalledWith(shelly2PMGen3.shelly, shelly2PMGen3.log, shelly2PMGen3.host, shelly2PMGen3.port, 'Cover.GoToPosition', { id: 0, slat_pos: 50 });

    await coverEndpoint.executeCommandHandler('goToTiltPercentage', { tiltPercent100thsValue: 0 }, 'windowCovering', {} as any, coverEndpoint);
    expect(fetch).toHaveBeenCalledWith(shelly2PMGen3.shelly, shelly2PMGen3.log, shelly2PMGen3.host, shelly2PMGen3.port, 'Cover.GoToPosition', { id: 0, slat_pos: 100 });

    await coverEndpoint.executeCommandHandler('goToTiltPercentage', { tiltPercent100thsValue: 10000 }, 'windowCovering', {} as any, coverEndpoint);
    expect(fetch).toHaveBeenCalledWith(shelly2PMGen3.shelly, shelly2PMGen3.log, shelly2PMGen3.host, shelly2PMGen3.port, 'Cover.GoToPosition', { id: 0, slat_pos: 0 });

    // The lift command still targets the lift position
    await coverEndpoint.executeCommandHandler('goToLiftPercentage', { liftPercent100thsValue: 5000 }, 'windowCovering', {} as any, coverEndpoint);
    expect(fetch).toHaveBeenCalledWith(shelly2PMGen3.shelly, shelly2PMGen3.log, shelly2PMGen3.host, shelly2PMGen3.port, 'Cover.GoToPosition', { id: 0, pos: 50 });

    fetch.mockRestore();

    // Test the tilt restore in onConfigure
    shelly2PMGen3.getComponent('cover:0')?.setValue('slat_pos', 25);
    await flushAsync();
    await coverEndpoint.setAttribute('windowCovering', 'currentPositionTiltPercent100ths', 0);
    await coverEndpoint.setAttribute('windowCovering', 'targetPositionTiltPercent100ths', 0);
    await shellyPlatform.onConfigure();
    expect(coverEndpoint.getAttribute('windowCovering', 'currentPositionTiltPercent100ths')).toBe(7500);
    expect(coverEndpoint.getAttribute('windowCovering', 'targetPositionTiltPercent100ths')).toBe(7500);

    cleanup();
    shelly2PMGen3.destroy();
  });

  it('should add shelly2pmg3 with contact, momentary and latching inputs', async () => {
    shellyPlatform.config.enableMdnsDiscover = false;
    shellyPlatform.config.inputContactList = ['shelly2pmg3-34CDB0770C4C'];
    shellyPlatform.config.inputMomentaryList = [];
    shellyPlatform.config.inputLatchingList = [];

    const shellyContact = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shelly2pmg3-34CDB0770C4C.json'));
    expect(shellyContact).toBeDefined();
    if (!shellyContact) return;
    shellyContact.name = `${shellyContact.name} contact`;
    await shelly.addDevice(shellyContact);
    await waitBridged(shellyContact);
    const contactDevice = shellyPlatform.bridgedDevices.get('shelly2pmg3-34CDB0770C4C')!;
    expect(contactDevice.getChildEndpointById('input:0')?.hasClusterServer(BooleanState)).toBe(true);
    shellyContact.getComponent('input:0')?.setValue('state', false);
    await flushAsync();
    expect(contactDevice.getChildEndpointById('input:0')?.getAttribute(BooleanState.id, 'stateValue')).toBe(false);
    cleanup();
    shellyContact.destroy();

    shellyPlatform.config.inputContactList = [];
    shellyPlatform.config.inputMomentaryList = ['shelly2pmg3-34CDB0770C4C'];
    const shellyMomentary = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shelly2pmg3-34CDB0770C4C.json'));
    expect(shellyMomentary).toBeDefined();
    if (!shellyMomentary) return;
    shellyMomentary.name = `${shellyMomentary.name} momentary`;
    await shelly.addDevice(shellyMomentary);
    await waitBridged(shellyMomentary);
    const momentaryDevice = shellyPlatform.bridgedDevices.get('shelly2pmg3-34CDB0770C4C')!;
    expect(momentaryDevice.getChildEndpointById('input:0')?.hasClusterServer(Switch)).toBe(true);
    shellyMomentary.getComponent('input:0')?.setValue('state', false);
    await flushAsync();
    cleanup();
    shellyMomentary.destroy();

    shellyPlatform.config.inputMomentaryList = [];
    shellyPlatform.config.inputLatchingList = ['shelly2pmg3-34CDB0770C4C'];
    const shellyLatching = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shelly2pmg3-34CDB0770C4C.json'));
    expect(shellyLatching).toBeDefined();
    if (!shellyLatching) return;
    shellyLatching.name = `${shellyLatching.name} latching`;
    await shelly.addDevice(shellyLatching);
    await waitBridged(shellyLatching);
    const latchingDevice = shellyPlatform.bridgedDevices.get('shelly2pmg3-34CDB0770C4C')!;
    expect(latchingDevice.getChildEndpointById('input:0')?.hasClusterServer(Switch)).toBe(true);
    shellyLatching.getComponent('input:0')?.setValue('state', false);
    await flushAsync();
    shellyPlatform.config.inputLatchingList = [];
    cleanup();
    shellyLatching.destroy();
  });

  it('should add shellyblugwg3 and handle Blugw commands, events and paired BLU devices', async () => {
    expect(shellyPlatform).toBeDefined();
    shellyPlatform.config.enableMdnsDiscover = false;
    shellyPlatform.config.enableBleDiscover = true;

    await shellyPlatform.onStart('Test reason');

    const shellyBluGw = await ShellyDevice.create(shelly, (shellyPlatform as any).log, path.join('src', 'mock', 'shellyblugwg3-34CDB077BCD4.json'));
    expect(shellyBluGw).toBeDefined();
    if (!shellyBluGw) return;

    // The same DoorWindow is paired with another gateway fixture in this suite.
    const sensor = shellyBluGw.bthomeSensors.get('bthomesensor:209')!;
    const doorWindow = shellyBluGw.bthomeDevices.get(sensor.addr)!;
    doorWindow.name = `${doorWindow.name} illuminance`;
    await shelly.addDevice(shellyBluGw);
    await waitBridged(shellyBluGw);
    expect(shellyPlatform.bridgedDevices.has('shellyblugwg3-34CDB077BCD4')).toBe(true);
    expect(shellyPlatform.gatewayDevices.has('shellyblugwg3-34CDB077BCD4')).toBe(true);
    expect(shellyPlatform.bluBridgedDevices.size).toBe(5);

    const device = shellyPlatform.bridgedDevices.get('shellyblugwg3-34CDB077BCD4')!;
    expect(device).toBeDefined();
    expect(device.getAttribute('fixedLabel', 'labelList')).toEqual([{ label: 'composed', value: 'BLU Gateway' }]);

    const blugwEndpoint = device.getChildEndpointById('blugw');
    expect(blugwEndpoint).toBeDefined();
    if (!blugwEndpoint) return;
    expect(blugwEndpoint.hasClusterServer(ModeSelect)).toBe(true);
    expect(blugwEndpoint.getAttribute(ModeSelect.id, 'currentMode')).toBe(1);

    const fetch = vi.mocked(shellyFetch).mockResolvedValue({ sys_led_enable: false });

    await blugwEndpoint.executeCommandHandler('changeToMode', { newMode: 2 }, 'modeSelect', {} as any, blugwEndpoint);
    expect(fetch).toHaveBeenCalledWith(shellyBluGw.shelly, device.log, shellyBluGw.host, shellyBluGw.port, 'Blugw.SetConfig', { config: { sys_led_enable: false } });

    const blugwComponent = shellyBluGw.getComponent('blugw');
    expect(blugwComponent).toBeDefined();
    blugwComponent?.emit('event', 'blugw', 'config_changed', { component: 'blugw', event: 'config_changed', ts: 0 });
    await waiter('Blugw currentMode 2', () => blugwEndpoint.getAttribute(ModeSelect.id, 'currentMode') === 2, true, 5000, 10);
    expect(fetch).toHaveBeenCalledWith(shellyBluGw.shelly, device.log, shellyBluGw.host, shellyBluGw.port, 'Blugw.GetConfig');
    expect(blugwEndpoint.getAttribute(ModeSelect.id, 'currentMode')).toBe(2);

    fetch.mockRestore();

    await shellyPlatform.onConfigure();
    // Let the BLU updates settle, so destroy() clears the timers they start and none reaches the next tests
    await flushAsync();
    const illuminance = shellyPlatform.bluBridgedDevices.get(sensor.addr)?.getChildEndpointById('Illuminance');
    expect(illuminance?.getAttribute(IlluminanceMeasurement.id, 'measuredValue')).toBe(15442); // 35 lux

    cleanup();
    shellyBluGw.destroy();
  });

  test('should send the setpoint and system mode when the Gen 1 shellytrv thermostat changes', async () => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shellytrv-60A423D0E032.json'));
    expect(device).toBeDefined();
    if (!device) return;
    device.name = `${device.name} thermostat`;
    const fetch = vi.mocked(shellyFetch).mockResolvedValue({});
    try {
      await shelly.addDevice(device);
      await waitBridged(device);
      const endpoint = shellyPlatform.bridgedDevices.get(device.id)!;
      const child = endpoint.getChildEndpointById('thermostat:0')!;
      expect(child).toBeDefined();
      expect(child.getAttribute(Thermostat.id, 'occupiedHeatingSetpoint')).toBe(500);
      expect(child.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Heat);
      // Fake only the timers of the delayed requests, once matter.js has added the endpoint
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fetch.mockClear();

      // Two changes from a controller within the delay send only the last setpoint
      await child.invokeBehaviorCommand(Thermostat, 'setpointRaiseLower', { mode: Thermostat.SetpointRaiseLowerMode.Heat, amount: 100 });
      await child.invokeBehaviorCommand(Thermostat, 'setpointRaiseLower', { mode: Thermostat.SetpointRaiseLowerMode.Heat, amount: 65 });
      expect(child.getAttribute(Thermostat.id, 'occupiedHeatingSetpoint')).toBe(2150);
      vi.advanceTimersByTime(1999);
      expect(fetch).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenLastCalledWith(shelly, endpoint.log, device.host, device.port, 'settings/thermostats/0?target_t=21.5');

      await invokeSubscribeHandler(child, Thermostat, 'systemMode', Thermostat.SystemMode.Off, Thermostat.SystemMode.Heat);
      vi.advanceTimersByTime(4999);
      expect(fetch).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(fetch).toHaveBeenLastCalledWith(shelly, endpoint.log, device.host, device.port, 'settings/thermostats/0?target_t_enabled=false');
      await invokeSubscribeHandler(child, Thermostat, 'systemMode', Thermostat.SystemMode.Heat, Thermostat.SystemMode.Off);
      vi.advanceTimersByTime(5000);
      expect(fetch).toHaveBeenCalledTimes(3);
      expect(fetch).toHaveBeenLastCalledWith(shelly, endpoint.log, device.host, device.port, 'settings/thermostats/0?target_t_enabled=true');

      await child.invokeBehaviorCommand(Identify, 'identify', { identifyTime: 0 });
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`Identify command received for endpoint ${or}${child.name}${nf}`));

      // Updates from the Shelly are not sent back
      vi.useRealTimers();
      device.thermostatSetpointTimeout = undefined;
      device.thermostatSystemModeTimeout = undefined;
      const component = device.getComponent('thermostat:0');
      component?.setValue('target_t', { enabled: false, value: 18, value_op: 8, units: 'C' });
      component?.setValue('tmp', { value: 19.5, units: 'C', is_valid: true });
      await flushAsync();
      expect(child.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Off);
      expect(child.getAttribute(Thermostat.id, 'occupiedHeatingSetpoint')).toBe(1800);
      expect(child.getAttribute(Thermostat.id, 'localTemperature')).toBe(1950);
      expect(device.thermostatSetpointTimeout).toBeUndefined();
      expect(device.thermostatSystemModeTimeout).toBeUndefined();
      expect(fetch).toHaveBeenCalledTimes(3);
    } finally {
      cleanup();
      device.destroy();
      vi.useRealTimers();
      fetch.mockRestore();
    }
  });

  test.each([
    { type: 'heating', setpoint: 'occupiedHeatingSetpoint', mode: Thermostat.SystemMode.Heat, raiseLowerMode: Thermostat.SetpointRaiseLowerMode.Heat },
    { type: 'cooling', setpoint: 'occupiedCoolingSetpoint', mode: Thermostat.SystemMode.Cool, raiseLowerMode: Thermostat.SetpointRaiseLowerMode.Cool },
  ])('should send the setpoint and system mode when the Gen 2 $type thermostat changes', async ({ type, setpoint, mode, raiseLowerMode }) => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shellywalldisplay-00082261E102.thermostat.json'));
    expect(device).toBeDefined();
    if (!device) return;
    device.name = `${device.name} thermostat ${type}`;
    device.getComponent('thermostat:0')?.setValue('type', type);
    const fetch = vi.mocked(shellyFetch).mockResolvedValue({});
    try {
      await shelly.addDevice(device);
      await waitBridged(device);
      const endpoint = shellyPlatform.bridgedDevices.get(device.id)!;
      const child = endpoint.getChildEndpointById('thermostat:0')!;
      expect(child).toBeDefined();
      expect(child.getAttribute(Thermostat.id, setpoint)).toBe(2500);
      expect(child.getAttribute(Thermostat.id, 'systemMode')).toBe(mode);
      // Fake only the timers of the delayed requests, once matter.js has added the endpoint
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fetch.mockClear();

      // Two changes from a controller within the delay send only the last setpoint
      await child.invokeBehaviorCommand(Thermostat, 'setpointRaiseLower', { mode: raiseLowerMode, amount: 10 });
      await child.invokeBehaviorCommand(Thermostat, 'setpointRaiseLower', { mode: raiseLowerMode, amount: 15 });
      expect(child.getAttribute(Thermostat.id, setpoint)).toBe(2750);
      vi.advanceTimersByTime(4999);
      expect(fetch).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenLastCalledWith(shelly, endpoint.log, device.host, device.port, 'Thermostat.SetConfig', { config: { id: 0, target_C: 27.5 } });

      await invokeSubscribeHandler(child, Thermostat, 'systemMode', Thermostat.SystemMode.Off, mode);
      vi.advanceTimersByTime(5000);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(fetch).toHaveBeenLastCalledWith(shelly, endpoint.log, device.host, device.port, 'Thermostat.SetConfig', { config: { id: 0, enable: false } });
      await invokeSubscribeHandler(child, Thermostat, 'systemMode', mode, Thermostat.SystemMode.Off);
      vi.advanceTimersByTime(5000);
      expect(fetch).toHaveBeenCalledTimes(3);
      expect(fetch).toHaveBeenLastCalledWith(shelly, endpoint.log, device.host, device.port, 'Thermostat.SetConfig', { config: { id: 0, enable: true } });

      await child.invokeBehaviorCommand(Identify, 'identify', { identifyTime: 0 });
      expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`Identify command received for endpoint ${or}${child.name}${nf}`));

      vi.useRealTimers();
      device.thermostatSetpointTimeout = undefined;
      device.thermostatSystemModeTimeout = undefined;
      // onConfigure restores the setpoint of the Shelly component
      await shellyPlatform.onConfigure();
      expect(child.getAttribute(Thermostat.id, setpoint)).toBe(2500);

      // Updates from the Shelly
      device.getComponent('thermostat:0')?.setValue('target_C', 23);
      device.getComponent('thermostat:0')?.setValue('enable', false);
      await flushAsync();
      expect(child.getAttribute(Thermostat.id, setpoint)).toBe(2300);
      expect(child.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Off);

      // The local changes are not sent back
      expect(device.thermostatSetpointTimeout).toBeUndefined();
      expect(device.thermostatSystemModeTimeout).toBeUndefined();
    } finally {
      cleanup();
      device.destroy();
      vi.useRealTimers();
      fetch.mockRestore();
    }
  });

  test('should send the setpoint and restore the Heat mode when the BLU Trv thermostat changes', async () => {
    shellyPlatform.config.enableBleDiscover = true;
    const gateway = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shellyblugwg3-34CDB077BCD4.json'));
    expect(gateway).toBeDefined();
    if (!gateway) return;
    gateway.name = `${gateway.name} thermostat`;
    for (const bthomeDevice of gateway.bthomeDevices.values()) bthomeDevice.name = `${bthomeDevice.name} thermostat`;
    const trv = Array.from(gateway.bthomeDevices.values()).find((bthomeDevice) => bthomeDevice.blutrv_id === 201);
    expect(trv?.model).toBe('Shelly BLU Trv');
    if (!trv) return;
    const fetch = vi.mocked(shellyFetch).mockResolvedValue({});
    try {
      await shelly.addDevice(gateway);
      await waitBridged(gateway);
      const endpoint = shellyPlatform.bluBridgedDevices.get(trv.addr)!;
      expect(endpoint).toBeDefined();
      expect(endpoint.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Heat);
      // Fake only the timers of the delayed requests, once matter.js has added the endpoints
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      fetch.mockClear();

      // Two changes within the delay send only the last setpoint
      await endpoint.setAttribute(Thermostat.id, 'occupiedHeatingSetpoint', 1800);
      await endpoint.setAttribute(Thermostat.id, 'occupiedHeatingSetpoint', 1950);
      vi.advanceTimersByTime(4999);
      expect(fetch).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(fetch).toHaveBeenCalledTimes(1);
      expect(fetch).toHaveBeenLastCalledWith(shelly, endpoint.log, gateway.host, gateway.port, 'BluTrv.Call', {
        id: 201,
        method: 'Trv.SetTarget',
        params: { id: 0, target_C: 19.5 },
      });

      // The BLU Trv cannot be turned off: the system mode goes back to Heat without any request
      await endpoint.setAttribute(Thermostat.id, 'systemMode', Thermostat.SystemMode.Off);
      expect(endpoint.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Off);
      vi.advanceTimersByTime(5000);
      vi.useRealTimers();
      await flushAsync();
      expect(endpoint.getAttribute(Thermostat.id, 'systemMode')).toBe(Thermostat.SystemMode.Heat);
      expect(fetch).toHaveBeenCalledTimes(1);
    } finally {
      cleanup();
      gateway.destroy();
      vi.useRealTimers();
      fetch.mockRestore();
    }
  });

  it('should load and save the stored devices', async () => {
    expect(await (shellyPlatform as any).loadStoredDevices()).toBeTruthy();
    const originalSize = (shellyPlatform as any).storedDevices.size;
    expect(await (shellyPlatform as any).saveStoredDevices()).toBeTruthy();
    const size = (shellyPlatform as any).storedDevices.size;
    expect(size).toBe(originalSize);
  });

  test('should ignore unsupported discovered devices', async () => {
    const addDeviceSpy = vi.spyOn(shellyPlatform as any, 'addDevice');
    const unsupportedDevices: DiscoveredDevice[] = [
      { id: 'shellycustom-AABBCC', host: '192.168.1.10', port: 9000, gen: 1 },
      { id: 'shellyspot2-AABBCC', host: '192.168.1.11', port: 80, gen: 1 },
      { id: 'shellypresence-AABBCC', host: '192.168.1.12', port: 80, gen: 1 },
      { id: 'shellysense-AABBCC', host: '192.168.1.13', port: 80, gen: 1 },
    ];

    for (const device of unsupportedDevices) await emitDiscovered(device);

    expect(addDeviceSpy).not.toHaveBeenCalled();
    expect(shellyPlatform.discoveredDevices.size).toBe(0);
    expect(shellyPlatform.storedDevices.size).toBe(0);

    addDeviceSpy.mockRestore();
  });

  test('should add new discovered devices and register only Gen 1 with CoAP', async () => {
    const addDeviceSpy = vi.spyOn(shellyPlatform as any, 'addDevice').mockImplementation(async () => {});
    const saveStoredDevicesSpy = vi.spyOn(shellyPlatform as any, 'saveStoredDevices').mockResolvedValue(true);
    const devices: DiscoveredDevice[] = [
      { id: 'shelly1-AABBCC', host: '192.168.1.20', port: 80, gen: 1 },
      { id: 'shellyplus1pm-AABBCC', host: '192.168.1.21', port: 80, gen: 2 },
    ];

    for (const device of devices) await emitDiscovered(device);

    expect(saveStoredDevicesSpy).toHaveBeenCalledTimes(2);
    expect(addDeviceSpy).toHaveBeenCalledTimes(2);
    expect(coapServerRegisterDeviceSpy).toHaveBeenCalledWith('192.168.1.20', 'shelly1-AABBCC', false);
    expect(coapServerRegisterDeviceSpy).not.toHaveBeenCalledWith('192.168.1.21', 'shellyplus1pm-AABBCC', false);
    expect(shellyPlatform.discoveredDevices.size).toBe(2);
    expect(shellyPlatform.storedDevices.size).toBe(2);

    cleanup();
    saveStoredDevicesSpy.mockRestore();
    addDeviceSpy.mockRestore();
  });

  test('should leave an already discovered device unchanged when its host matches', async () => {
    const device: DiscoveredDevice = { id: 'shelly1-AABBCC', host: '192.168.1.30', port: 80, gen: 1 };
    shellyPlatform.discoveredDevices.set(device.id, device);
    shellyPlatform.storedDevices.set(device.id, device);
    const addDeviceSpy = vi.spyOn(shellyPlatform as any, 'addDevice');
    const saveStoredDevicesSpy = vi.spyOn(shellyPlatform as any, 'saveStoredDevices');

    await emitDiscovered(device);

    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Shelly device ${hk}${device.id}${nf} host ${zb}${device.host}${nf} already discovered`);
    expect(saveStoredDevicesSpy).not.toHaveBeenCalled();
    expect(addDeviceSpy).not.toHaveBeenCalled();

    cleanup();
    saveStoredDevicesSpy.mockRestore();
    addDeviceSpy.mockRestore();
  });

  test.each([
    { host: '192.168.1.41', port: 80 },
    { host: '192.168.1.40', port: 11400 },
    { host: '192.168.1.40', port: 443 },
  ])('should update a discovered endpoint to $host:$port', async ({ host, port }) => {
    const oldDevice: DiscoveredDevice = { id: 'shellyplus1pm-AABBCC', host: '192.168.1.40', port: 80, gen: 2 };
    const discoveredDevice: DiscoveredDevice = { ...oldDevice, host, port };
    const bridgedDevice = { configUrl: `http://${oldDevice.host}` } as MatterbridgeEndpoint;
    shellyPlatform.discoveredDevices.set(oldDevice.id, oldDevice);
    shellyPlatform.storedDevices.set(oldDevice.id, oldDevice);
    shellyPlatform.bridgedDevices.set(oldDevice.id, bridgedDevice);
    const addDeviceSpy = vi.spyOn(shellyPlatform as any, 'addDevice').mockImplementation(async () => {});

    await emitDiscovered(discoveredDevice);

    expect(shellyPlatform.discoveredDevices.get(oldDevice.id)).toEqual(discoveredDevice);
    expect(shellyPlatform.storedDevices.get(oldDevice.id)).toEqual(discoveredDevice);
    expect(shellyPlatform.changedDevices.get(oldDevice.id)).toBe(oldDevice.id);
    expect(bridgedDevice.configUrl).toBe(`${discoveredDevice.port === 443 ? 'https' : 'http'}://${discoveredDevice.host}:${discoveredDevice.port}`);
    expect(addDeviceSpy).toHaveBeenCalledWith(discoveredDevice.id, discoveredDevice.host, discoveredDevice.port);

    cleanup();
    addDeviceSpy.mockRestore();
  });

  test('should reconnect loaded devices when a discovered host changes', async () => {
    const gen1WsClient = { stop: vi.fn(), setHost: vi.fn(), start: vi.fn() };
    const gen1Device = { id: 'shelly1-AABBCC', host: '192.168.1.50', gen: 1, wsClient: gen1WsClient, lastseen: 0, log: { warn: vi.fn() } };
    const gen2WsClient = { stop: vi.fn(), setHost: vi.fn(), start: vi.fn() };
    const gen2Device = { id: 'shellyplus1pm-AABBCC', host: '192.168.1.60', gen: 2, wsClient: gen2WsClient, lastseen: 0, log: { warn: vi.fn() } };
    for (const device of [gen1Device, gen2Device]) {
      (shelly as any)._devices.set(device.id, device);
      shellyPlatform.discoveredDevices.set(device.id, { id: device.id, host: device.host, port: 80, gen: device.gen });
      shellyPlatform.storedDevices.set(device.id, { id: device.id, host: device.host, port: 80, gen: device.gen });
    }

    await emitDiscovered({ id: gen1Device.id, host: '192.168.1.51', port: 80, gen: 1 });
    await emitDiscovered({ id: gen2Device.id, host: '192.168.1.61', port: 80, gen: 2 });

    expect(gen1Device.host).toBe('192.168.1.51');
    expect(gen1Device.lastseen).toBeGreaterThan(0);
    expect(gen1Device.log.warn).toHaveBeenCalledWith(expect.stringContaining(`host ${zb}192.168.1.51${wr} updated`));
    expect(coapServerRegisterDeviceSpy).toHaveBeenCalledWith('192.168.1.51', gen1Device.id, true);
    expect(gen1WsClient.stop).not.toHaveBeenCalled();
    expect(gen2Device.host).toBe('192.168.1.61');
    expect(gen2Device.lastseen).toBeGreaterThan(0);
    expect(gen2Device.log.warn).toHaveBeenCalledWith(expect.stringContaining(`host ${zb}192.168.1.61${wr} updated`));
    expect(gen2WsClient.stop).toHaveBeenCalledOnce();
    expect(gen2WsClient.setHost).toHaveBeenCalledWith('192.168.1.61', 80);
    expect(gen2WsClient.start).toHaveBeenCalledOnce();

    (shelly as any)._devices.delete(gen1Device.id);
    (shelly as any)._devices.delete(gen2Device.id);

    cleanup();
  });

  test('should maintain the momentary-input list for discovered input-only devices', async () => {
    const addDeviceSpy = vi.spyOn(shellyPlatform as any, 'addDevice').mockImplementation(async () => {});
    const saveConfigSpy = vi.spyOn(shellyPlatform, 'saveConfig').mockImplementation(() => {});
    const inputIds = ['shellybutton1-AABBCC', 'shellyix3-AABBCC', 'shellyplusi4-AABBCC', 'shellyi4g3-AABBCC'];
    (shellyPlatform.config as Partial<ShellyPlatformConfig>).inputMomentaryList = undefined;
    shellyPlatform.config.expertMode = false;

    for (const [index, id] of inputIds.entries()) await emitDiscovered({ id, host: `192.168.1.${70 + index}`, port: 80, gen: 2 });
    await emitDiscovered({ id: inputIds[0], host: '192.168.1.70', port: 80, gen: 2 });

    expect(shellyPlatform.config.inputMomentaryList).toEqual(inputIds);
    expect(saveConfigSpy).toHaveBeenCalledTimes(inputIds.length + 1);
    expect(addDeviceSpy).toHaveBeenCalledTimes(inputIds.length);

    shellyPlatform.config.expertMode = true;
    shellyPlatform.config.inputMomentaryList = [];
    cleanup();
    saveConfigSpy.mockRestore();
    addDeviceSpy.mockRestore();
  });

  it('should call onConfigure', async () => {
    await shellyPlatform.onConfigure();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Configuring platform ${mockConfig.name}...`);
  });

  it('should call onChangeLoggerLevel and log a partial message', async () => {
    await shellyPlatform.onChangeLoggerLevel(LogLevel.DEBUG);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, expect.stringContaining(`Changing logger level for platform ${idn}${mockConfig.name}${rs}`));
  });

  it('should call onAction', async () => {
    // scanNetwork path
    const sendQuerySpy = vi.spyOn(shelly.mdnsScanner, 'sendQuery').mockImplementation(() => {});
    loggerLogSpy.mockClear();
    await shellyPlatform.onAction('scanNetwork');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Scanning the network for Shelly devices`);
    expect(sendQuerySpy).toHaveBeenCalledTimes(1);
    sendQuerySpy.mockRestore();

    // addDevice with invalid IP
    loggerLogSpy.mockClear();
    await shellyPlatform.onAction('addDevice', 'not-an-ip');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, `Failed to add device on IP address not-an-ip. Please check the IP address.`);

    // addDevice with valid IP but ShellyDevice.create returns undefined
    // oxlint-disable-next-line unicorn/no-useless-undefined -- explicit undefined required because the spied target is cast to any
    const createSpy = vi.spyOn(ShellyDevice, 'create' as any).mockResolvedValue(undefined);
    loggerLogSpy.mockClear();
    await shellyPlatform.onAction('addDevice', '192.168.1.100');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Adding device on IP address ${zb}192.168.1.100${nf} port ${CYAN}80${nf}`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, expect.stringContaining('Failed to add device on IP address'));
    expect(createSpy).toHaveBeenLastCalledWith(shelly, expect.anything(), '192.168.1.100', 80);

    // addDevice with valid IP and ShellyDevice.create returns a device (strips url prefix/suffix and derives the port)
    const mockDevice = { id: 'shellymock-AABBCCDD', host: '192.168.1.100', port: 8080, gen: 2, destroy: vi.fn() };
    createSpy.mockResolvedValue(mockDevice as any);
    // oxlint-disable-next-line unicorn/no-useless-undefined -- explicit undefined required because the spied target is cast to any
    const addDeviceSpy = vi.spyOn(shellyPlatform as any, 'addDevice').mockResolvedValue(undefined);
    loggerLogSpy.mockClear();
    await shellyPlatform.onAction('addDevice', 'http://192.168.1.100:8080/');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Adding device on IP address ${zb}192.168.1.100${nf} port ${CYAN}8080${nf}`);
    expect(createSpy).toHaveBeenLastCalledWith(shelly, expect.anything(), '192.168.1.100', 8080);
    expect(addDeviceSpy).toHaveBeenCalledWith(mockDevice.id, mockDevice.host, mockDevice.port);
    expect(shellyPlatform.storedDevices.has('shellymock-AABBCCDD')).toBe(true);
    expect(mockDevice.destroy).toHaveBeenCalled();
    createSpy.mockRestore();
    addDeviceSpy.mockRestore();
    shellyPlatform.storedDevices.delete('shellymock-AABBCCDD');

    // removeDevice for an ID only in storedDevices (not in shelly)
    shellyPlatform.storedDevices.set('shellydevice-AABBCC', { id: 'shellydevice-AABBCC', host: '10.0.0.1', port: 80, gen: 2 });
    loggerLogSpy.mockClear();
    await shellyPlatform.onAction('removeDevice', 'shellydevice-AABBCC');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Removing device id ${hk}shellydevice-AABBCC${nf}`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Removed device id ${hk}shellydevice-AABBCC${nf}`);
    expect(shellyPlatform.storedDevices.has('shellydevice-AABBCC')).toBe(false);

    // removeDevice for an ID that IS in shelly (still in use)
    const fakeDevice = { id: 'shellydevice-CCDDEE', host: '10.0.0.2', gen: 2, destroy: vi.fn() };
    (shelly as any)._devices.set('shellydevice-CCDDEE', fakeDevice);
    shellyPlatform.storedDevices.set('shellydevice-CCDDEE', { id: 'shellydevice-CCDDEE', host: '10.0.0.2', port: 80, gen: 2 });
    loggerLogSpy.mockClear();
    await shellyPlatform.onAction('removeDevice', 'shellydevice-CCDDEE');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.WARN, expect.stringContaining(`Removing device id ${hk}shellydevice-CCDDEE${wr} while it is still in use`));
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Removed device id ${hk}shellydevice-CCDDEE${nf}`);
    expect(shellyPlatform.storedDevices.has('shellydevice-CCDDEE')).toBe(false);
    expect(fakeDevice.destroy).toHaveBeenCalled();
  });

  it('should call hasElectricalMeasurements', () => {
    const noProps = { hasProperty: () => false } as any;
    const hasVoltage = { hasProperty: (k: string) => k === 'voltage' } as any;
    const hasCurrent = { hasProperty: (k: string) => k === 'current' } as any;
    const hasPower = { hasProperty: (k: string) => k === 'apower' } as any;
    const hasEnergy = { hasProperty: (k: string) => k === 'aenergy' } as any;

    // entityBlackList contains 'PowerMeter' → always false
    mockConfig.entityBlackList = ['PowerMeter'];
    expect((shellyPlatform as any).hasElectricalMeasurements(undefined, noProps)).toBe(false);
    expect((shellyPlatform as any).hasElectricalMeasurements(undefined, hasVoltage)).toBe(false);
    mockConfig.entityBlackList = [];

    // component has an electrical property → true
    expect((shellyPlatform as any).hasElectricalMeasurements(undefined, hasVoltage)).toBe(true);
    expect((shellyPlatform as any).hasElectricalMeasurements(undefined, hasCurrent)).toBe(true);
    expect((shellyPlatform as any).hasElectricalMeasurements(undefined, hasPower)).toBe(true);
    expect((shellyPlatform as any).hasElectricalMeasurements(undefined, hasEnergy)).toBe(true);

    // component has no electrical properties → false
    expect((shellyPlatform as any).hasElectricalMeasurements(undefined, noProps)).toBe(false);
  });

  it('should call addElectricalMeasurements', () => {
    const makeEndpoint = (): any =>
      ({
        createDefaultPowerTopologyClusterServer: vi.fn().mockReturnThis(),
        createDefaultElectricalPowerMeasurementClusterServer: vi.fn().mockReturnThis(),
        createDefaultElectricalEnergyMeasurementClusterServer: vi.fn().mockReturnThis(),
        name: 'test-endpoint',
      }) as any;
    const mockShelly = { id: 'shelly-test-001', log: { debug: vi.fn() } } as any;
    const hasVoltage = { hasProperty: (k: string) => k === 'voltage' } as any;
    const noProps = { hasProperty: () => false } as any;

    // entityBlackList contains 'PowerMeter' → validateEntity returns false → early return
    mockConfig.entityBlackList = ['PowerMeter'];
    const ep1 = makeEndpoint();
    (shellyPlatform as any).addElectricalMeasurements({} as any, ep1, mockShelly, hasVoltage);
    expect(ep1.createDefaultPowerTopologyClusterServer).not.toHaveBeenCalled();
    mockConfig.entityBlackList = [];

    // component has electrical property + validateEntity passes → adds 3 cluster servers
    const ep2 = makeEndpoint();
    (shellyPlatform as any).addElectricalMeasurements({} as any, ep2, mockShelly, hasVoltage);
    expect(ep2.createDefaultPowerTopologyClusterServer).toHaveBeenCalled();
    expect(ep2.createDefaultElectricalPowerMeasurementClusterServer).toHaveBeenCalled();
    expect(ep2.createDefaultElectricalEnergyMeasurementClusterServer).toHaveBeenCalled();

    // component has no electrical properties → clusters not added
    const ep3 = makeEndpoint();
    (shellyPlatform as any).addElectricalMeasurements({} as any, ep3, mockShelly, noProps);
    expect(ep3.createDefaultPowerTopologyClusterServer).not.toHaveBeenCalled();
  });

  it('should call saveStoredDevices', async () => {
    // nodeStorage not initialized → false + error log
    const originalNodeStorage = (shellyPlatform as any).nodeStorage;
    (shellyPlatform as any).nodeStorage = undefined;
    loggerLogSpy.mockClear();
    expect(await (shellyPlatform as any).saveStoredDevices()).toBe(false);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, 'NodeStorage is not initialized');
    (shellyPlatform as any).nodeStorage = originalNodeStorage;

    // nodeStorage initialized → true
    expect(await (shellyPlatform as any).saveStoredDevices()).toBe(true);
  });

  it('should call loadStoredDevices', async () => {
    // nodeStorage not initialized → false + error log
    const originalNodeStorage = (shellyPlatform as any).nodeStorage;
    (shellyPlatform as any).nodeStorage = undefined;
    loggerLogSpy.mockClear();
    expect(await (shellyPlatform as any).loadStoredDevices()).toBe(false);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, 'NodeStorage is not initialized');
    (shellyPlatform as any).nodeStorage = originalNodeStorage;

    // nodeStorage initialized → true
    expect(await (shellyPlatform as any).loadStoredDevices()).toBe(true);
  });

  it('should call addDevice', async () => {
    // Path 1: device already added → info log + return undefined
    (shelly as any)._devices.set('shellytest-ALREADY', { id: 'shellytest-ALREADY', host: '10.0.0.10' });
    loggerLogSpy.mockClear();
    expect(await (shellyPlatform as any).addDevice('shellytest-ALREADY', '10.0.0.10')).toBeUndefined();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('already added'));
    (shelly as any)._devices.delete('shellytest-ALREADY');

    // oxlint-disable-next-line unicorn/no-useless-undefined -- explicit undefined required because the spied target is cast to any
    const createSpy = vi.spyOn(ShellyDevice, 'create' as any).mockResolvedValue(undefined);
    const shellyAddSpy = vi.spyOn(shelly, 'addDevice').mockResolvedValue(shelly);
    const cacheDir = path.join(matterbridge.matterbridgePluginDirectory, 'matterbridge-shelly');
    mkdirSync(cacheDir, { recursive: true });

    // Path 2: loadFromCache=true, cache file exists → device loaded from cache, setHost/cached/online set
    const cacheFilePath = path.join(cacheDir, 'shellytest-CACHE.json');
    writeFileSync(cacheFilePath, '{}');
    const cacheDevice = {
      id: 'shellytest-CACHE',
      host: '10.0.0.11',
      name: 'Cache Dev',
      mac: 'AA:BB:CC',
      gen: 2,
      setHost: vi.fn(),
      destroy: vi.fn(),
      cached: false,
      online: false,
      log: { logName: '' },
    } as any;
    createSpy.mockResolvedValue(cacheDevice);
    loggerLogSpy.mockClear();
    expect(await (shellyPlatform as any).addDevice('shellytest-CACHE', '10.0.0.11')).toBe(cacheDevice);
    expect(cacheDevice.setHost).toHaveBeenCalledWith('10.0.0.11', 80);
    expect(cacheDevice.cached).toBe(true);
    expect(cacheDevice.online).toBe(true);
    expect(shellyAddSpy).toHaveBeenCalledWith(cacheDevice);
    shellyAddSpy.mockClear();
    unlinkSync(cacheFilePath);

    // Use nocacheList so loadFromCache=false for the remaining paths
    mockConfig.nocacheList = ['shellytest-GOOD', 'shellytest-FAIL', 'shellytest-FALLBACK', 'shellytest-BLACK'];

    // Path 3: create from host succeeds → saveDevicePayloads called + shelly.addDevice called
    const goodDevice = {
      id: 'shellytest-GOOD',
      host: '10.0.0.12',
      name: 'Good Dev',
      mac: 'DD:EE:FF',
      gen: 2,
      setHost: vi.fn(),
      destroy: vi.fn(),
      saveDevicePayloads: vi.fn(),
      cached: false,
      online: false,
      log: { logName: '' },
    } as any;
    createSpy.mockResolvedValue(goodDevice);
    loggerLogSpy.mockClear();
    expect(await (shellyPlatform as any).addDevice('shellytest-GOOD', '10.0.0.12')).toBe(goodDevice);
    expect(goodDevice.saveDevicePayloads).toHaveBeenCalled();
    expect(shellyAddSpy).toHaveBeenCalledWith(goodDevice);
    shellyAddSpy.mockClear();

    // Path 4: create from host fails, no fallback cache file → error log + return undefined
    // oxlint-disable-next-line unicorn/no-useless-undefined -- explicit undefined required because the spied target is cast to any
    createSpy.mockResolvedValue(undefined);
    loggerLogSpy.mockClear();
    expect(await (shellyPlatform as any).addDevice('shellytest-FAIL', '10.0.0.13')).toBeUndefined();
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.ERROR, expect.stringContaining('Failed to create Shelly device'));

    // Path 5: create from host fails, fallback cache file exists → device loaded from cache, setHost/cached/online set
    const fallbackFilePath = path.join(cacheDir, 'shellytest-FALLBACK.json');
    writeFileSync(fallbackFilePath, '{}');
    const fallbackDevice = {
      id: 'shellytest-FALLBACK',
      host: '10.0.0.14',
      name: 'Fallback Dev',
      mac: 'GG:HH:II',
      gen: 2,
      setHost: vi.fn(),
      destroy: vi.fn(),
      cached: false,
      online: false,
      log: { logName: '' },
    } as any;
    // oxlint-disable-next-line unicorn/no-useless-undefined -- explicit undefined required because the spied target is cast to any
    createSpy.mockResolvedValueOnce(undefined).mockResolvedValue(fallbackDevice);
    loggerLogSpy.mockClear();
    expect(await (shellyPlatform as any).addDevice('shellytest-FALLBACK', '10.0.0.14')).toBe(fallbackDevice);
    expect(fallbackDevice.setHost).toHaveBeenCalledWith('10.0.0.14', 80);
    expect(fallbackDevice.cached).toBe(true);
    expect(fallbackDevice.online).toBe(true);
    expect(shellyAddSpy).toHaveBeenCalledWith(fallbackDevice);
    shellyAddSpy.mockClear();
    unlinkSync(fallbackFilePath);

    // Path 6: validateDevice fails (blacklisted) → device.destroy() called + return undefined
    const blacklistedDevice = {
      id: 'shellytest-BLACK',
      host: '10.0.0.15',
      name: 'Black Dev',
      mac: 'JJ:KK:LL',
      gen: 2,
      setHost: vi.fn(),
      destroy: vi.fn(),
      saveDevicePayloads: vi.fn(),
      cached: false,
      online: false,
      log: { logName: '' },
    } as any;
    createSpy.mockResolvedValue(blacklistedDevice);
    mockConfig.blackList = ['shellytest-BLACK'];
    loggerLogSpy.mockClear();
    expect(await (shellyPlatform as any).addDevice('shellytest-BLACK', '10.0.0.15')).toBeUndefined();
    expect(blacklistedDevice.destroy).toHaveBeenCalled();
    mockConfig.blackList = [];

    mockConfig.nocacheList = [];
    createSpy.mockRestore();
    shellyAddSpy.mockRestore();
  });

  it('should call onShutdown with reason', async () => {
    await shellyPlatform.onShutdown('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Shutting down platform ${mockConfig.name} with reason: Test reason...`);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, 'Stopped MdnsScanner for shelly devices.');
  });

  it('should call onShutdown with reason and unregister', async () => {
    mockConfig.unregisterOnShutdown = true;
    await shellyPlatform.onShutdown('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Shutting down platform ${mockConfig.name} with reason: Test reason...`);
  });
});
