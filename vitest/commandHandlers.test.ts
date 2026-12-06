/**
 * @file vitest/commandHandlers.test.ts
 * @description This file contains the tests for the ShellyPlatform command handlers.
 * @author Luca Liguori
 */

const NAME = 'PlatformCommandHandler';
const MATTER_PORT = 6200;
const MATTER_CREATE_ONLY = false;

import path from 'node:path';

import { dimmableLight, MatterbridgeEndpoint, onOffLight, type PlatformMatterbridge, type SubscribeCommandData } from 'matterbridge';
import { CYAN, db, hk, idn, LogLevel, nf, rs } from 'matterbridge/logger';
import type { ServerNode } from 'matterbridge/matter';
import { LevelControl, OnOff } from 'matterbridge/matter/clusters';
import { getMoveRequest, getMoveToLevelRequest, getOffWithEffectRequest, getOnWithTimedOffRequest, getStepRequest, getStopRequest } from 'matterbridge/test-utils/matter';
import {
  addDevice,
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

import { CoiotServer } from '../src/coiotServer.js';
import type { ShellyCoverCommand, ShellySwitchCommand } from '../src/commandHandlers.js';
import { getFinalOnOff, shellyCoverCommandHandler, shellyLightCommandHandler, shellySwitchCommandHandler } from '../src/commandHandlers.js';
import { MdnsScanner } from '../src/mdnsScanner.js';
import { ShellyPlatform, type ShellyPlatformConfig } from '../src/module.js';
import type { Shelly } from '../src/shelly.js';
import { isCoverComponent, isLightComponent, isSwitchComponent } from '../src/shellyComponent.js';
import { ShellyDevice } from '../src/shellyDevice.js';
import { UdpServer } from '../src/udpServer.js';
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
  let server: ServerNode;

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
    if (!MATTER_CREATE_ONLY) [server] = await startServerNode();
    matterbridge = getMatterbridge();
  });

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
  });

  it('should initialize platform with config name and version', () => {
    shellyPlatform = new ShellyPlatform(matterbridge, log, mockConfig);
    addMatterbridge(shellyPlatform);
    shelly = (shellyPlatform as any).shelly;
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.DEBUG, `Initializing platform: ${idn}${mockConfig.name}${rs}${db} v.${CYAN}${mockConfig.version}`);
    clearInterval((shelly as any).fetchInterval);
    shellyPlatform.config.entityBlackList = []; // First run turn off entity black list
  });

  it('should send an unrecognized command to a switch component without invoking On/Off/Toggle', async () => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shelly1-34945472A643.json'));
    expect(device).not.toBeUndefined();
    if (!device) return;
    const component = device.getComponent('relay:0');
    expect(component).toBeDefined();
    if (!component || !isSwitchComponent(component)) return;

    const endpoint = new MatterbridgeEndpoint(onOffLight, { id: 'CommandHandlerSwitchTest' }).createDefaultIdentifyClusterServer();

    loggerLogSpy.mockClear();
    shellySwitchCommandHandler(endpoint, component, 'InvalidCommand' as unknown as ShellySwitchCommand);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Relay${db}:${hk}relay:0${db}:${hk}InvalidCommand()${db} to shelly device ${idn}${device.id}${rs}${db}`,
    );

    device.destroy();
  });

  it('should send a Toggle command to a switch component', async () => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shelly1-34945472A643.json'));
    expect(device).not.toBeUndefined();
    if (!device) return;
    const component = device.getComponent('relay:0');
    expect(component).toBeDefined();
    if (!component || !isSwitchComponent(component)) return;
    const toggleSpy = vi.spyOn(component, 'Toggle').mockImplementation(() => {});

    const endpoint = new MatterbridgeEndpoint(onOffLight, { id: 'CommandHandlerSwitchToggleTest' }).createDefaultIdentifyClusterServer();

    loggerLogSpy.mockClear();
    shellySwitchCommandHandler(endpoint, component, 'Toggle');
    expect(toggleSpy).toHaveBeenCalledTimes(1);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Relay${db}:${hk}relay:0${db}:${hk}Toggle()${db} to shelly device ${idn}${device.id}${rs}${db}`,
    );

    device.destroy();
  });

  it('should send a Toggle command to a light component', async () => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shellybulbduo-3494546BA551.json'));
    expect(device).not.toBeUndefined();
    if (!device) return;
    const component = device.getComponent('light:0');
    expect(component).toBeDefined();
    if (!component || !isLightComponent(component)) return;
    const toggleSpy = vi.spyOn(component, 'Toggle').mockImplementation(() => {});

    const endpoint = new MatterbridgeEndpoint(onOffLight, { id: 'CommandHandlerLightToggleTest' }).createDefaultIdentifyClusterServer();

    loggerLogSpy.mockClear();
    shellyLightCommandHandler(endpoint, component, 'Toggle');
    expect(toggleSpy).toHaveBeenCalledTimes(1);
    expect(loggerLogSpy).toHaveBeenCalledWith(
      LogLevel.INFO,
      `${db}Sent command ${hk}Light${db}:${hk}light:0${db}:${hk}Toggle()${db} to shelly device ${idn}${device.id}${rs}${db}`,
    );

    device.destroy();
  });

  it('should apply the SHBDUO-1 color temperature range for a gen 1 light component', async () => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shellybulbduo-3494546BA551.json'));
    expect(device).not.toBeUndefined();
    if (!device) return;
    expect(device.model).toBe('SHBDUO-1');
    expect(device.gen).toBe(1);
    const component = device.getComponent('light:0');
    expect(component).toBeDefined();
    if (!component || !isLightComponent(component)) return;

    const endpoint = new MatterbridgeEndpoint(onOffLight, { id: 'CommandHandlerLightTest' }).createDefaultIdentifyClusterServer();
    const colorTemp = vi.spyOn(component, 'ColorTemp').mockImplementation(() => {});

    loggerLogSpy.mockClear();
    shellyLightCommandHandler(endpoint, component, 'ColorTemp', undefined, undefined, undefined, 250);
    shellyLightCommandHandler(endpoint, component, 'ColorTemp', undefined, undefined, undefined, 0);
    expect(colorTemp).toHaveBeenCalledExactlyOnceWith(4000);
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining(`ColorTemp(for model ${device.model} range 2700-6500`));

    device.destroy();
  });

  it('should send an unrecognized command to a cover component without invoking any action', async () => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shelly2pmg3-34CDB0770C4C.json'));
    expect(device).not.toBeUndefined();
    if (!device) return;
    const component = device.getComponent('cover:0');
    expect(component).toBeDefined();
    if (!component || !isCoverComponent(component)) return;

    const endpoint = new MatterbridgeEndpoint(onOffLight, { id: 'CommandHandlerCoverTest' }).createDefaultIdentifyClusterServer();

    loggerLogSpy.mockClear();
    shellyCoverCommandHandler(endpoint, component, 'InvalidCommand' as unknown as ShellyCoverCommand);
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Sent command'));

    device.destroy();
  });

  it('should send GoToTiltPosition with an invalid position to a cover component without invoking any action', async () => {
    const device = await ShellyDevice.create(shelly, log, path.join('src', 'mock', 'shelly2pmg3-34CDB0770C4E.json'));
    expect(device).not.toBeUndefined();
    if (!device) return;
    const component = device.getComponent('cover:0');
    expect(component).toBeDefined();
    if (!component || !isCoverComponent(component)) return;
    expect(component.hasProperty('slat_pos')).toBe(true);

    const endpoint = new MatterbridgeEndpoint(onOffLight, { id: 'CommandHandlerCoverTiltTest' }).createDefaultIdentifyClusterServer();

    loggerLogSpy.mockClear();
    shellyCoverCommandHandler(endpoint, component, 'GoToTiltPosition', 20000);
    expect(loggerLogSpy).not.toHaveBeenCalledWith(LogLevel.INFO, expect.stringContaining('Sent command'));

    device.destroy();
  });

  describe('getFinalOnOff', () => {
    type Cluster = 'OnOff' | 'LevelControl';

    const onOffCommands = ['on', 'off', 'toggle', 'offWithEffect', 'onWithRecallGlobalScene', 'onWithTimedOff'];
    const levelCommands = ['moveToLevel', 'moveToLevelWithOnOff', 'move', 'moveWithOnOff', 'step', 'stepWithOnOff', 'stop', 'stopWithOnOff'];
    const captured: { cluster: string; command: string; finalOnOff: boolean | undefined }[] = [];
    let light: MatterbridgeEndpoint;

    const Up = LevelControl.MoveMode.Up;
    const Down = LevelControl.MoveMode.Down;
    const StepUp = LevelControl.StepMode.Up;
    const StepDown = LevelControl.StepMode.Down;

    it('should add a dimmable light and subscribe to all the OnOff and LevelControl commands', async () => {
      light = new MatterbridgeEndpoint(dimmableLight, { id: 'GetFinalOnOffLight' }).addRequiredClusterServers();
      expect(await addDevice(server, light)).toBe(true);
      expect(light.getAttribute(LevelControl, 'minLevel')).toBe(1);
      // The listener captures the value of getFinalOnOff() inside the invoke transaction, before it commits
      for (const command of onOffCommands)
        light.subscribeCommand('OnOff', command, (data) => captured.push({ cluster: data.cluster, command: data.command, finalOnOff: getFinalOnOff(data) }));
      for (const command of levelCommands)
        light.subscribeCommand('LevelControl', command, (data) => captured.push({ cluster: data.cluster, command: data.command, finalOnOff: getFinalOnOff(data) }));
    });

    // [initial onOff, initial currentLevel, cluster, command, expected final onOff, invoke]
    const cases: [boolean, number, Cluster, string, boolean, () => Promise<void>][] = [
      // OnOff commands: the pending OnOff attribute is already final
      [false, 127, 'OnOff', 'on', true, async (): Promise<void> => light.invokeBehaviorCommand(OnOff, 'on')],
      [true, 127, 'OnOff', 'on', true, async (): Promise<void> => light.invokeBehaviorCommand(OnOff, 'on')],
      [true, 127, 'OnOff', 'off', false, async (): Promise<void> => light.invokeBehaviorCommand(OnOff, 'off')],
      [false, 127, 'OnOff', 'off', false, async (): Promise<void> => light.invokeBehaviorCommand(OnOff, 'off')],
      [false, 127, 'OnOff', 'toggle', true, async (): Promise<void> => light.invokeBehaviorCommand(OnOff, 'toggle')],
      [true, 127, 'OnOff', 'toggle', false, async (): Promise<void> => light.invokeBehaviorCommand(OnOff, 'toggle')],
      [
        true,
        127,
        'OnOff',
        'offWithEffect',
        false,
        async (): Promise<void> => light.invokeBehaviorCommand(OnOff, 'offWithEffect', getOffWithEffectRequest(OnOff.EffectIdentifier.DelayedAllOff, 0)),
      ],
      [
        false,
        127,
        'OnOff',
        'onWithRecallGlobalScene',
        true,
        async (): Promise<void> => {
          // Executed only with GlobalSceneControl FALSE, as left by an OffWithEffect
          await light.setAttribute(OnOff, 'globalSceneControl', false);
          await light.invokeBehaviorCommand(OnOff, 'onWithRecallGlobalScene');
        },
      ],
      [false, 127, 'OnOff', 'onWithTimedOff', true, async (): Promise<void> => light.invokeBehaviorCommand(OnOff, 'onWithTimedOff', getOnWithTimedOffRequest(false, 0, 0))],
      // LevelControl commands without On/Off: they never change the OnOff attribute, even at MinLevel
      [true, 127, 'LevelControl', 'moveToLevel', true, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevel', getMoveToLevelRequest(1, 0, false))],
      [true, 1, 'LevelControl', 'moveToLevel', true, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevel', getMoveToLevelRequest(254, 0, false))],
      [false, 127, 'LevelControl', 'moveToLevel', false, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevel', getMoveToLevelRequest(1, 0, true))],
      [false, 1, 'LevelControl', 'moveToLevel', false, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevel', getMoveToLevelRequest(200, 0, true))],
      [true, 127, 'LevelControl', 'move', true, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'move', getMoveRequest(Down, 10, false))],
      [false, 127, 'LevelControl', 'move', false, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'move', getMoveRequest(Up, 10, true))],
      [true, 100, 'LevelControl', 'step', true, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'step', getStepRequest(StepDown, 200, 0, false))],
      [false, 100, 'LevelControl', 'step', false, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'step', getStepRequest(StepUp, 10, 0, true))],
      [true, 1, 'LevelControl', 'stop', true, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stop', getStopRequest(false))],
      [false, 1, 'LevelControl', 'stop', false, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stop', getStopRequest(true))],
      // MoveToLevelWithOnOff: on above MinLevel, off at MinLevel (a level below MinLevel is cropped to MinLevel)
      [
        false,
        127,
        'LevelControl',
        'moveToLevelWithOnOff',
        true,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(127, 0, false)),
      ],
      [
        false,
        1,
        'LevelControl',
        'moveToLevelWithOnOff',
        true,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(200, 0, false)),
      ],
      [
        true,
        127,
        'LevelControl',
        'moveToLevelWithOnOff',
        true,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(254, 0, false)),
      ],
      [
        true,
        127,
        'LevelControl',
        'moveToLevelWithOnOff',
        true,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(2, 0, false)),
      ],
      [
        false,
        127,
        'LevelControl',
        'moveToLevelWithOnOff',
        true,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(2, 0, false)),
      ],
      [
        true,
        127,
        'LevelControl',
        'moveToLevelWithOnOff',
        false,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(1, 0, false)),
      ],
      [
        true,
        127,
        'LevelControl',
        'moveToLevelWithOnOff',
        false,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(0, 0, false)),
      ],
      [
        true,
        1,
        'LevelControl',
        'moveToLevelWithOnOff',
        false,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(1, 0, false)),
      ],
      [
        false,
        127,
        'LevelControl',
        'moveToLevelWithOnOff',
        false,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(1, 0, false)),
      ],
      [
        false,
        1,
        'LevelControl',
        'moveToLevelWithOnOff',
        false,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveToLevelWithOnOff', getMoveToLevelRequest(1, 0, false)),
      ],
      // MoveWithOnOff: up turns on, down reaches MinLevel and turns off
      [false, 1, 'LevelControl', 'moveWithOnOff', true, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveWithOnOff', getMoveRequest(Up, 10, false))],
      [true, 254, 'LevelControl', 'moveWithOnOff', true, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveWithOnOff', getMoveRequest(Up, 10, false))],
      [true, 127, 'LevelControl', 'moveWithOnOff', false, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveWithOnOff', getMoveRequest(Down, 10, false))],
      [false, 127, 'LevelControl', 'moveWithOnOff', false, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'moveWithOnOff', getMoveRequest(Down, 10, false))],
      // StepWithOnOff: on above MinLevel, off when the step reaches MinLevel
      [
        false,
        1,
        'LevelControl',
        'stepWithOnOff',
        true,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stepWithOnOff', getStepRequest(StepUp, 10, 0, false)),
      ],
      [
        true,
        100,
        'LevelControl',
        'stepWithOnOff',
        true,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stepWithOnOff', getStepRequest(StepDown, 10, 0, false)),
      ],
      [
        true,
        100,
        'LevelControl',
        'stepWithOnOff',
        true,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stepWithOnOff', getStepRequest(StepDown, 98, 0, false)),
      ],
      [
        true,
        100,
        'LevelControl',
        'stepWithOnOff',
        false,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stepWithOnOff', getStepRequest(StepDown, 99, 0, false)),
      ],
      [
        true,
        100,
        'LevelControl',
        'stepWithOnOff',
        false,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stepWithOnOff', getStepRequest(StepDown, 200, 0, false)),
      ],
      [
        false,
        100,
        'LevelControl',
        'stepWithOnOff',
        false,
        async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stepWithOnOff', getStepRequest(StepDown, 200, 0, false)),
      ],
      // StopWithOnOff: never changes the OnOff attribute, even at MinLevel
      [true, 1, 'LevelControl', 'stopWithOnOff', true, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stopWithOnOff', getStopRequest(false))],
      [true, 127, 'LevelControl', 'stopWithOnOff', true, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stopWithOnOff', getStopRequest(false))],
      [false, 1, 'LevelControl', 'stopWithOnOff', false, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stopWithOnOff', getStopRequest(false))],
      [false, 127, 'LevelControl', 'stopWithOnOff', false, async (): Promise<void> => light.invokeBehaviorCommand(LevelControl, 'stopWithOnOff', getStopRequest(false))],
    ];

    it.each(cases)('should return the final OnOff from onOff %s level %i with %s.%s: %s', async (onOff, level, cluster, command, expected, invoke) => {
      await light.setAttribute(OnOff, 'onOff', onOff);
      await light.setAttribute(LevelControl, 'currentLevel', level);
      expect(light.getAttribute(OnOff, 'onOff')).toBe(onOff);
      expect(light.getAttribute(LevelControl, 'currentLevel')).toBe(level);

      captured.length = 0;
      await invoke();
      // The command was executed and emitted last: toggle, offWithEffect, onWithRecallGlobalScene and onWithTimedOff first emit the on or off they delegate to.
      // onWithRecallGlobalScene first recalls the global scene stored by the offWithEffect case (light on), which emits one more on.
      // Every value read inside the transaction is the OnOff attribute committed by the invoke.
      const emits: Record<string, number> = { toggle: 2, offWithEffect: 2, onWithRecallGlobalScene: 3, onWithTimedOff: 2 };
      expect(captured.length).toBe(emits[command] ?? 1);
      expect(captured.at(-1)).toEqual({ cluster: cluster === 'OnOff' ? 'onOff' : 'levelControl', command, finalOnOff: expected });
      expect(captured.every((entry) => entry.finalOnOff === expected)).toBe(true);
      expect(light.getAttribute(OnOff, 'onOff')).toBe(expected);
    });

    it('should not be called for a stepWithOnOff with a null CurrentLevel', async () => {
      await light.setAttribute(OnOff, 'onOff', false);
      await light.setAttribute(LevelControl, 'currentLevel', null);

      captured.length = 0;
      // The step needs the CurrentLevel to add the StepSize: the command fails and is not emitted
      await expect(light.invokeBehaviorCommand(LevelControl, 'stepWithOnOff', getStepRequest(StepUp, 10, 0, false))).rejects.toThrow('The currentLevel value is null');
      expect(captured).toEqual([]);
      expect(light.getAttribute(OnOff, 'onOff')).toBe(false);
      expect(light.getAttribute(LevelControl, 'currentLevel')).toBeNull();
      await light.setAttribute(LevelControl, 'currentLevel', 127);
    });

    it('should not be called for an OnOff command discarded', async () => {
      await light.setAttribute(OnOff, 'onOff', false);
      await light.setAttribute(OnOff, 'globalSceneControl', true);

      captured.length = 0;
      // Matter 1.6.1 Application Cluster § 1.5.7.5.1: discarded with GlobalSceneControl TRUE
      await light.invokeBehaviorCommand(OnOff, 'onWithRecallGlobalScene');
      // Matter 1.6.1 Application Cluster § 1.5.7.6.4: discarded with AcceptOnlyWhenOn while off
      await light.invokeBehaviorCommand(OnOff, 'onWithTimedOff', getOnWithTimedOffRequest(true, 0, 0));
      expect(captured).toEqual([]);
      expect(light.getAttribute(OnOff, 'onOff')).toBe(false);
    });

    it('should not be called for a LevelControl command skipped while off', async () => {
      await light.setAttribute(OnOff, 'onOff', false);
      await light.setAttribute(LevelControl, 'currentLevel', 127);

      captured.length = 0;
      await light.invokeBehaviorCommand(LevelControl, 'moveToLevel', getMoveToLevelRequest(200, 0, false));
      await light.invokeBehaviorCommand(LevelControl, 'move', getMoveRequest(Up, 10, false));
      await light.invokeBehaviorCommand(LevelControl, 'step', getStepRequest(StepUp, 10, 0, false));
      await light.invokeBehaviorCommand(LevelControl, 'stop', getStopRequest(false));
      expect(captured).toEqual([]);
      expect(light.getAttribute(OnOff, 'onOff')).toBe(false);
      expect(light.getAttribute(LevelControl, 'currentLevel')).toBe(127);
    });

    it('should default MinLevel to 1 when the MinLevel attribute is absent and keep the OnOff state with CurrentLevel null', async () => {
      // A live light always has MinLevel (Matterbridge fills its default): the fallback is checked with listener attributes without it
      await light.setAttribute(OnOff, 'onOff', true);
      const data = (currentLevel: number | null): SubscribeCommandData<unknown, object> =>
        ({ cluster: 'levelControl', command: 'moveToLevelWithOnOff', request: {}, attributes: { currentLevel }, context: {}, endpoint: light }) as unknown as SubscribeCommandData<
          unknown,
          object
        >;
      expect(getFinalOnOff(data(1))).toBe(false);
      expect(getFinalOnOff(data(2))).toBe(true);
      // CurrentLevel null is an undefined value: the OnOff state is unchanged
      expect(getFinalOnOff(data(null))).toBe(true);
      await light.setAttribute(OnOff, 'onOff', false);
      expect(getFinalOnOff(data(null))).toBe(false);
      expect(getFinalOnOff(data(2))).toBe(true);
    });

    it('should keep the OnOff state for an unknown OnOff command and for another cluster', async () => {
      // Every OnOff command of the cluster is handled: the fallback is checked with listener data for a command the cluster does not define
      const data = (cluster: string, command: string): SubscribeCommandData<unknown, object> =>
        ({ cluster, command, request: {}, attributes: {}, context: {}, endpoint: light }) as unknown as SubscribeCommandData<unknown, object>;
      await light.setAttribute(OnOff, 'onOff', true);
      expect(getFinalOnOff(data('onOff', 'unknownCommand'))).toBe(true);
      expect(getFinalOnOff(data('colorControl', 'moveToColorTemperature'))).toBe(true);
      await light.setAttribute(OnOff, 'onOff', false);
      expect(getFinalOnOff(data('onOff', 'unknownCommand'))).toBe(false);
      expect(getFinalOnOff(data('colorControl', 'moveToColorTemperature'))).toBe(false);
    });
  });

  it('should call onShutdown with reason', async () => {
    await shellyPlatform.onShutdown('Test reason');
    expect(loggerLogSpy).toHaveBeenCalledWith(LogLevel.INFO, `Shutting down platform ${mockConfig.name} with reason: Test reason...`);
  });
});
