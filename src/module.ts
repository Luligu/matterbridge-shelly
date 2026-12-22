/**
 * @file src/module.ts
 * @description This file contains the class ShellyPlatform.
 * @author Luca Liguori
 * @created 2024-05-01
 * @version 2.1.1
 * @license Apache-2.0
 *
 * Copyright 2024, 2025, 2026 Luca Liguori.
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

/* oxlint-disable max-lines */
/* oxlint-disable max-lines-per-function */
/* oxlint-disable complexity */
/* oxlint-disable no-use-before-define */
/* oxlint-disable typescript/no-unsafe-type-assertion */
/* oxlint-disable typescript/no-unsafe-enum-comparison */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  bridgedNode,
  colorTemperatureLight,
  contactSensor,
  windowCovering,
  type DeviceTypeDefinition,
  dimmableLight,
  electricalSensor,
  extendedColorLight,
  genericSwitch,
  getSemtag,
  humiditySensor,
  lightSensor,
  MatterbridgeDynamicPlatform,
  MatterbridgeEndpoint,
  modeSelect,
  occupancySensor,
  onOffLight,
  onOffPlugInUnit,
  onOffLightSwitch,
  type PlatformConfig,
  type PlatformMatterbridge,
  powerSource,
  smokeCoAlarm,
  temperatureSensor,
  thermostat,
  waterLeakDetector,
} from 'matterbridge';
import { AnsiLogger, CYAN, db, debugStringify, dn, er, GREEN, hk, idn, type LogLevel, nf, nt, rs, TimestampFormat, wr, YELLOW, zb } from 'matterbridge/logger';
import { type AtLeastOne, CommonNumberTag, ElectricalMeasurementTag, PowerSourceTag } from 'matterbridge/matter';
import {
  BooleanState,
  BridgedDeviceBasicInformation,
  ColorControl,
  ElectricalEnergyMeasurement,
  ElectricalPowerMeasurement,
  Identify,
  IlluminanceMeasurement,
  LevelControl,
  ModeSelect,
  OccupancySensing,
  OnOff,
  PowerSource,
  RelativeHumidityMeasurement,
  SmokeCoAlarm,
  Switch,
  TemperatureMeasurement,
  Thermostat,
  WindowCovering,
} from 'matterbridge/matter/clusters';
import { type Semtag, VendorId } from 'matterbridge/matter/types';
import { type NodeStorage, NodeStorageManager } from 'matterbridge/storage';
import {
  getErrorMessage,
  isValidArray,
  isValidBoolean,
  isValidIpv4Address,
  isValidNumber,
  isValidObject,
  isValidString,
  kelvinToMired,
  kelvinToRGB,
  luxToMatter,
  miredToKelvin,
  waiter,
  xyColorToRgbColor,
} from 'matterbridge/utils';

import { getFinalOnOff, shellyCoverCommandHandler, shellyIdentifyCommandHandler, shellyLightCommandHandler, shellySwitchCommandHandler } from './commandHandlers.js';
import { getShellyColorTemperatureRange, matterHueSaturationToRgb, rgbToMatterHueSaturation, shellyToMatter } from './helpers.js';
import type { DiscoveredDevice } from './mdnsScanner.js';
// Shelly imports
import { Shelly } from './shelly.js';
import { isCoverComponent, isLightComponent, isSwitchComponent, type ShellyComponent } from './shellyComponent.js';
import { ShellyDevice } from './shellyDevice.js';
import { shellyFetch } from './shellyFetch.js';
import type { ShellyDataType, ShellyDeviceId, ShellyEvent } from './shellyTypes.js';
import { normalizeId } from './shellyUtils.js';
import { getDescendantEndpoints, shellyUpdateHandler, updateShellyColorTemperature } from './updateHandler.js';

export interface ShellyPlatformConfig extends PlatformConfig {
  username: string;
  password: string;
  caBundlePath: string;
  rejectUnauthorized: boolean;
  switchList: string[];
  lightList: string[];
  inputContactList: string[];
  inputMomentaryList: string[];
  inputLatchingList: string[];
  nocacheList: string[];
  blackList: string[];
  whiteList: string[];
  entityBlackList: string[];
  deviceEntityBlackList: Record<string, string[]>;
  enableMdnsDiscover: boolean;
  enableStorageDiscover: boolean;
  resetStorageDiscover: boolean;
  enableBleDiscover: boolean;
  failsafeCount: number;
  postfix: string;
  expertMode: boolean;
  firstRun?: boolean;
  debugMdns: boolean;
  debugCoap: boolean;
  debugWs: boolean;
  debugUdp: boolean;
}

/**
 * This is the standard interface for Matterbridge plugins.
 * Each plugin should export a default function that follows this signature.
 *
 * @param {PlatformMatterbridge} matterbridge - An instance of MatterBridge. This is the main interface for interacting with the MatterBridge system.
 * @param {AnsiLogger} log - An instance of AnsiLogger. This is used for logging messages in a format that can be displayed with ANSI color codes.
 * @param {PlatformConfig} config - The platform configuration.
 * @returns {ShellyPlatform} - An instance of the ShellyPlatform. This is the main interface for interacting with the Shellies.
 */
export default function initializePlugin(matterbridge: PlatformMatterbridge, log: AnsiLogger, config: ShellyPlatformConfig): ShellyPlatform {
  return new ShellyPlatform(matterbridge, log, config);
}

export class ShellyPlatform extends MatterbridgeDynamicPlatform {
  public discoveredDevices = new Map<ShellyDeviceId, DiscoveredDevice>();
  public storedDevices = new Map<ShellyDeviceId, DiscoveredDevice>();
  public changedDevices = new Map<ShellyDeviceId, ShellyDeviceId>();
  public gatewayDevices = new Map<ShellyDeviceId, ShellyDeviceId>();
  public bridgedDevices = new Map<ShellyDeviceId, MatterbridgeEndpoint>();
  public bluBridgedDevices = new Map<string, MatterbridgeEndpoint>();

  // NodeStorageManager
  private nodeStorageManager?: NodeStorageManager;
  private nodeStorage?: NodeStorage;

  // Shelly
  private shelly: Shelly;

  // Config
  private username = '';
  private password = '';
  private postfix;
  private failsafeCountSeconds = 360;
  private firstRun = false;

  constructor(
    matterbridge: PlatformMatterbridge,
    log: AnsiLogger,
    override config: ShellyPlatformConfig,
  ) {
    super(matterbridge, log, config);

    // Verify that Matterbridge is the correct version
    if (typeof this.verifyMatterbridgeVersion !== 'function' || !this.verifyMatterbridgeVersion('3.11.8')) {
      throw new Error(
        `This plugin requires Matterbridge version >= "3.11.8". Please update Matterbridge from ${this.matterbridge.matterbridgeVersion} to the latest version in the frontend.`,
      );
    }

    this.log.info(`Initializing platform ${this.config.name}...`);

    // Validate the config
    // v8 ignore next
    {
      if (config.username) this.username = config.username;
      if (config.password) this.password = config.password;
      this.config.caBundlePath ??= '';
      this.config.rejectUnauthorized ??= false;
      this.postfix = config.postfix ?? '';
      if (!isValidString(this.postfix, 0, 3)) this.postfix = '';
      if (!isValidNumber(config.failsafeCount, 0)) config.failsafeCount = 0;
      this.config.debug ??= false;
      this.config.debugUdp ??= false;
      this.config.unregisterOnShutdown ??= false;
    }

    // Cleanup the old config format
    // v8 ignore next
    {
      const config = this.config as PlatformConfig;
      if (config.exposeSwitch !== undefined) delete config.exposeSwitch;
      if (config.outletList !== undefined) delete config.outletList;
      if (config.exposeInput !== undefined) delete config.exposeInput;
      if (config.exposeInputEvent !== undefined) delete config.exposeInputEvent;
      if (config.inputEventList !== undefined) delete config.inputEventList;
      if (config.exposePowerMeter !== undefined) delete config.exposePowerMeter;
      if (config.enableConfigDiscover !== undefined) delete config.enableConfigDiscover;
      if (config.deviceIp !== undefined) delete config.deviceIp;
    }

    // First config setup
    if (config.firstRun === undefined) {
      config.firstRun = true;
      this.firstRun = true;
      // v8 ignore else
      if (!isValidArray(config.whiteList, 1) && !isValidArray(config.blackList, 1) && !isValidArray(config.entityBlackList, 1) && !isValidObject(config.deviceEntityBlackList, 1))
        config.expertMode = false;
      else config.expertMode = true;
      // If not already set by the user
      // v8 ignore else
      if (!isValidArray(config.entityBlackList, 1)) config.entityBlackList = ['Lux', 'Illuminance', 'Vibration', 'Button'];
    }
    // Expert mode setup (will be re-applied after onStart)
    // v8 ignore else
    if (!config.expertMode) {
      this.setSchema(baseSchema);
    }

    log.debug(`Initializing platform: ${idn}${config.name}${rs}${db} v.${CYAN}${config.version}`);
    log.debug(`- username: ${CYAN}${config.username ? '********' : 'undefined'}`);
    log.debug(`- password: ${CYAN}${config.password ? '********' : 'undefined'}`);
    log.debug(`- caBundlePath: ${CYAN}${config.caBundlePath}`);
    log.debug(`- rejectUnauthorized: ${CYAN}${config.rejectUnauthorized}`);
    log.debug(`- mdnsDiscover: ${CYAN}${config.enableMdnsDiscover}`);
    log.debug(`- storageDiscover: ${CYAN}${config.enableStorageDiscover}`);
    log.debug(`- bleDiscover: ${CYAN}${config.enableBleDiscover}`);
    log.debug(`- resetStorage: ${CYAN}${config.resetStorageDiscover}`);
    log.debug(`- postfix: ${CYAN}${config.postfix}`);
    log.debug(`- failsafeCount: ${CYAN}${config.failsafeCount}`);
    log.debug(`- expertMode: ${CYAN}${config.expertMode}`);
    log.debug(`- debug: ${CYAN}${config.debug}`);
    log.debug(`- debugMdns: ${CYAN}${config.debugMdns}`);
    log.debug(`- debugCoap: ${CYAN}${config.debugCoap}`);
    log.debug(`- debugWs: ${CYAN}${config.debugWs}`);
    log.debug(`- debugUdp: ${CYAN}${config.debugUdp}`);
    log.debug(`- unregisterOnShutdown: ${CYAN}${config.unregisterOnShutdown}`);

    // Set the entity selection map for the device selection in the frontend
    const entities = [
      { name: 'Relay', description: 'Output component of switches gen 1', icon: 'component' },
      { name: 'Switch', description: 'Output component of switches gen 2+', icon: 'component' },
      { name: 'Light', description: 'Output component of lights', icon: 'component' },
      { name: 'Rgb', description: 'Output component of lights gen 2+', icon: 'component' },
      { name: 'Input', description: 'Input component of WiFi devices', icon: 'component' },
      { name: 'Roller', description: 'Window covering component of switches gen 1', icon: 'component' },
      { name: 'Cover', description: 'Window covering component of switches gen 2+', icon: 'component' },
      { name: 'PowerMeter', description: 'Electrical measurements component', icon: 'component' },
      { name: 'Button', description: 'Button component of BLU devices', icon: 'component' },
      { name: 'Temperature', description: 'Temperature component', icon: 'component' },
      { name: 'Humidity', description: 'Humidity component', icon: 'component' },
      { name: 'Flood', description: 'Flood component of flood sensors', icon: 'component' },
      { name: 'Motion', description: 'Motion component of motion sensors', icon: 'component' },
      { name: 'Lux', description: 'Illuminance component of illuminance sensors gen 1', icon: 'component' },
      { name: 'Illuminance', description: 'Illuminance component of illuminance sensors BLU and gen 2+', icon: 'component' },
      { name: 'Contact', description: 'Contact component', icon: 'component' },
      { name: 'Vibration', description: 'Vibration component of vibration sensors', icon: 'component' },
      { name: 'Battery', description: 'Battery component of battery powered devices gen 1', icon: 'component' },
      { name: 'Devicepower', description: 'Battery component of battery powered devices gen 2+', icon: 'component' },
      { name: 'PowerSource', description: 'Matter component to select wired or battery powered devices', icon: 'matter' },
    ];
    for (const entity of entities) {
      this.setSelectEntity(entity.name, entity.description, entity.icon);
    }

    this.shelly = new Shelly(log, this.username, this.password, this.config.caBundlePath, this.config.rejectUnauthorized);
    this.shelly.setLogLevel(log.logLevel, this.config.debugMdns, this.config.debugCoap, this.config.debugWs, this.config.debugUdp);
    this.shelly.dataPath = path.join(matterbridge.matterbridgePluginDirectory, 'matterbridge-shelly');
    this.shelly.interfaceName = matterbridge.systemInformation.interfaceName;
    this.shelly.ipv4Address = matterbridge.systemInformation.ipv4Address;
    this.shelly.ipv6Address = matterbridge.systemInformation.ipv6Address;
    // Log network interfaces
    const networkInterfaces = os.networkInterfaces();
    const availableAddresses = Object.entries(networkInterfaces);
    for (const [ifaceName, ifaces] of availableAddresses) {
      if (ifaces && ifaces.length > 0) {
        this.log.debug(`Network interface: ${CYAN}${ifaceName}${db}:`);
        ifaces.forEach((iface) => {
          this.log.debug(
            `- ${CYAN}${iface.family}${db} address ${CYAN}${iface.address}${db} netmask ${CYAN}${iface.netmask}${db} mac ${CYAN}${iface.mac}${db} scopeid ${CYAN}${iface.scopeid}${db} ${iface.internal ? 'internal' : 'external'}`,
          );
        });
      }
    }
    this.log.debug(
      `Shelly platform v.${CYAN}${this.config.version}${db} interface ${CYAN}${this.shelly.interfaceName}${db} ipv4 ${CYAN}${this.shelly.ipv4Address}${db} ipv6 ${CYAN}${this.shelly.ipv6Address}${db}`,
    );

    // handle Shelly discovered event (emit from mDNS scanner)
    // oxlint-disable-next-line typescript/no-misused-promises
    this.shelly.on('discovered', async (discoveredDevice: DiscoveredDevice) => {
      if (discoveredDevice.port === 9000) {
        this.log.warn(
          `Shelly device ${hk}${discoveredDevice.id}${wr} host ${zb}${discoveredDevice.host}${wr} has been discovered on port ${discoveredDevice.port}. Unofficial Shelly firmware are not supported.`,
        );
        return;
      }
      if (discoveredDevice.id.startsWith('shellyspot2') || discoveredDevice.id.startsWith('shellypresence') || discoveredDevice.id.startsWith('shellysense')) {
        this.log.info(`Shelly device ${hk}${discoveredDevice.id}${wr} host ${zb}${discoveredDevice.host}${wr} is not supported.`);
        return;
      }
      if (this.discoveredDevices.has(discoveredDevice.id)) {
        const stored = this.storedDevices.get(discoveredDevice.id);
        if (stored?.host === discoveredDevice.host && (stored.port ?? 80) === discoveredDevice.port) {
          this.log.info(`Shelly device ${hk}${discoveredDevice.id}${nf} host ${zb}${discoveredDevice.host}${nf} already discovered`);
        } else {
          this.log.warn(`Shelly device ${hk}${discoveredDevice.id}${wr} host ${zb}${discoveredDevice.host}${wr} has been discovered with a different host or port.`);
          this.log.warn(`Setting the new address for shelly device ${hk}${discoveredDevice.id}${wr} from ${zb}${stored?.host}${wr} to ${zb}${discoveredDevice.host}${wr}...`);
          this.discoveredDevices.set(discoveredDevice.id, discoveredDevice);
          this.storedDevices.set(discoveredDevice.id, discoveredDevice);
          this.changedDevices.set(discoveredDevice.id, discoveredDevice.id);
          await this.saveStoredDevices();
          if (this.bridgedDevices.has(discoveredDevice.id)) {
            // oxlint-disable-next-line typescript/non-nullable-type-assertion-style
            const bridgedDevice = this.bridgedDevices.get(discoveredDevice.id) as MatterbridgeEndpoint;
            bridgedDevice.configUrl = `${discoveredDevice.port === 443 ? 'https' : 'http'}://${discoveredDevice.host}:${discoveredDevice.port}`;
          }
          if (this.shelly.hasDevice(discoveredDevice.id)) {
            // oxlint-disable-next-line typescript/non-nullable-type-assertion-style
            const device = this.shelly.getDevice(discoveredDevice.id) as ShellyDevice;
            device.host = discoveredDevice.host;
            device.port = discoveredDevice.port;
            if (device.gen === 1) {
              void this.shelly.coapServer.registerDevice(device.host, device.id, true); // No await do it in the background
            } else {
              device.wsClient?.stop();
              device.wsClient?.setHost(device.host, device.port);
              device.wsClient?.start();
            }
            device.log.warn(`Shelly device ${hk}${discoveredDevice.id}${wr} host ${zb}${discoveredDevice.host}${wr} updated`);
          } else {
            await this.addDevice(discoveredDevice.id, discoveredDevice.host, discoveredDevice.port);
          }
        }
      } else {
        this.discoveredDevices.set(discoveredDevice.id, discoveredDevice);
        this.storedDevices.set(discoveredDevice.id, discoveredDevice);
        await this.saveStoredDevices();
        if (discoveredDevice.gen === 1) void this.shelly.coapServer.registerDevice(discoveredDevice.host, discoveredDevice.id, false); // No await do it in the background
        await this.addDevice(discoveredDevice.id, discoveredDevice.host, discoveredDevice.port);
      }
      // Mark the device as seen
      if (this.shelly.hasDevice(discoveredDevice.id)) {
        const device = this.shelly.getDevice(discoveredDevice.id);
        if (device) device.lastseen = Date.now();
      }
      // On the first run or after if expertMode is false, add the devices with only inputs to the inputMomentaryList
      if (
        (this.firstRun || !config.expertMode) &&
        (discoveredDevice.id.includes('shellybutton1') ||
          discoveredDevice.id.includes('shellyix3') ||
          discoveredDevice.id.includes('shellyplusi4') ||
          discoveredDevice.id.includes('shellyi4g3'))
      ) {
        if (!config.inputMomentaryList) config.inputMomentaryList = [];
        if (!config.inputMomentaryList.includes(discoveredDevice.id)) {
          config.inputMomentaryList.push(discoveredDevice.id);
          this.log.info(`Shelly device ${hk}${discoveredDevice.id}${nf} host ${zb}${discoveredDevice.host}${nf} added to inputMomentaryList`);
        }
        this.saveConfig(this.config);
      }
    });

    // handle Shelly add event
    // oxlint-disable-next-line typescript/no-misused-promises
    this.shelly.on('add', async (device: ShellyDevice) => {
      device.log.info(`Shelly added ${idn}${device.name}${rs} device id ${hk}${device.id}${rs}${nf} host ${zb}${device.host}${nf}`);
      device.log.info(`- gen: ${CYAN}${device.gen}${nf}`);
      device.log.info(`- mac: ${CYAN}${device.mac}${nf}`);
      device.log.info(`- model: ${CYAN}${device.model}${nf}`);
      device.log.info(`- firmware: ${CYAN}${device.firmware}${nf}`);
      if (device.profile) device.log.info(`- profile: ${CYAN}${device.profile}${nf}`);
      if (device.sleepMode) device.log.info(`- sleep: ${CYAN}${device.sleepMode}${nf}`);
      device.log.info('- components:');
      for (const [key, component] of device) {
        device.log.info(`  - ${CYAN}${key}${nf} (${GREEN}${component.name}${nf})`);
      }
      if (config.debug) device.logDevice();

      // Validate the device data
      if (
        !isValidString(device.name, 1) ||
        !isValidString(device.id, 1) ||
        !isValidString(device.host, 1) ||
        !isValidNumber(device.gen, 1, 4) ||
        !isValidString(device.mac, 1) ||
        !isValidString(device.model, 1) ||
        !isValidString(device.firmware, 1) ||
        !isValidNumber(device.getComponentNames().length, 1)
      ) {
        this.log.error(`Shelly device ${hk}${device.id}${er} host ${zb}${device.host}${er} is not valid. Please put it in the blackList and open an issue.`);
        return;
      }

      // Scan the device for paired BLU devices
      if (config.enableBleDiscover) {
        if (device.bthomeDevices.size && device.bthomeSensors.size) {
          this.log.info(`Shelly device ${hk}${device.id}${nf} host ${zb}${device.host}${nf} is a ble gateway. Adding paired BLU devices...`);
          this.gatewayDevices.set(device.id, device.id);

          // Register the BLU devices
          for (const [, bthomeDevice] of device.bthomeDevices) {
            // Set the device in the selectDevice map for the frontend device selection
            this.setSelectDevice(bthomeDevice.addr, bthomeDevice.name, `${device.port === 443 ? 'https' : 'http'}://${device.host}:${device.port}`, 'ble');
            if (!this.validateDevice([bthomeDevice.addr, bthomeDevice.name])) continue;
            await this.addBluDevice(device, bthomeDevice);
          }

          // BLU observer bthome device updates
          device.on('bthomedevice_update', (addr: string, rssi: number, packet_id: number, last_updated_ts: number) => {
            if (!isValidString(addr, 11) || !isValidNumber(rssi, -100, 0) || !isValidNumber(packet_id, 0) || !isValidNumber(last_updated_ts)) return;
            const blu = this.bluBridgedDevices.get(addr);
            const bthomeDevice = device.bthomeDevices.get(addr);
            if (bthomeDevice && !this.validateDevice([bthomeDevice.addr, bthomeDevice.name], false)) return;
            if (!blu || !bthomeDevice) {
              this.log.error(`Shelly device ${hk}${device.id}${er} host ${zb}${device.host}${er} sent an unknown BLU device address ${CYAN}${addr}${er}`);
              return;
            }
            blu.log.info(
              `${idn}BLU${rs}${db} observer device update message for BLU device ${idn}${blu.deviceName ?? addr}${rs}${db}: rssi ${YELLOW}${rssi}${db} packet_id ${YELLOW}${packet_id}${db} last_updated ${YELLOW}${device.getLocalTimeFromLastUpdated(last_updated_ts)}${db}`,
            );
          });

          // BLU observer bthome sensor updates
          device.on('bthomesensor_update', (addr: string, sensorName: string, sensorIndex: number, value: ShellyDataType) => {
            if (!isValidString(addr, 11) || !isValidString(sensorName, 6) || !isValidNumber(sensorIndex, 0, 3)) return;
            const blu = this.bluBridgedDevices.get(addr);
            const bthomeDevice = device.bthomeDevices.get(addr);
            if (bthomeDevice && !this.validateDevice([bthomeDevice.addr, bthomeDevice.name], false)) return;
            if (!blu || !bthomeDevice) {
              this.log.error(`Shelly device ${hk}${device.id}${er} host ${zb}${device.host}${er} sent an unknown BLU device address ${CYAN}${addr}${er}`);
              return;
            }
            blu.log.info(
              // oxlint-disable-next-line typescript/no-base-to-string typescript/restrict-template-expressions
              `${idn}BLU${rs}${db} observer sensor update message for BLU device ${idn}${blu.deviceName ?? addr}${rs}${db}: sensor ${YELLOW}${sensorName}${db} index ${YELLOW}${sensorIndex}${db} value ${YELLOW}${value}${db}`,
            );
            if (blu && sensorName === 'Battery' && isValidNumber(value, 0, 100)) {
              void blu.setAttribute(PowerSource.id, 'batPercentRemaining', value * 2, blu.log);
              if (value < 10) void blu.setAttribute(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Critical, blu.log);
              else if (value < 20) void blu.setAttribute(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Warning, blu.log);
              else void blu.setAttribute(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Ok, blu.log);
            }
            if (blu && sensorName === 'Temperature' && isValidNumber(value, -100, 100)) {
              if (bthomeDevice.model === 'Shelly BLU Trv' && sensorIndex === 0) void blu.setAttribute(Thermostat.id, 'occupiedHeatingSetpoint', value * 100, blu.log);
              else if (bthomeDevice.model === 'Shelly BLU Trv' && sensorIndex === 1) void blu.setAttribute(Thermostat.id, 'localTemperature', value * 100, blu.log);
              else {
                const child = blu.getChildEndpointById('Temperature');
                void child?.setAttribute(TemperatureMeasurement.id, 'measuredValue', value * 100, blu.log);
              }
            }
            if (blu && sensorName === 'Humidity' && isValidNumber(value, 0, 100)) {
              const child = blu.getChildEndpointById('Humidity');
              void child?.setAttribute(RelativeHumidityMeasurement.id, 'measuredValue', value * 100, blu.log);
            }
            if (blu && sensorName === 'Illuminance' && isValidNumber(value, 0, 10000) && this.validateEntity(bthomeDevice.addr, 'Illuminance')) {
              const child = blu.getChildEndpointById('Illuminance');
              void child?.setAttribute(IlluminanceMeasurement.id, 'measuredValue', luxToMatter(value), blu.log);
            }
            if (blu && sensorName === 'Motion' && isValidBoolean(value)) {
              const child = blu.getChildEndpointById('Motion');
              void child?.setAttribute(OccupancySensing.id, 'occupancy', { occupied: value }, blu.log);
            }
            if (blu && sensorName === 'Contact' && isValidBoolean(value)) {
              const child = blu.getChildEndpointById('Contact');
              void child?.setAttribute(BooleanState.id, 'stateValue', !value, blu.log);
            }
          });

          // BLU observer bthome events
          device.on('bthome_event', (event: ShellyEvent) => {
            if (!isValidObject(event)) return;
            device.log.info(`${idn}BLU${rs}${db} observer home event message: ${debugStringify(event)}${db}`);
            if (event.event === 'device_discovered') {
              this.changedDevices.set(device.id, device.id);
              device.log.notice(`Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} discovered a new BLU device`);
            }
            if (event.event === 'discovery_done') {
              this.changedDevices.set(device.id, device.id);
              device.log.notice(`Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} discovery done`);
            }
            if (event.event === 'associations_done') {
              this.changedDevices.set(device.id, device.id);
              device.log.notice(`Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} paired a new BLU device`);
            }
          });

          // BLU observer bthome device events
          device.on('bthomedevice_event', (addr: string, event: ShellyEvent) => {
            if (!isValidString(addr, 11) || !isValidObject(event, 3)) return;
            const blu = this.bluBridgedDevices.get(addr);
            const bthomeDevice = device.bthomeDevices.get(addr);
            if (bthomeDevice && !this.validateDevice([bthomeDevice.addr, bthomeDevice.name], false)) return;
            if (!blu || !bthomeDevice) {
              this.log.error(`Shelly device ${hk}${device.id}${er} host ${zb}${device.host}${er} sent an unknown BLU device address ${CYAN}${addr}${er}`);
              return;
            }
            blu.log.info(`${idn}BLU${rs}${db} observer device event message for BLU device ${idn}${blu?.deviceName ?? addr}${rs}${db}: event ${debugStringify(event)}${db}`);
            if (event.event === 'ota_begin') {
              this.changedDevices.set(device.id, device.id);
              device.log.notice(`Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} is starting OTA`);
            }
            if (event.event === 'ota_progress') {
              device.log.notice(`Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} OTA is progressing`);
            }
            if (event.event === 'ota_success') {
              this.changedDevices.set(device.id, device.id);
              device.log.notice(`Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} finished succesfully OTA`);
            }
            if (event.event === 'config_changed') {
              this.changedDevices.set(device.id, device.id);
              device.log.notice(`Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} changed BTHome device configuration`);
              device
                .fetchUpdate()
                .then(() => {
                  device.updateBTHomeComponents();
                  void device.saveDevicePayloads(this.shelly.dataPath);
                  return;
                })
                .catch((error: unknown) => {
                  device.log.error(
                    `Shelly device ${idn}${device.name}${rs}${er} id ${hk}${device.id}${er} host ${zb}${device.host}${er} failed to fetch update: ${CYAN}${getErrorMessage(error)}${er}`,
                  );
                });
            }
            if (['single_push', 'double_push', 'long_push'].includes(event.event)) {
              let buttonEndpoint: MatterbridgeEndpoint | undefined;
              if (bthomeDevice.model === 'Shelly BLU RC Button 4' || bthomeDevice.model === 'Shelly BLU RC Button 4 ZB') {
                buttonEndpoint = blu.getChildEndpointById('Button' + event.idx);
              } else if (bthomeDevice.model === 'Shelly BLU Wall Switch 4' || bthomeDevice.model === 'Shelly BLU Wall Switch 4 ZB') {
                buttonEndpoint = blu.getChildEndpointById('Button' + event.idx);
              } else if (bthomeDevice.model === 'Shelly BLU Button1' || bthomeDevice.model === 'Shelly BLU Button Tough 1 ZB') {
                buttonEndpoint = blu;
              } else {
                buttonEndpoint = blu.getChildEndpointById('Button');
              }
              if (!buttonEndpoint) {
                if (
                  [
                    'Shelly BLU Button1',
                    'Shelly BLU Button Tough 1 ZB',
                    'Shelly BLU RC Button 4',
                    'Shelly BLU RC Button 4 ZB',
                    'Shelly BLU Wall Switch 4',
                    'Shelly BLU Wall Switch 4 ZB',
                  ].includes(bthomeDevice.model)
                )
                  blu.log.warn(`Shelly device ${idn}${blu?.deviceName ?? addr}${rs}${wr} child endpoint for button not found`);
                return;
              }
              if (event.event === 'single_push') {
                void buttonEndpoint?.triggerSwitchEvent('Single', blu.log);
              } else if (event.event === 'double_push') {
                void buttonEndpoint?.triggerSwitchEvent('Double', blu.log);
              } else if (event.event === 'long_push') {
                void buttonEndpoint?.triggerSwitchEvent('Long', blu.log);
              }
            }
          });

          // BLU observer bthome sensor events
          device.on('bthomesensor_event', (addr: string, sensorName: string, sensorIndex: number, event: ShellyEvent) => {
            if (!isValidString(addr, 11) || !isValidString(sensorName, 6) || !isValidNumber(sensorIndex, 0, 3) || !isValidObject(event, 3)) return;
            const blu = this.bluBridgedDevices.get(addr);
            const bthomeDevice = device.bthomeDevices.get(addr);
            if (bthomeDevice && !this.validateDevice([bthomeDevice.addr, bthomeDevice.name], false)) return;
            if (!blu || !bthomeDevice) {
              this.log.error(`Shelly device ${hk}${device.id}${er} host ${zb}${device.host}${er} sent an unknown BLU device address ${CYAN}${addr}${er}`);
              return;
            }
            blu.log.info(
              `${idn}BLU${rs}${db} observer sensor event message for BLU device ${idn}${blu?.deviceName ?? addr}${rs}${db}: sensor ${YELLOW}${sensorName}${db} index ${YELLOW}${sensorIndex}${db} event ${debugStringify(event)}${db}`,
            );
            let buttonEndpoint: MatterbridgeEndpoint | undefined;
            if (bthomeDevice.model === 'Shelly BLU RC Button 4' || bthomeDevice.model === 'Shelly BLU RC Button 4 ZB') {
              buttonEndpoint = blu.getChildEndpointById('Button' + sensorIndex);
            } else if (bthomeDevice.model === 'Shelly BLU Wall Switch 4' || bthomeDevice.model === 'Shelly BLU Wall Switch 4 ZB') {
              buttonEndpoint = blu.getChildEndpointById('Button' + sensorIndex);
            } else if (bthomeDevice.model === 'Shelly BLU Button1' || bthomeDevice.model === 'Shelly BLU Button Tough 1 ZB') {
              buttonEndpoint = blu;
            } else {
              buttonEndpoint = blu.getChildEndpointById('Button');
            }
            if (!buttonEndpoint) {
              if (
                [
                  'Shelly BLU Button1',
                  'Shelly BLU Button Tough 1 ZB',
                  'Shelly BLU RC Button 4',
                  'Shelly BLU RC Button 4 ZB',
                  'Shelly BLU Wall Switch 4',
                  'Shelly BLU Wall Switch 4 ZB',
                ].includes(bthomeDevice.model)
              )
                blu.log.warn(`Shelly device ${idn}${blu?.deviceName ?? addr}${rs}${wr} child endpoint for button not found`);
              return;
            }
            if (sensorName === 'Button' /* && isValidString(event, 9) && this.validateEntity(bthomeDevice.addr, 'Button')*/) {
              if (event.event === 'single_push') {
                void buttonEndpoint?.triggerSwitchEvent('Single', blu.log);
              } else if (event.event === 'double_push') {
                void buttonEndpoint?.triggerSwitchEvent('Double', blu.log);
              } else if (event.event === 'long_push') {
                void buttonEndpoint?.triggerSwitchEvent('Long', blu.log);
              }
            }
          });
        } else {
          this.gatewayDevices.delete(device.id);
        }
      } // End of scan the device for paired BLU devices

      // Validate the device again to check if the device is a BLU gateway that has been added only to discover BLU devices
      if (!this.validateDevice([device.id, device.mac, device.name])) return;

      // Create a new Matterbridge device
      const deviceTypes: AtLeastOne<DeviceTypeDefinition> = [bridgedNode];
      const batteryComponent = device.getComponent('battery');
      const devicepowerComponent = device.getComponent('devicepower:0');
      let powerSourceTagList: Semtag[] | undefined;
      if (this.validateEntity(device.id, 'PowerSource')) {
        deviceTypes.push(powerSource);
        // Tag the PowerSource cluster with the Matter PowerSource namespace (Grid for wired, Battery for battery powered)
        if (batteryComponent) {
          powerSourceTagList = [getSemtag(PowerSourceTag.Battery)];
        } else if (devicepowerComponent) {
          if (devicepowerComponent.hasProperty('battery') && isValidObject(devicepowerComponent.getValue('battery'), 2)) {
            powerSourceTagList = [getSemtag(PowerSourceTag.Battery)];
          } else {
            // No battery reported: the device has no power source other than the grid (e.g. shellywalldisplay), regardless of the transient external.present value
            powerSourceTagList = [getSemtag(PowerSourceTag.Grid)];
          }
        } else {
          powerSourceTagList = [getSemtag(PowerSourceTag.Grid)];
        }
      }
      const mbDevice = new MatterbridgeEndpoint(deviceTypes, { id: device.name, tagList: powerSourceTagList }, config.debug);
      mbDevice.configUrl = `${device.port === 443 ? 'https' : 'http'}://${device.host}:${device.port}`;
      mbDevice.log.logName = device.name;
      mbDevice.createDefaultBridgedDeviceBasicInformationClusterServer(
        device.name,
        device.id + (this.postfix ? '-' + this.postfix : ''),
        0xfff1,
        'Shelly',
        device.model,
        1,
        device.firmware,
        1,
        device.firmwareBuild || '1.0.0',
        undefined,
        undefined,
        undefined,
        // Home Assistant ignores ha_entitylabel without an allowlisted vendor/product pair; 0xfff1/0x8000 enables it.
        // This is a compatibility workaround: Matter 1.6.1 Core section 9.13.5.1 forbids ProductID for bridged non-Matter devices.
        0x8000,
      );
      // Set the device in the selectDevice map for the frontend device selection
      this.setSelectDevice(device.id, device.name, `${device.port === 443 ? 'https' : 'http'}://${device.host}:${device.port}`, 'wifi', []); // We clear the entities!

      // Set the powerSource cluster
      if (this.validateEntity(device.id, 'PowerSource')) {
        if (batteryComponent) {
          let level = batteryComponent.hasProperty('level') ? batteryComponent.getValue('level') : undefined;
          level = isValidNumber(level, 0, 100) ? level : undefined;
          let status = PowerSource.BatChargeLevel.Ok;
          if (level !== undefined && level < 10) status = PowerSource.BatChargeLevel.Critical;
          else if (level !== undefined && level < 20) status = PowerSource.BatChargeLevel.Warning;
          let voltage = batteryComponent.hasProperty('voltage') ? batteryComponent.getValue('voltage') : undefined;
          voltage = isValidNumber(voltage, 0, 12) ? Math.round(voltage * 1000) : undefined;
          if (batteryComponent.hasProperty('charging')) {
            mbDevice.createDefaultPowerSourceRechargeableBatteryClusterServer(level, status, voltage);
          } else {
            mbDevice.createDefaultPowerSourceReplaceableBatteryClusterServer(level, status, voltage);
          }
          batteryComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
            shellyUpdateHandler(this, mbDevice, device, component, property, value, 'PowerSource');
          });
        } else if (devicepowerComponent) {
          if (devicepowerComponent.hasProperty('battery') && isValidObject(devicepowerComponent.getValue('battery'), 2)) {
            const battery = devicepowerComponent.getValue('battery') as { V: number; percent: number };
            if (isValidNumber(battery.V, 0, 12) && isValidNumber(battery.percent, 0, 100)) {
              mbDevice.createDefaultPowerSourceReplaceableBatteryClusterServer(battery.percent, this.batteryOf(device).status, battery.V * 1000);
            }
          } else {
            // No battery reported: the device has no power source other than the grid (e.g. shellywalldisplay), regardless of the transient external.present value
            mbDevice.createDefaultPowerSourceWiredClusterServer();
          }
          devicepowerComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
            shellyUpdateHandler(this, mbDevice, device, component, property, value, 'PowerSource');
          });
        } else {
          mbDevice.createDefaultPowerSourceWiredClusterServer();
        }
      }

      // Set the composed name at gui
      const names = device.getComponentNames();
      if (names.includes('Light') || names.includes('Rgb')) {
        void mbDevice.addFixedLabel('composed', 'Light');
      } else if (names.includes('Switch') || names.includes('Relay')) {
        void mbDevice.addFixedLabel('composed', 'Switch');
      } else if (names.includes('Cover') || names.includes('Roller')) {
        void mbDevice.addFixedLabel('composed', 'Cover');
      } else if (names.includes('PowerMeter')) {
        void mbDevice.addFixedLabel('composed', 'PowerMeter');
      } else if (names.includes('Input')) {
        void mbDevice.addFixedLabel('composed', 'Input');
      } else if (names.includes('Blugw')) {
        void mbDevice.addFixedLabel('composed', 'BLU Gateway');
      } else {
        void mbDevice.addFixedLabel('composed', 'Sensor');
      }

      // Scan the device components
      for (const [key, component] of device) {
        // Set selectDevice entities for the device. The setSelectDevice has already been added in addDevice.
        if (!['ble', 'cloud', 'coiot', 'matter', 'zigbee', 'mqtt', 'sys', 'sntp', 'wifi_ap', 'wifi_sta', 'wifi_sta1', 'ws', 'eth'].includes(component.id)) {
          this.setSelectDeviceEntity(device.id, component.name, 'All the device ' + component.name + ' components', 'component');
          this.setSelectDeviceEntity(device.id, component.id, 'Device ' + component.id + ' component', 'component');
        }

        // Validate the component against the component black list
        if (!this.validateEntity(device.id, component.name)) continue;
        if (!this.validateEntity(device.id, key)) continue;

        if (component.name === 'Ble') {
          // Add event handler from Shelly
          component.on('event', (component: string, event: string, data: ShellyEvent) => {
            this.log.debug(`Received event ${CYAN}${event}${db} from component ${CYAN}${component}${db}: ${debugStringify(data)}`);
          });
        } else if (component.name === 'Sys') {
          // Add update handler from Shelly
          component.on('update', (component: string, property: string, value: ShellyDataType) => {
            device.log.debug(
              `Received update component ${CYAN}${component}${db} property ${CYAN}${property}${db}: ${isValidObject(value) || isValidArray(value) ? debugStringify(value) : value}`,
            );
            if (property === 'cfg_rev') {
              if (!device.sleepMode) this.changedDevices.set(device.id, device.id);
              if (!device.id.startsWith('shellyblugwg3') && !device.id.startsWith('shellycolorbulb')) {
                // Special case for BLU Gateway Gen 3 TRV that sends cfg_rev when the temperature is changed
                // and for color bulb that sends cfg_rev when the color mode is changed
                device.log.notice(
                  // oxlint-disable-next-line typescript/no-base-to-string typescript/restrict-template-expressions
                  `Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} sent config changed rev: ${CYAN}${value}${nt}`,
                );
                device.log.notice(`If the configuration on shelly device ${idn}${device.name}${rs}${nt} has changed, please restart matterbridge for the change to take effect.`);
              }
            }
          });
          // Add event handler from Shelly
          component.on('event', (component: string, event: string, data: ShellyEvent) => {
            device.log.debug(`Received event ${CYAN}${event}${db} from component ${CYAN}${component}${db}: ${debugStringify(data)}`);
            // component_added is triggered by a gateway when a component is added
            if (event === 'component_added') {
              if (!device.sleepMode) this.changedDevices.set(device.id, device.id);
              device.log.notice(
                `Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} added a component: ${CYAN}${data.target}${nt}.`,
              );
              device.log.notice(`Please restart matterbridge for the change to take effect.`);
              this.wssSendRestartRequired();
            }
            // component_removed is triggered by a gateway when a component is removed
            if (event === 'component_removed') {
              if (!device.sleepMode) this.changedDevices.set(device.id, device.id);
              device.log.notice(
                `Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} removed a component: ${CYAN}${data.target}${nt}.`,
              );
              device.log.notice(`Please restart matterbridge for the change to take effect.`);
              this.wssSendRestartRequired();
            }
            // scheduled_restart is for restart and for reset
            if (event === 'scheduled_restart') {
              if (!device.sleepMode) this.changedDevices.set(device.id, device.id);
              device.log.notice(
                `Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} is restarting in ${CYAN}${data.time_ms}${nt} ms`,
              );
              device.log.notice(`If the configuration on shelly device ${idn}${device.name}${rs}${nt} has changed, please restart matterbridge for the change to take effect.`);
            }
            if (event === 'config_changed') {
              if (!device.sleepMode) this.changedDevices.set(device.id, device.id);
              device.log.notice(
                `Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} sent config changed rev: ${CYAN}${data.cfg_rev}${nt}`,
              );
              device.log.notice(`If the configuration on shelly device ${idn}${device.name}${rs}${nt} has changed, please restart matterbridge for the change to take effect.`);
            }
            if (event === 'ota_begin') {
              if (!device.sleepMode) this.changedDevices.set(device.id, device.id);
              device.log.notice(`Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} is starting OTA`);
            }
            if (event === 'ota_progress') {
              device.log.notice(
                `Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} OTA is progressing: ${CYAN}${data.progress_percent}${nt}%`,
              );
            }
            if (event === 'ota_success') {
              if (!device.sleepMode) this.changedDevices.set(device.id, device.id);
              device.log.notice(`Shelly device ${idn}${device.name}${rs}${nt} id ${hk}${device.id}${nt} host ${zb}${device.host}${nt} finished succesfully OTA`);
              device.log.notice(`The firmware on shelly device ${idn}${device.name}${rs}${nt} has changed, please restart matterbridge for the change to take effect.`);
            }
            if (event === 'sleep') {
              device.log.info(`Shelly device ${idn}${device.name}${rs}${nf} id ${hk}${device.id}${nf} host ${zb}${device.host}${nf} is sleeping`);
            }
          });
        } else if (isLightComponent(component)) {
          // Set the device type and clusters based on the light component properties
          let deviceType = onOffLight;
          if (component.hasProperty('brightness')) {
            deviceType = dimmableLight;
          }
          if ((component.hasProperty('temp') && device.profile !== 'color') || component.hasProperty('ct')) {
            deviceType = colorTemperatureLight;
          }
          if ((component.hasProperty('red') && component.hasProperty('green') && component.hasProperty('blue') && device.profile !== 'white') || component.hasProperty('rgb')) {
            deviceType = extendedColorLight;
          }
          const tagList = this.addTagList(component);
          if (tagList)
            this.log.debug(`***Shelly device ${idn}${device.name}${rs}${nf} id ${hk}${device.id}${nf} host ${zb}${device.host}${nf} added tagList: ${debugStringify(tagList)}`);
          const child = mbDevice.addChildDeviceType(
            key,
            this.hasElectricalMeasurements(device, component) && this.validateEntity(device.id, 'PowerMeter') ? [deviceType, electricalSensor] : [deviceType],
            tagList ? { tagList } : undefined,
            config.debug,
          );
          child.log.logName = `${device.name} ${key}`;
          child.createDefaultIdentifyClusterServer();
          child.createDefaultGroupsClusterServer();
          child.createDefaultScenesManagementClusterServer();
          child.createDefaultOnOffClusterServer();
          if (deviceType.code === dimmableLight.code || deviceType.code === colorTemperatureLight.code || deviceType.code === extendedColorLight.code) {
            child.createDefaultLevelControlClusterServer();
          }
          if (deviceType.code === colorTemperatureLight.code || deviceType.code === extendedColorLight.code) {
            const range = component.hasProperty('ct') || component.hasProperty('temp') ? getShellyColorTemperatureRange(component) : undefined;
            const minMireds = range ? kelvinToMired(range[1]) : 147;
            const maxMireds = range ? kelvinToMired(range[0]) : 500;
            if (deviceType.code === colorTemperatureLight.code) {
              child.createCtColorControlClusterServer(maxMireds, minMireds, maxMireds);
            } else {
              child.createDefaultColorControlClusterServer(0, 0, 0, 0, maxMireds, minMireds, maxMireds);
            }
          }

          // Add the electrical measurementa cluster on the same endpoint
          this.addElectricalMeasurements(mbDevice, child, device, component);

          // Subscribe to the executed OnOff Matter commands: Toggle is covered by the 'on' and 'off' subscriptions, matter.js implements toggle() by delegating to on() or off()
          child.subscribeCommand(Identify, 'identify', ({ request }) => {
            shellyIdentifyCommandHandler(child, component, request);
          });
          child.subscribeCommand(OnOff, 'on', () => {
            shellyLightCommandHandler(child, component, 'On');
          });
          child.subscribeCommand(OnOff, 'off', () => {
            shellyLightCommandHandler(child, component, 'Off');
          });

          // Subscribe to the executed LevelControl Matter commands: moveToLevel, moveToLevelWithOnOff, moveWithOnOff, stepWithOnOff, etc.
          if (child.hasClusterServer(LevelControl)) {
            // Matter 1.6.1 Application Cluster § 1.6.4.1.3 and § 1.6.6.9.1: Matterbridge does not emit a moveToLevel that is not executed while off (ExecuteIfOff = 0)
            // Matter 1.6.1 Application Cluster § 1.6.7.1.1: the Level is clipped to MinLevel and MaxLevel, so the final CurrentLevel is sent
            child.subscribeCommand(LevelControl, 'moveToLevel', (data) => {
              shellyLightCommandHandler(child, component, 'Level', undefined, data.attributes.currentLevel);
            });
            // Matter 1.6.1 Application Cluster § 1.6.4.1.2: the 'with On/Off' variant turns the light on above MinLevel and off at MinLevel.
            // Matterbridge updates the OnOff attribute without emitting on() or off(), and a Shelly does not change its on/off state with the brightness alone, so On() or Off() is sent with the Level().
            child.subscribeCommand(LevelControl, 'moveToLevelWithOnOff', (data) => {
              shellyLightCommandHandler(child, component, 'Level', getFinalOnOff(data), data.attributes.currentLevel);
            });
            // Matter 1.6.1 Application Cluster § 1.6.7.2.3 and § 1.6.7.3.4: Matterbridge does not manage the transitions, so CurrentLevel goes at once to MaxLevel or MinLevel (move) or by StepSize (step): the final CurrentLevel is sent
            child.subscribeCommand(LevelControl, 'moveWithOnOff', (data) => {
              shellyLightCommandHandler(child, component, 'Level', getFinalOnOff(data), data.attributes.currentLevel);
            });
            child.subscribeCommand(LevelControl, 'stepWithOnOff', (data) => {
              shellyLightCommandHandler(child, component, 'Level', getFinalOnOff(data), data.attributes.currentLevel);
            });
            // Matter 1.6.1 Application Cluster § 1.6.4.1.2: move and step do not affect the OnOff attribute, so only the final CurrentLevel is sent. Matterbridge does not emit them when not executed while off (ExecuteIfOff = 0)
            child.subscribeCommand(LevelControl, 'move', (data) => {
              shellyLightCommandHandler(child, component, 'Level', undefined, data.attributes.currentLevel);
            });
            child.subscribeCommand(LevelControl, 'step', (data) => {
              shellyLightCommandHandler(child, component, 'Level', undefined, data.attributes.currentLevel);
            });
            // Matter 1.6.1 Application Cluster § 1.6.7.4.1: stop leaves CurrentLevel at its value, which is already final because Matterbridge does not manage the transitions: the current level is sent again.
            // Stop and StopWithOnOff are identical: the dependency on On/Off is determined by the command being stopped, so the OnOff state is unchanged and only the level is sent.
            // Matterbridge does not emit a stop that is not executed while off (ExecuteIfOff = 0). StopWithOnOff always executes (Matter 1.6.1 Application Cluster § 1.6.4.1.3).
            child.subscribeCommand(LevelControl, 'stop', (data) => {
              shellyLightCommandHandler(child, component, 'Level', undefined, data.attributes.currentLevel);
            });
            child.subscribeCommand(LevelControl, 'stopWithOnOff', (data) => {
              shellyLightCommandHandler(child, component, 'Level', undefined, data.attributes.currentLevel);
            });
          }

          // Subscribe to the executed ColorControl Matter commands: the color temperature, hue and saturation and xy commands, and stopMoveStep
          // A light without the ColorControl cluster would log a cluster not found error for each subscription
          if (child.hasClusterServer(ColorControl)) {
            // A color sent now replaces the color of a pending debounced moveToHue or moveToSaturation, which would otherwise overwrite it when its timeout fires
            const clearPendingColor = (): void => {
              if (device.colorCommandTimeout) clearTimeout(device.colorCommandTimeout);
              device.colorCommandTimeout = undefined;
            };
            // ColorTemperatureMireds is optional in the cluster typing (ColorTemperature feature): every color light created here has the feature
            const sendColorTemperature = (colorTemperatureMireds: number | undefined): void => {
              clearPendingColor();
              // v8 ignore next - the ColorTemperature feature is always present on the color lights
              if (colorTemperatureMireds === undefined) return;
              if (component.hasProperty('temp') || component.hasProperty('ct')) {
                shellyLightCommandHandler(child, component, 'ColorTemp', undefined, undefined, undefined, colorTemperatureMireds);
              } else {
                const rgb = kelvinToRGB(miredToKelvin(colorTemperatureMireds));
                shellyLightCommandHandler(child, component, 'ColorRGB', undefined, undefined, { r: rgb.r, g: rgb.g, b: rgb.b });
              }
            };
            // Matter 1.6.1 Application Cluster § 3.2.8.14: the ColorTemperatureMireds is clipped to the physical range, so the final ColorTemperatureMireds is sent.
            // Matterbridge does not emit the color commands that are not executed while off (ExecuteIfOff = 0).
            child.subscribeCommand(ColorControl, 'moveToColorTemperature', (data) => {
              sendColorTemperature(data.attributes.colorTemperatureMireds);
            });
            // Matter 1.6.1 Application Cluster § 3.2.8.21 and § 3.2.8.22: Matterbridge does not manage the transitions, so ColorTemperatureMireds goes at once
            // to the maximum or minimum mireds (move) or by StepSize (step): the final ColorTemperatureMireds is sent.
            // MoveMode Stop leaves ColorMode unchanged: the current color of the active color mode is sent again.
            child.subscribeCommand(ColorControl, 'moveColorTemperature', (data) => {
              if (data.request.moveMode === ColorControl.MoveMode.Stop) sendActiveColor(data.attributes);
              else sendColorTemperature(data.attributes.colorTemperatureMireds);
            });
            child.subscribeCommand(ColorControl, 'stepColorTemperature', (data) => {
              sendColorTemperature(data.attributes.colorTemperatureMireds);
            });
            // Subscribe to the executed ColorControl hue and saturation Matter commands: moveToHue, moveToSaturation, moveToHueAndSaturation, moveHue, moveSaturation, stepHue and stepSaturation
            // The color temperature lights have only the ColorTemperature feature: subscribing a missing command would log a command not found error
            const hasHs = child.hasAttributeServer(ColorControl, 'currentHue');
            // CurrentHue and CurrentSaturation are optional in the cluster typing (HueSaturation feature): they are always present when hasHs is true
            const sendColorHs = (currentHue: number | undefined, currentSaturation: number | undefined): void => {
              clearPendingColor();
              // v8 ignore next - the HueSaturation feature is checked with hasHs
              if (currentHue === undefined || currentSaturation === undefined) return;
              const rgb = matterHueSaturationToRgb(currentHue, currentSaturation);
              shellyLightCommandHandler(child, component, 'ColorRGB', undefined, undefined, { r: rgb.r, g: rgb.g, b: rgb.b });
            };
            // Some controllers (i.e. Apple Home) send moveToHue and moveToSaturation one after the other: the color is sent 500 ms after the last one,
            // with CurrentHue and CurrentSaturation read when the last command runs (the previous command is already committed).
            const sendColorHsDebounced = (command: string, currentHue: number | undefined, currentSaturation: number | undefined): void => {
              mbDevice.log.debug(`Sending command ${command} => Hue:${currentHue} Saturation:${currentSaturation}`);
              clearPendingColor();
              device.colorCommandTimeout = setTimeout(() => {
                sendColorHs(currentHue, currentSaturation);
              }, 500);
            };
            if (hasHs) {
              // Matter 1.6.1 Application Cluster § 3.2.8.4, § 3.2.8.7 and § 3.2.8.10: Matterbridge does not manage the transitions, so the final CurrentHue and CurrentSaturation are sent.
              child.subscribeCommand(ColorControl, 'moveToHue', (data) => {
                sendColorHsDebounced('moveToHue', data.attributes.currentHue, data.attributes.currentSaturation);
              });
              child.subscribeCommand(ColorControl, 'moveToSaturation', (data) => {
                sendColorHsDebounced('moveToSaturation', data.attributes.currentHue, data.attributes.currentSaturation);
              });
              child.subscribeCommand(ColorControl, 'moveToHueAndSaturation', (data) => {
                sendColorHs(data.attributes.currentHue, data.attributes.currentSaturation);
              });
              // Matter 1.6.1 Application Cluster § 3.2.8.8: Matterbridge moves CurrentSaturation at once to 254 (Up) or 0 (Down), the limit the move reaches.
              // MoveMode Stop leaves ColorMode unchanged: the current color of the active color mode is sent again.
              child.subscribeCommand(ColorControl, 'moveSaturation', (data) => {
                if (data.request.moveMode === ColorControl.MoveMode.Stop) sendActiveColor(data.attributes);
                else sendColorHs(data.attributes.currentHue, data.attributes.currentSaturation);
              });
              // Matter 1.6.1 Application Cluster § 3.2.8.5: MoveHue wraps around with no end point, so Matterbridge leaves CurrentHue unchanged:
              // nothing is sent to the Shelly and a move Up or Down only logs a warning. MoveMode Stop has nothing to stop.
              child.subscribeCommand(ColorControl, 'moveHue', (data) => {
                if (data.request.moveMode === ColorControl.MoveMode.Stop) return;
                mbDevice.log.warn(`Command moveHue is not supported: the hue moves continuously with no end point, so the color of ${component.id} is not changed`);
              });
              // Matter 1.6.1 Application Cluster § 3.2.8.6 and § 3.2.8.9: a step applies StepSize at once: the final CurrentHue and CurrentSaturation are sent.
              child.subscribeCommand(ColorControl, 'stepHue', (data) => {
                sendColorHs(data.attributes.currentHue, data.attributes.currentSaturation);
              });
              child.subscribeCommand(ColorControl, 'stepSaturation', (data) => {
                sendColorHs(data.attributes.currentHue, data.attributes.currentSaturation);
              });
            }

            // Subscribe to the executed ColorControl xy Matter commands: moveToColor, moveColor and stepColor
            // The Shelly color update (rgb or red, green and blue) sets the hue and saturation mode again, since most controllers (i.e. Apple Home) do not support xy:
            // a following stepColor or moveColor starts from CurrentX and CurrentY converted from the hue and saturation, so the result can drift from the expected xy value.
            const hasXy = child.hasAttributeServer(ColorControl, 'currentX');
            // CurrentX and CurrentY are optional in the cluster typing (Xy feature): they are always present when hasXy is true
            const sendColorXy = (currentX: number | undefined, currentY: number | undefined): void => {
              clearPendingColor();
              // v8 ignore next - the Xy feature is checked with hasXy
              if (currentX === undefined || currentY === undefined) return;
              const rgb = xyColorToRgbColor(currentX / 65536, currentY / 65536);
              shellyLightCommandHandler(child, component, 'ColorRGB', undefined, undefined, { r: rgb.r, g: rgb.g, b: rgb.b });
            };
            // Sends the current color of the active color mode: the attributes of the other modes can be stale (i.e. CurrentX and CurrentY after a Shelly color update)
            const sendActiveColor = (attributes: {
              colorMode: ColorControl.ColorMode;
              colorTemperatureMireds?: number;
              currentHue?: number;
              currentSaturation?: number;
              currentX?: number;
              currentY?: number;
            }): void => {
              if (attributes.colorMode === ColorControl.ColorMode.ColorTemperatureMireds) sendColorTemperature(attributes.colorTemperatureMireds);
              else if (attributes.colorMode === ColorControl.ColorMode.CurrentXAndCurrentY) sendColorXy(attributes.currentX, attributes.currentY);
              else sendColorHs(attributes.currentHue, attributes.currentSaturation);
            };
            if (hasXy) {
              // Matter 1.6.1 Application Cluster § 3.2.8.11: the final CurrentX and CurrentY are sent.
              child.subscribeCommand(ColorControl, 'moveToColor', (data) => {
                sendColorXy(data.attributes.currentX, data.attributes.currentY);
              });
              // Matter 1.6.1 Application Cluster § 3.2.8.12.4: Matterbridge moves each axis with a nonzero rate at once to its limit, 65279 (positive) or 0 (negative),
              // the end point the move reaches: the final CurrentX and CurrentY are sent. Both rates at zero only stop the movement and leave ColorMode unchanged:
              // the current color of the active color mode is sent again.
              child.subscribeCommand(ColorControl, 'moveColor', (data) => {
                sendActiveColor(data.attributes);
              });
              // Matter 1.6.1 Application Cluster § 3.2.8.13: Matterbridge does not manage the transitions, so a step applies StepX and StepY at once: the final CurrentX and CurrentY are sent.
              child.subscribeCommand(ColorControl, 'stepColor', (data) => {
                sendColorXy(data.attributes.currentX, data.attributes.currentY);
              });
            }

            // Matter 1.6.1 Application Cluster § 3.2.8.20: stopMoveStep leaves the attributes at their value, which is already final because Matterbridge does not manage the transitions.
            // The current color of the active color mode is sent again.
            child.subscribeCommand(ColorControl, 'stopMoveStep', (data) => {
              sendActiveColor(data.attributes);
            });
          }

          // Add event handler from Shelly
          component.on('update', (component: string, property: string, value: ShellyDataType) => {
            shellyUpdateHandler(this, mbDevice, device, component, property, value);
          });
        } else if (isSwitchComponent(component) && device.profile !== 'cover') {
          let deviceType = onOffPlugInUnit;
          if (config.switchList?.includes(device.id)) deviceType = onOffLightSwitch;
          if (config.lightList?.includes(device.id)) deviceType = onOffLight;

          const tagList = this.addTagList(component);
          const child = mbDevice.addChildDeviceType(
            key,
            this.hasElectricalMeasurements(device, component) && this.validateEntity(device.id, 'PowerMeter') ? [deviceType, electricalSensor] : [deviceType],
            tagList ? { tagList } : undefined,
            config.debug,
          );
          child.log.logName = `${device.name} ${key}`;
          child.createDefaultIdentifyClusterServer();
          child.createDefaultGroupsClusterServer();
          child.createDefaultScenesManagementClusterServer();
          child.createDefaultOnOffClusterServer();

          // Add the electrical measurementa cluster on the same endpoint
          this.addElectricalMeasurements(mbDevice, child, device, component);

          // Subscribe to the executed commands: Toggle is covered by the 'on' and 'off' subscriptions, matter.js implements toggle() by delegating to on() or off()
          child.subscribeCommand(Identify, 'identify', ({ request }) => {
            shellyIdentifyCommandHandler(child, component, request);
          });
          child.subscribeCommand(OnOff, 'on', () => {
            shellySwitchCommandHandler(child, component, 'On');
          });
          child.subscribeCommand(OnOff, 'off', () => {
            shellySwitchCommandHandler(child, component, 'Off');
          });

          // Add event handler
          component.on('update', (component: string, property: string, value: ShellyDataType) => {
            shellyUpdateHandler(this, mbDevice, device, component, property, value);
          });
        } else if (isCoverComponent(component) && device.profile !== 'switch') {
          const tagList = this.addTagList(component);
          const child = mbDevice.addChildDeviceType(
            key,
            this.hasElectricalMeasurements(device, component) && this.validateEntity(device.id, 'PowerMeter') ? [windowCovering, electricalSensor] : [windowCovering],
            tagList ? { tagList } : undefined,
            config.debug,
          );
          child.log.logName = `${device.name} ${key}`;
          child.createDefaultIdentifyClusterServer();
          // Gen 2+ covers with slat control enabled (e.g. venetian blinds) report the slat_pos property: expose the tilt feature too
          const hasSlats = component.hasProperty('slat_pos');
          if (hasSlats) {
            child.createDefaultLiftTiltWindowCoveringClusterServer();
          } else {
            child.createDefaultWindowCoveringClusterServer();
          }

          // Add the electrical measurementa cluster on the same endpoint
          this.addElectricalMeasurements(mbDevice, child, device, component);

          // Subscribe to the executed commands
          child.subscribeCommand(Identify, 'identify', ({ request }) => {
            shellyIdentifyCommandHandler(child, component, request);
          });

          // Add command handlers
          child.addCommandHandler('upOrOpen', ({ attributes }) => {
            // child.setAttribute(WindowCovering.id, 'targetPositionLiftPercent100ths', 0, child.log);
            attributes.currentPositionLiftPercent100ths = 0;
            shellyCoverCommandHandler(child, component, 'Open', 0);
          });
          child.addCommandHandler('downOrClose', ({ attributes }) => {
            // child.setAttribute(WindowCovering.id, 'targetPositionLiftPercent100ths', 10000, child.log);
            attributes.currentPositionLiftPercent100ths = 10000;
            shellyCoverCommandHandler(child, component, 'Close', 10000);
          });
          child.addCommandHandler('stopMotion', () => {
            shellyCoverCommandHandler(child, component, 'Stop');
          });
          child.addCommandHandler('goToLiftPercentage', ({ request, attributes }) => {
            // child.setAttribute(WindowCovering.id, 'targetPositionLiftPercent100ths', request.liftPercent100thsValue, child.log);
            attributes.currentPositionLiftPercent100ths = request.liftPercent100thsValue;
            if (request.liftPercent100thsValue === 0) shellyCoverCommandHandler(child, component, 'Open', 0);
            else if (request.liftPercent100thsValue === 10000) shellyCoverCommandHandler(child, component, 'Close', 10000);
            else shellyCoverCommandHandler(child, component, 'GoToPosition', request.liftPercent100thsValue);
          });
          if (hasSlats) {
            child.addCommandHandler('goToTiltPercentage', ({ request, attributes }) => {
              attributes.currentPositionTiltPercent100ths = request.tiltPercent100thsValue;
              shellyCoverCommandHandler(child, component, 'GoToTiltPosition', request.tiltPercent100thsValue);
            });
          }
          // Add event handler
          component.on('update', (component: string, property: string, value: ShellyDataType) => {
            shellyUpdateHandler(this, mbDevice, device, component, property, value);
          });
        } else if (component.name === 'PowerMeter') {
          const pmComponent = device.getComponent(key);
          if (pmComponent) {
            // For triphase devices (shellypro3em and shelly3em63g3), tag em:0/em:1/em:2/em:3 with the Matter Electrical
            // Measurement namespace (Ac for the total, AcPhase1/2/3 for phase A/B/C) instead of the generic sibling index
            const tagList = device.profile === 'triphase' && key.startsWith('em:') ? this.addPhaseTagList(component) : this.addTagList(component);
            // For triphase devices, nest the phase endpoints em:1/em:2/em:3 under the total endpoint em:0, per Device Library § 14.9.6.1 (figure 31):
            // em:0 keeps the Tree Topology and its PartsList lists the three phases, so the total measures itself and its phases (not the whole bridge node)
            const parent = device.profile === 'triphase' && key.startsWith('em:') && key !== 'em:0' ? (mbDevice.getChildEndpointById('em:0') ?? mbDevice) : mbDevice;
            // Add the Matter 1.3 electricalSensor device type with the ElectricalPowerMeasurement and ElectricalEnergyMeasurement clusters
            const child = parent.addChildDeviceTypeWithClusterServer(
              key,
              [electricalSensor],
              [ElectricalPowerMeasurement.id, ElectricalEnergyMeasurement.id],
              tagList ? { tagList } : undefined,
              config.debug,
            );
            child.log.logName = `${device.name} ${key}`;
            device.log.debug(
              `Added ElectricalPowerMeasurement and ElectricalEnergyMeasurement clusters to endpoint ${hk}${child.name}${db} component ${hk}${component.name}:${component.id}${db}`,
            );
            // For triphase devices, report a friendly ha_entitylabel so Home Assistant's Matter integration can override the entity name for em:0-3
            if (device.profile === 'triphase') {
              /** Friendly ha_entitylabel values for the em:0-3 endpoints of triphase devices (shellypro3em, shelly3em63g3). em:0 is the total, em:1/2/3 are phases A/B/C. */
              const triphaseEmLabels = { 'em:0': 'Total', 'em:1': 'Phase A', 'em:2': 'Phase B', 'em:3': 'Phase C' } as const;
              if (key in triphaseEmLabels) void child.addFixedLabel('ha_entitylabel', triphaseEmLabels[key as keyof typeof triphaseEmLabels]);
            }
            // Add event handler
            pmComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
        } else if (component.name === 'Input') {
          const tagList = this.addTagList(component);
          // Skip the input component if it is disabled in Gen 2/3 devices
          if (component.hasProperty('enable') && component.getValue('enable') === false) continue;
          if (component.hasProperty('state') && config.inputContactList?.includes(device.id)) {
            const state = component.getValue('state') as boolean;
            if (isValidBoolean(state)) {
              const child = mbDevice.addChildDeviceType(key, [contactSensor], tagList ? { tagList } : undefined, config.debug);
              child.log.logName = `${device.name} ${key}`;
              // Set the state attribute
              child.createDefaultBooleanStateClusterServer(state);
              child.addRequiredClusterServers();
              // Add event handler
              component.on('update', (component: string, property: string, value: ShellyDataType) => {
                shellyUpdateHandler(this, mbDevice, device, component, property, value);
              });
            }
          } else if (component?.hasProperty('state') && config.inputMomentaryList?.includes(device.id)) {
            const state = component.getValue('state') as boolean;
            if (isValidBoolean(state)) {
              const child = mbDevice.addChildDeviceType(key, [genericSwitch], tagList ? { tagList } : undefined, config.debug);
              child.log.logName = `${device.name} ${key}`;
              child.createDefaultSwitchClusterServer();
              child.addRequiredClusterServers();
              // Add event handler
              component.on('update', (component: string, property: string, value: ShellyDataType) => {
                shellyUpdateHandler(this, mbDevice, device, component, property, value);
              });
            }
          } else if (component?.hasProperty('state') && config.inputLatchingList?.includes(device.id)) {
            const state = component.getValue('state') as boolean;
            if (isValidBoolean(state)) {
              const child = mbDevice.addChildDeviceType(key, [genericSwitch], tagList ? { tagList } : undefined, config.debug);
              child.log.logName = `${device.name} ${key}`;
              child.createDefaultLatchingSwitchClusterServer();
              child.addRequiredClusterServers();
              // Add event handler
              component.on('update', (component: string, property: string, value: ShellyDataType) => {
                shellyUpdateHandler(this, mbDevice, device, component, property, value);
              });
            }
          } else if (component?.hasProperty('event') && config.inputMomentaryList?.includes(device.id)) {
            // Gen 1 devices input event
            const event = component.getValue('event') as boolean;
            if (isValidString(event)) {
              const child = mbDevice.addChildDeviceType(key, [genericSwitch], tagList ? { tagList } : undefined, config.debug);
              child.log.logName = `${device.name} ${key}`;
              child.createDefaultSwitchClusterServer();
              child.addRequiredClusterServers();
              // Add event handler
              component.on('update', (component: string, property: string, value: ShellyDataType) => {
                shellyUpdateHandler(this, mbDevice, device, component, property, value);
              });
            }
          }
          if (
            component?.hasProperty('state') &&
            component.getValue('state') === null &&
            component.hasProperty('type') &&
            component.getValue('type') === 'button' &&
            config.inputMomentaryList?.includes(device.id)
          ) {
            // Gen 2/3 devices with Input type=button
            const child = mbDevice.addChildDeviceType(key, [genericSwitch], tagList ? { tagList } : undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            child.createDefaultSwitchClusterServer();
            child.addRequiredClusterServers();
            component.on('event', (component: string, event: string) => {
              if (isValidString(component, 7) && isValidString(event, 9, 11) && device.getComponent(component)) {
                device.log.info(`${db}Shelly event ${hk}${component}${db}:${zb}${event}${db} for device ${idn}${device.id}${rs}${db}`);
                const endpoint = mbDevice.getChildEndpointById(component);
                if (!endpoint) {
                  device.log.error(`getChildEndpointById(${component}) for device ${idn}${device.id}${rs} failed`);
                  return;
                }
                if (event === 'single_push') void endpoint.triggerSwitchEvent('Single', device.log);
                if (event === 'double_push') void endpoint.triggerSwitchEvent('Double', device.log);
                if (event === 'long_push') void endpoint.triggerSwitchEvent('Long', device.log);
              }
            });
          }
        } else if (component.name === 'Sensor') {
          const sensorComponent = device.getComponent(key);
          if (sensorComponent?.hasProperty('contact_open')) {
            const child = mbDevice.addChildDeviceType(key, [contactSensor], undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            child.createDefaultBooleanStateClusterServer(sensorComponent.getValue('contact_open') === false);
            child.addRequiredClusterServers();
            // Add event handler
            sensorComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
          if (sensorComponent?.hasProperty('motion')) {
            const child = mbDevice.addChildDeviceType(key, [occupancySensor], undefined, config.debug);
            child.createDefaultOccupancySensingClusterServer(sensorComponent.getValue('motion') === true);
            child.addRequiredClusterServers();
            // Add event handler
            sensorComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
        } else if (component.name === 'Vibration') {
          const vibrationComponent = device.getComponent(key);
          if (vibrationComponent?.hasProperty('vibration') && isValidBoolean(vibrationComponent.getValue('vibration'))) {
            const child = mbDevice.addChildDeviceType(key, [genericSwitch], undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            child.createDefaultSwitchClusterServer();
            child.addRequiredClusterServers();
            // Add event handler
            vibrationComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
        } else if (component.name === 'Temperature') {
          const tempComponent = device.getComponent(key);
          const tagList = this.addTagList(component);
          if (tempComponent?.hasProperty('value') && isValidNumber(tempComponent.getValue('value'))) {
            const child = mbDevice.addChildDeviceTypeWithClusterServer(key, [temperatureSensor], [], tagList ? { tagList } : undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            const matterTemp = Math.min(Math.max(Math.round((tempComponent.getValue('value') as number) * 100), -10000), 10000);
            child.createDefaultTemperatureMeasurementClusterServer(matterTemp);
            // Add event handler
            tempComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          } else if (tempComponent?.hasProperty('tC') && isValidNumber(tempComponent.getValue('tC'), -100, 100)) {
            const child = mbDevice.addChildDeviceTypeWithClusterServer(key, [temperatureSensor], [], tagList ? { tagList } : undefined, config.debug);
            const matterTemp = Math.min(Math.max(Math.round((tempComponent.getValue('tC') as number) * 100), -10000), 10000);
            child.createDefaultTemperatureMeasurementClusterServer(matterTemp);
            child.log.logName = `${device.name} ${key}`;
            // Add event handler
            tempComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
        } else if (component.name === 'Humidity') {
          const humidityComponent = device.getComponent(key);
          const tagList = this.addTagList(component);
          if (humidityComponent?.hasProperty('value') && isValidNumber(humidityComponent.getValue('value'), 0, 100)) {
            const child = mbDevice.addChildDeviceTypeWithClusterServer(key, [humiditySensor], [], tagList ? { tagList } : undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            const matterHumidity = Math.min(Math.max(Math.round((humidityComponent.getValue('value') as number) * 100), 0), 10000);
            child.createDefaultRelativeHumidityMeasurementClusterServer(matterHumidity);
            // Add event handler
            humidityComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
          if (humidityComponent?.hasProperty('rh') && isValidNumber(humidityComponent.getValue('rh'), 0, 100)) {
            const child = mbDevice.addChildDeviceTypeWithClusterServer(key, [humiditySensor], [], tagList ? { tagList } : undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            const matterHumidity = Math.min(Math.max(Math.round((humidityComponent.getValue('rh') as number) * 100), 0), 10000);
            child.createDefaultRelativeHumidityMeasurementClusterServer(matterHumidity);
            // Add event handler
            humidityComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
        } else if (component.name === 'Illuminance') {
          const illuminanceComponent = device.getComponent(key);
          if (illuminanceComponent?.hasProperty('lux') && isValidNumber(illuminanceComponent.getValue('lux'), 0, 10000)) {
            const child = mbDevice.addChildDeviceType(key, [lightSensor], undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            child.createDefaultIlluminanceMeasurementClusterServer(luxToMatter(illuminanceComponent.getValue('lux') as number));
            child.addRequiredClusterServers();
            // Add event handler
            illuminanceComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
        } else if (component.name === 'Thermostat') {
          const thermostatComponent = device.getComponent(key);
          // Thermostat component Gen1 (shellytrv model SHTRV-01)
          if (
            device.gen === 1 &&
            thermostatComponent?.hasProperty('target_t') &&
            thermostatComponent?.hasProperty('tmp') &&
            isValidObject(thermostatComponent.getValue('target_t'), 4) &&
            isValidObject(thermostatComponent.getValue('tmp'), 3)
          ) {
            const target = thermostatComponent.getValue('target_t') as { enabled: boolean; value: number; value_op: number; units: string };
            const current = thermostatComponent.getValue('tmp') as { value: number; units: string; is_valid: boolean };
            const child = mbDevice.addChildDeviceType(key, [thermostat], undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            child.createDefaultIdentifyClusterServer();
            child.createDefaultHeatingThermostatClusterServer(current.value, target.value, 4, 31);
            child.subscribeAttribute(
              Thermostat.id,
              'occupiedHeatingSetpoint',
              (newValue: number, oldValue: number, context) => {
                if (context.fabric === undefined) return; // Local change (i.e. an update from the Shelly): do not send it back
                if (isValidNumber(newValue, 4 * 100, 31 * 100) && isValidNumber(oldValue, 4 * 100, 31 * 100) && newValue !== oldValue) {
                  mbDevice.log.info(`Thermostat occupiedHeatingSetpoint changed from ${oldValue / 100} to ${newValue / 100}`);
                  if (device.thermostatSetpointTimeout) clearTimeout(device.thermostatSetpointTimeout);
                  device.thermostatSetpointTimeout = setTimeout(() => {
                    mbDevice.log.info(`Setting thermostat occupiedHeatingSetpoint to ${newValue / 100}`);
                    void shellyFetch(this.shelly, mbDevice.log, device.host, device.port, `settings/thermostats/0?target_t=${newValue / 100}`);
                  }, 2000);
                }
              },
              mbDevice.log,
            );
            child.subscribeAttribute(
              Thermostat.id,
              'systemMode',
              (newValue: number, oldValue: number, context) => {
                if (context.fabric === undefined) return; // Local change (i.e. an update from the Shelly): do not send it back
                mbDevice.log.info(`Thermostat systemMode changed from ${oldValue} to ${newValue}`);
                if (
                  isValidNumber(newValue, Thermostat.SystemMode.Off, Thermostat.SystemMode.Heat) &&
                  isValidNumber(oldValue, Thermostat.SystemMode.Off, Thermostat.SystemMode.Heat) &&
                  oldValue !== newValue
                ) {
                  if (device.thermostatSystemModeTimeout) clearTimeout(device.thermostatSystemModeTimeout);
                  device.thermostatSystemModeTimeout = setTimeout(() => {
                    // Thermostat.SystemMode.Heat && newValue === Thermostat.SystemMode.Off
                    mbDevice.log.info(`Setting thermostat systemMode to ${newValue}`);
                    if (newValue === Thermostat.SystemMode.Off) {
                      void shellyFetch(this.shelly, mbDevice.log, device.host, device.port, `settings/thermostats/0?target_t_enabled=false`);
                    } else if (newValue === Thermostat.SystemMode.Heat) {
                      void shellyFetch(this.shelly, mbDevice.log, device.host, device.port, `settings/thermostats/0?target_t_enabled=true`);
                    }
                  }, 5000);
                }
              },
              mbDevice.log,
            );
            // Subscribe to the executed commands
            child.subscribeCommand(Identify, 'identify', ({ request }) => {
              shellyIdentifyCommandHandler(child, component, request);
            });
            // Add event handler
            thermostatComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
          // Thermostat component Gen2+
          if (
            device.gen > 1 &&
            thermostatComponent?.hasProperty('enable') &&
            thermostatComponent?.hasProperty('type') &&
            thermostatComponent?.hasProperty('target_C') &&
            thermostatComponent?.hasProperty('current_C') &&
            isValidBoolean(thermostatComponent.getValue('enable')) &&
            isValidString(thermostatComponent.getValue('type')) &&
            isValidNumber(thermostatComponent.getValue('target_C'), 5, 35) &&
            isValidNumber(thermostatComponent.getValue('current_C'), 5, 35)
          ) {
            let child: MatterbridgeEndpoint;
            if (thermostatComponent.getValue('type') === 'heating') {
              child = mbDevice.addChildDeviceType(key, [thermostat], undefined, config.debug);
              child.log.logName = `${device.name} ${key}`;
              child.createDefaultIdentifyClusterServer();
              child.createDefaultHeatingThermostatClusterServer(thermostatComponent.getValue('current_C') as number, thermostatComponent.getValue('target_C') as number, 5, 35);
              child.subscribeAttribute(
                Thermostat.id,
                'occupiedHeatingSetpoint',
                (newValue: number, oldValue: number, context) => {
                  if (context.fabric === undefined) return; // Local change (i.e. an update from the Shelly): do not send it back
                  if (isValidNumber(newValue, 5 * 100, 35 * 100) && isValidNumber(oldValue, 5 * 100, 35 * 100) && newValue !== oldValue) {
                    mbDevice.log.info(`Thermostat occupiedHeatingSetpoint changed from ${oldValue / 100} to ${newValue / 100}`);
                    if (device.thermostatSetpointTimeout) clearTimeout(device.thermostatSetpointTimeout);
                    device.thermostatSetpointTimeout = setTimeout(() => {
                      mbDevice.log.info(`Setting thermostat occupiedHeatingSetpoint to ${newValue / 100}`);
                      void shellyFetch(this.shelly, mbDevice.log, device.host, device.port, 'Thermostat.SetConfig', { config: { id: 0, target_C: newValue / 100 } });
                    }, 5000);
                  }
                },
                mbDevice.log,
              );
            } else if (thermostatComponent.getValue('type') === 'cooling') {
              child = mbDevice.addChildDeviceType(key, [thermostat], undefined, config.debug);
              child.log.logName = `${device.name} ${key}`;
              child.createDefaultIdentifyClusterServer();
              child.createDefaultCoolingThermostatClusterServer(thermostatComponent.getValue('current_C') as number, thermostatComponent.getValue('target_C') as number, 5, 35);
              child.subscribeAttribute(
                Thermostat.id,
                'occupiedCoolingSetpoint',
                (newValue: number, oldValue: number, context) => {
                  if (context.fabric === undefined) return; // Local change (i.e. an update from the Shelly): do not send it back
                  if (isValidNumber(newValue, 5 * 100, 35 * 100) && isValidNumber(oldValue, 5 * 100, 35 * 100) && newValue !== oldValue) {
                    mbDevice.log.info(`Thermostat occupiedCoolingSetpoint changed from ${oldValue / 100} to ${newValue / 100}`);
                    if (device.thermostatSetpointTimeout) clearTimeout(device.thermostatSetpointTimeout);
                    device.thermostatSetpointTimeout = setTimeout(() => {
                      mbDevice.log.info(`Setting thermostat occupiedCoolingSetpoint to ${newValue / 100}`);
                      void shellyFetch(this.shelly, mbDevice.log, device.host, device.port, 'Thermostat.SetConfig', { config: { id: 0, target_C: newValue / 100 } });
                    }, 5000);
                  }
                },
                mbDevice.log,
              );
            } else {
              // oxlint-disable-next-line typescript/no-base-to-string typescript/restrict-template-expressions
              this.log.error(`Thermostat type ${thermostatComponent.getValue('type')} not supported`);
              continue;
            }
            child.subscribeAttribute(
              Thermostat.id,
              'systemMode',
              (newValue: number, oldValue: number, context) => {
                if (context.fabric === undefined) return; // Local change (i.e. an update from the Shelly): do not send it back
                mbDevice.log.info(`Thermostat systemMode changed from ${oldValue} to ${newValue}`);
                if (
                  isValidNumber(newValue, Thermostat.SystemMode.Off, Thermostat.SystemMode.Heat) &&
                  isValidNumber(oldValue, Thermostat.SystemMode.Off, Thermostat.SystemMode.Heat) &&
                  oldValue !== newValue
                ) {
                  if (device.thermostatSystemModeTimeout) clearTimeout(device.thermostatSystemModeTimeout);
                  device.thermostatSystemModeTimeout = setTimeout(() => {
                    // Thermostat.SystemMode.Heat && newValue === Thermostat.SystemMode.Off
                    mbDevice.log.info(`Setting thermostat systemMode to ${newValue}`);
                    if (newValue === Thermostat.SystemMode.Off) {
                      void shellyFetch(this.shelly, mbDevice.log, device.host, device.port, 'Thermostat.SetConfig', { config: { id: 0, enable: false } });
                    } else if (newValue === Thermostat.SystemMode.Heat) {
                      void shellyFetch(this.shelly, mbDevice.log, device.host, device.port, 'Thermostat.SetConfig', { config: { id: 0, enable: true } });
                    } else if (newValue === Thermostat.SystemMode.Cool) {
                      void shellyFetch(this.shelly, mbDevice.log, device.host, device.port, 'Thermostat.SetConfig', { config: { id: 0, enable: true } });
                    }
                  }, 5000);
                }
              },
              mbDevice.log,
            );
            // Subscribe to the executed commands
            child.subscribeCommand(Identify, 'identify', ({ request }) => {
              shellyIdentifyCommandHandler(child, component, request);
            });
            // Add event handler
            thermostatComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
        } else if (component.name === 'Flood') {
          const floodComponent = device.getComponent(key);
          // Gen 1
          if (floodComponent?.hasProperty('flood') && isValidBoolean(floodComponent.getValue('flood'))) {
            // const child = mbDevice.addChildDeviceType(key, [contactSensor], undefined, config.debug as boolean);
            const child = mbDevice.addChildDeviceType(key, [waterLeakDetector], undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            // child.createDefaultBooleanStateClusterServer(!(floodComponent.getValue('flood') as boolean));
            child.createDefaultBooleanStateClusterServer(floodComponent.getValue('flood') as boolean); // Water Leak Detector: true = leak, false = no leak
            child.addRequiredClusterServers();
            // Add event handler
            floodComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
          // Gen 2+
          if (floodComponent?.hasProperty('alarm') && isValidBoolean(floodComponent.getValue('alarm'))) {
            // const child = mbDevice.addChildDeviceType(key, [contactSensor], undefined, config.debug as boolean);
            const child = mbDevice.addChildDeviceType(key, [waterLeakDetector], undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            // child.createDefaultBooleanStateClusterServer(!(floodComponent.getValue('flood') as boolean));
            child.createDefaultBooleanStateClusterServer(floodComponent.getValue('alarm') as boolean); // Water Leak Detector: true = leak, false = no leak
            child.addRequiredClusterServers();
            // Add event handler
            floodComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
          // Gen 2+
        } else if (component.name === 'Gas') {
          const gasComponent = device.getComponent(key);
          if (gasComponent?.hasProperty('sensor_state') && isValidString(gasComponent.getValue('alarm_state'))) {
            const child = mbDevice.addChildDeviceType(key, [contactSensor], undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            child.createDefaultBooleanStateClusterServer(gasComponent.getValue('alarm_state') === 'none');
            child.addRequiredClusterServers();
            // Add event handler
            gasComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
        } else if (component.name === 'Smoke') {
          const smokeComponent = device.getComponent(key);
          // The smoke alarm PowerSource is mandatory (Matter 1.6.1 Device Library § 7.9.4): follow the battery also when the PowerSource entity is blacklisted
          if (!this.validateEntity(device.id, 'PowerSource')) {
            for (const batteryComponent of [device.getComponent('battery'), device.getComponent('devicepower:0')]) {
              batteryComponent?.on('update', (component: string, property: string, value: ShellyDataType) => {
                shellyUpdateHandler(this, mbDevice, device, component, property, value, 'PowerSource');
              });
            }
          }
          if (smokeComponent?.hasProperty('alarm') && isValidBoolean(smokeComponent.getValue('alarm'))) {
            const child = mbDevice.addChildDeviceType(key, [smokeCoAlarm, powerSource], undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            child.createSmokeOnlySmokeCOAlarmClusterServer(smokeComponent.getValue('alarm') ? SmokeCoAlarm.AlarmState.Critical : SmokeCoAlarm.AlarmState.Normal);
            const battery = this.batteryOf(device);
            child.createDefaultPowerSourceReplaceableBatteryClusterServer(battery.level, battery.status, battery.voltage);
            child.addRequiredClusterServers();
            // Add event handler
            smokeComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
          if (smokeComponent?.hasProperty('smoke') && isValidBoolean(smokeComponent.getValue('smoke'))) {
            const child = mbDevice.addChildDeviceType(key, [smokeCoAlarm, powerSource], undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            child.createSmokeOnlySmokeCOAlarmClusterServer(smokeComponent.getValue('smoke') ? SmokeCoAlarm.AlarmState.Critical : SmokeCoAlarm.AlarmState.Normal);
            const battery = this.batteryOf(device);
            child.createDefaultPowerSourceReplaceableBatteryClusterServer(battery.level, battery.status, battery.voltage);
            child.addRequiredClusterServers();
            // Add event handler
            smokeComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
        } else if (component.name === 'Lux') {
          const luxComponent = device.getComponent(key);
          if (luxComponent?.hasProperty('value') && isValidNumber(luxComponent.getValue('value'), 0)) {
            const child = mbDevice.addChildDeviceType(key, [lightSensor], undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            child.createDefaultIlluminanceMeasurementClusterServer(luxToMatter(luxComponent.getValue('value') as number));
            child.addRequiredClusterServers();
            // Add event handler
            luxComponent.on('update', (component: string, property: string, value: ShellyDataType) => {
              shellyUpdateHandler(this, mbDevice, device, component, property, value);
            });
          }
        } else if (component.name === 'Blugw') {
          const blugwComponent = device.getComponent(key);
          if (blugwComponent?.hasProperty('sys_led_enable') && isValidBoolean(blugwComponent.getValue('sys_led_enable'))) {
            const child = mbDevice.addChildDeviceType(key, [modeSelect], undefined, config.debug);
            child.log.logName = `${device.name} ${key}`;
            child.createDefaultModeSelectClusterServer(
              'System LED',
              [
                { label: 'enabled', mode: 1, semanticTags: [{ mfgCode: VendorId(0xfff1), value: 1 }] },
                { label: 'disabled', mode: 2, semanticTags: [{ mfgCode: VendorId(0xfff1), value: 2 }] },
              ],
              blugwComponent.getValue('sys_led_enable') ? 1 : 2,
              blugwComponent.getValue('sys_led_enable') ? 1 : 2,
            );
            // Add command handlers
            child.addCommandHandler('changeToMode', async ({ request }) => {
              this.log.debug(`***changeToMode: request ${JSON.stringify(request)}`);
              if (isValidNumber(request.newMode, 1, 2)) {
                await shellyFetch(this.shelly, mbDevice.log, device.host, device.port, 'Blugw.SetConfig', { config: { sys_led_enable: request.newMode === 1 } });
              }
            });
            // Add event handler
            // oxlint-disable-next-line typescript/no-misused-promises
            blugwComponent.on('event', async (component: string, event: string) => {
              if (isValidString(component, 5) && isValidString(event, 14) && component === 'blugw' && event === 'config_changed') {
                const blugw = await shellyFetch(this.shelly, mbDevice.log, device.host, device.port, 'Blugw.GetConfig');
                const child = mbDevice.getChildEndpointById('blugw');
                if (isValidObject(blugw, 1) && isValidBoolean(blugw.sys_led_enable))
                  await child?.setAttribute(ModeSelect.id, 'currentMode', blugw.sys_led_enable ? 1 : 2, mbDevice.log);
              }
            });
          }
        } /* else if (component.name === 'Ble' && config.exposeBle !== 'disabled') {
          const bleComponent = device.getComponent(key);
          if (bleComponent?.hasProperty('enable') && isValidBoolean(bleComponent.getValue('enable'))) {
            const child = mbDevice.addChildDeviceType(key, [modeSelect]);
            child.addClusterServer(
              mbDevice.getDefaultModeSelectClusterServer(
                'Bluetooth',
                [
                  { label: 'disabled', mode: 0, semanticTags: [{ mfgCode: VendorId(0xfff1), value: 0 }] },
                  { label: 'enabled', mode: 1, semanticTags: [{ mfgCode: VendorId(0xfff1), value: 1 }] },
                ],
                bleComponent.getValue('enable') ? 1 : 0,
                bleComponent.getValue('enable') ? 1 : 0,
              ),
            );
            // Add command handlers
            mbDevice.addCommandHandler('changeToMode', async (data) => {
              if (isValidObject(data, 4) && isValidNumber(data.request?.newMode, 0, 1) && isValidNumber(data.endpoint?.number)) {
                const endpoint = mbDevice.getChildEndpoint(data.endpoint.number);
                const componentName = endpoint?.uniqueStorageKey;
                if (componentName === 'ble') await shellyFetch(this.shelly, mbDevice.log, device.host, device.port, 'Ble.SetConfig', { config: { enable: data.request.newMode === 1 } });
              }
            });
            // Add event handler
            bleComponent.on('event', async (component: string, event: string) => {
              if (isValidString(component, 3) && isValidString(event, 14) && component === 'ble' && event === 'config_changed') {
                const ble = await shellyFetch(this.shelly, mbDevice.log, device.host, device.port, 'Ble.GetConfig');
                const endpoint = mbDevice.getChildEndpointById('ble');
                if (isValidObject(ble, 1) && isValidBoolean(ble.enable)) mbDevice.setAttribute(ModeSelectCluster.id, 'currentMode', ble.enable ? 1 : 0, mbDevice.log, endpoint);
              }
            });
          }
        }*/
      }

      // Register with Matterbridge
      try {
        // Register the device with Matterbridge
        await this.registerDevice(mbDevice);

        // Save the MatterbridgeDevice in the bridgedDevices map
        this.bridgedDevices.set(device.id, mbDevice);

        // Add online/offline event handlers
        device.on('online', () => {
          mbDevice.log.notice(`Device ${hk}${device.id}${nt} host ${zb}${device.host}${nt} is online`);
          if (mbDevice.maybeNumber) {
            void mbDevice.setAttribute('BridgedDeviceBasicInformation', 'reachable', true, mbDevice.log);
            void mbDevice.triggerEvent(BridgedDeviceBasicInformation.id, 'reachableChanged', { reachableNewValue: true }, mbDevice.log);
          }
        });
        device.on('offline', () => {
          mbDevice.log.warn(`Device ${hk}${device.id}${wr} host ${zb}${device.host}${wr} is offline`);
          if (mbDevice.maybeNumber) {
            void mbDevice.setAttribute('BridgedDeviceBasicInformation', 'reachable', false, mbDevice.log);
            void mbDevice.triggerEvent(BridgedDeviceBasicInformation.id, 'reachableChanged', { reachableNewValue: false }, mbDevice.log);
          }
        });
      } catch (error) {
        this.log.error(`Shelly device ${hk}${device.id}${er} host ${zb}${device.host}${er} failed to register with Matterbridge: ${getErrorMessage(error)}`);
      }
    });

    this.log.info(`Platform ${this.config.name} initialized successfully`);
  }

  override async onStart(reason?: string): Promise<void> {
    this.log.info(`Starting platform ${this.config.name} with reason: ${reason ?? 'no reason provided'}...`);

    // Create NodeStorageManager
    this.nodeStorageManager = new NodeStorageManager({
      dir: path.join(this.matterbridge.matterbridgeDirectory, 'matterbridge-shelly'),
      writeQueue: false,
      expiredInterval: undefined,
      logging: false,
      forgiveParseErrors: true,
    });
    this.nodeStorage = await this.nodeStorageManager.createStorage('devices');

    // Reset the storage if requested or load the stored devices
    if (this.config.resetStorageDiscover) {
      this.config.resetStorageDiscover = false;

      this.log.info('Resetting the select...');
      await this.clearSelect();

      this.log.info('Resetting the Shellies cache...');
      const storedDevices = await this.nodeStorage.get<DiscoveredDevice[]>('DeviceIdentifiers', []);
      for (const device of storedDevices) {
        const fileName = path.join(this.matterbridge.matterbridgePluginDirectory, 'matterbridge-shelly', `${device.id}.json`);
        try {
          this.log.debug(`Deleting cache file: ${fileName}`);
          fs.unlinkSync(fileName);
          this.log.debug(`Deleted cache file: ${fileName}`);
        } catch (error) {
          this.log.debug(`****Failed to delete cache for device ${device.id} file ${fileName} error: ${getErrorMessage(error)}`);
        }
      }

      this.log.info('Resetting the Shellies storage...');
      await this.nodeStorage.clear();
      this.storedDevices.clear();
      this.changedDevices.clear();
      this.gatewayDevices.clear();
      await this.nodeStorage.set<DiscoveredDevice[]>('DeviceIdentifiers', []);
      await this.nodeStorage.set<string[]>('ChangedDevices', []);
      await this.nodeStorage.set<string[]>('GatewayDevices', []);
      this.log.info('Reset of Shellies storage done!');
    } else {
      await this.loadStoredDevices();
    }

    // Load the changed Shelly devices from previous session
    const changedDevices = await this.nodeStorage.get<string[]>('ChangedDevices', []);
    this.log.info(`Found ${CYAN}${changedDevices.length}${nf} changed Shelly devices in the storage:`);
    for (const device of changedDevices) this.log.debug(`- device id ${hk}${device}${db}`);
    this.log.info(`Loading ${CYAN}${changedDevices.length}${nf} changed Shelly devices from the storage...`);
    for (const device of changedDevices) {
      this.log.debug(`Loaded changed device id ${hk}${device}${db} from the storage`);
      this.changedDevices.set(device, device);
    }
    this.log.info(`Loaded ${CYAN}${this.changedDevices.size}${nf} changed Shelly devices from the storage`);
    this.wssSendSnackbarMessage(`Loaded ${this.changedDevices.size} changed Shelly devices from the storage`);

    // Load the gateway Shelly devices from previous session
    const gatewayDevices = await this.nodeStorage.get<string[]>('GatewayDevices', []);
    this.log.info(`Found ${CYAN}${gatewayDevices.length}${nf} gateway Shelly devices in the storage:`);
    for (const device of gatewayDevices) this.log.debug(`- device id ${hk}${device}${db}`);
    this.log.info(`Loading ${CYAN}${gatewayDevices.length}${nf} gateway Shelly devices from the storage...`);
    for (const device of gatewayDevices) {
      this.log.debug(`Loaded gateway device id ${hk}${device}${db} from the storage`);
      this.gatewayDevices.set(device, device);
    }
    this.log.info(`Loaded ${CYAN}${this.gatewayDevices.size}${nf} gateway Shelly devices from the storage`);
    this.wssSendSnackbarMessage(`Loaded ${this.gatewayDevices.size} gateway Shelly devices from the storage`);

    // Add all stored devices
    if (this.config.enableStorageDiscover) {
      this.log.info(`Found ${CYAN}${this.storedDevices.size}${nf} stored Shelly devices in the storage:`);
      for (const storedDevice of this.storedDevices.values())
        this.log.debug(
          `- stored Shelly device id ${hk}${storedDevice.id}${db} host ${zb}${storedDevice.host}${db} port ${CYAN}${storedDevice.port}${db} gen ${CYAN}${storedDevice.gen}${db}`,
        );
      this.log.info(`Loading from storage ${this.storedDevices.size} Shelly devices`);
      for (const storedDevice of this.storedDevices.values()) {
        if (storedDevice.id.startsWith('shellyspot2') || storedDevice.id.startsWith('shellypresence') || storedDevice.id.startsWith('shellysense')) {
          this.log.info(`Stored Shelly device id ${hk}${storedDevice.id}${er} host ${zb}${storedDevice.host}${er} is not supported.`);
          continue;
        }
        storedDevice.id = normalizeId(storedDevice.id).id;
        if (storedDevice.id === undefined || storedDevice.host === undefined || !isValidIpv4Address(storedDevice.host)) {
          this.log.error(`Stored Shelly device id ${hk}${storedDevice.id}${er} host ${zb}${storedDevice.host}${er} is not valid. Please remove it from the storage.`);
          continue;
        }
        this.log.debug(
          `Loading from storage Shelly device ${hk}${storedDevice.id}${db} host ${zb}${storedDevice.host}${db} port ${CYAN}${storedDevice.port}${db} gen ${CYAN}${storedDevice.gen}${db}`,
        );
        // Add the device to the discoveredDevices map
        this.discoveredDevices.set(storedDevice.id, storedDevice);
        const device = await this.addDevice(storedDevice.id, storedDevice.host, storedDevice.port);
        // Update the device generation in the storage
        if (device) {
          storedDevice.gen = device.gen;
        }
      }
      this.log.info(`Loaded from storage ${this.storedDevices.size} Shelly devices`);
      this.wssSendSnackbarMessage(`Loaded ${this.storedDevices.size} Shelly devices from storage`);
      await this.saveStoredDevices();
    }

    // start Shelly mDNS device discoverer if enabled
    if (this.config.enableMdnsDiscover) {
      this.shelly.mdnsScanner.start(0, 10 * 60 * 1000, this.config.interfaceName as string | undefined, 'udp4', this.config.debugMdns);
    }

    // Start the CoAP server
    this.shelly.coapServer.start();

    // Start the WebSocket server
    this.shelly.wsServer.start();

    // Start the RPC over UDP server
    this.shelly.udpServer.start();

    // Wait for the failsafe count to be met
    const config = this.config;
    if (config.failsafeCount > 0 && this.bridgedDevices.size + this.bluBridgedDevices.size < config.failsafeCount) {
      this.log.notice(`Waiting for the configured number of ${this.bridgedDevices.size + this.bluBridgedDevices.size}/${config.failsafeCount} devices to be loaded.`);
      /* oxfmt-ignore */
      const isSafe = await waiter('failsafeCount', () => this.bridgedDevices.size + this.bluBridgedDevices.size >= config.failsafeCount, false, this.failsafeCountSeconds*1000, 1000, config.debug);
      if (isSafe) {
        this.log.notice(`The plugin added the configured number of ${config.failsafeCount} devices.`);
      } else {
        throw new Error(
          `The plugin did not add the configured number of ${config.failsafeCount} devices. Registered ${this.bridgedDevices.size + this.bluBridgedDevices.size} devices.`,
        );
      }
    }

    // Clear the firstRun flag
    if (this.firstRun) {
      this.log.notice(`Platform first configuration terminated`);
      this.config.firstRun = false;
    }
    // Expert mode setup
    if (!config.expertMode) {
      this.setSchema(baseSchema);
    }

    this.log.info(`Platform ${this.config.name} started successfully`);
  }

  override async onConfigure(): Promise<void> {
    await super.onConfigure();

    this.log.info(`Configuring platform ${this.config.name}...`);
    for (const mbDevice of this.bridgedDevices.values()) {
      if (!mbDevice.serialNumber) {
        this.log.error(`Shelly device ${dn}${mbDevice.deviceName}${er} has no serial number`);
        continue;
      }
      const serial = isValidString(this.config.postfix, 1, 3) ? mbDevice.serialNumber.replace('-' + this.config.postfix, '') : mbDevice.serialNumber;
      this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} shelly ${hk}${serial}${nf}`);
      const shellyDevice = this.shelly.getDevice(serial);
      if (!shellyDevice) {
        this.log.error(`Shelly device with serial number ${hk}${serial}${er} not found`);
        continue;
      }
      // Set configUrl for the device
      mbDevice.configUrl = `${shellyDevice.port === 443 ? 'https' : 'http'}://${shellyDevice.host}:${shellyDevice.port}`;
      this.log.debug(`Configuring device ${dn}${mbDevice.deviceName}${db} configUrl ${YELLOW}${mbDevice.configUrl}${db}`);

      // Walk the nested endpoints too: the triphase phases em:1, em:2 and em:3 are children of em:0
      for (const childEndpoint of getDescendantEndpoints(mbDevice)) {
        const label = childEndpoint.id;
        if (!label) continue;
        // Configure the cluster OnOff attribute onOff
        if (label.startsWith('switch') || label.startsWith('relay') || label.startsWith('light') || label.startsWith('rgb')) {
          const switchComponent = shellyDevice.getComponent(label);
          if (!switchComponent) continue;
          // oxlint-disable-next-line typescript/no-base-to-string typescript/restrict-template-expressions
          this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} component ${hk}${label}${nf}:${zb}state ${YELLOW}${switchComponent.getValue('state')}${nf}`);
          const state = switchComponent.getValue('state');
          if (isValidBoolean(state)) {
            await childEndpoint.setAttribute(OnOff.id, 'onOff', state, shellyDevice.log);
          }
        }
        // Configure the cluster LevelControl attribute currentLevel
        if (label.startsWith('light') || label.startsWith('rgb')) {
          const lightComponent = shellyDevice.getComponent(label);
          if (!lightComponent) continue;
          const level = lightComponent.getValue('brightness') as number;
          if (isValidNumber(level, 1, 100)) {
            const matterLevel = shellyToMatter(level);
            this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} component ${hk}${label}${nf}:${zb}brightness ${YELLOW}${matterLevel}${nf}`);
            await childEndpoint.setAttribute(LevelControl.id, 'currentLevel', matterLevel, shellyDevice.log);
          }
          // Configure the cluster ColorControl attribute currentHue, currentSaturation and colorMode
          if (lightComponent.hasProperty('red') && lightComponent.hasProperty('green') && lightComponent.hasProperty('blue') && shellyDevice.profile !== 'white') {
            const red = lightComponent.getValue('red') as number;
            const green = lightComponent.getValue('green') as number;
            const blue = lightComponent.getValue('blue') as number;
            if (isValidNumber(red, 0, 255) && isValidNumber(green, 0, 255) && isValidNumber(blue, 0, 255)) {
              this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} component ${hk}${label}${nf}:${zb}rgb ${YELLOW}${red},${green},${blue}${nf}`);
              const { hue, saturation } = rgbToMatterHueSaturation({ r: red, g: green, b: blue });
              this.log.debug(`ColorRgbToHsv: R:${red} G:${green} B:${blue} => Hue:${hue} Saturation:${saturation}`);
              // White and gray have no hue: with saturation 0 the stored hue is kept
              if (saturation > 0) await childEndpoint.setAttribute(ColorControl.id, 'currentHue', hue, shellyDevice.log);
              if (isValidNumber(saturation, 0, 254)) await childEndpoint.setAttribute(ColorControl.id, 'currentSaturation', saturation, shellyDevice.log);
              await childEndpoint.setAttribute(ColorControl.id, 'colorMode', ColorControl.ColorMode.CurrentHueAndCurrentSaturation, shellyDevice.log);
              await childEndpoint.setAttribute(ColorControl.id, 'enhancedColorMode', ColorControl.EnhancedColorMode.CurrentHueAndCurrentSaturation, shellyDevice.log);
            }
          }
          if (lightComponent.hasProperty('rgb') && shellyDevice.profile !== 'white') {
            const rgb = lightComponent.getValue('rgb') as object;
            if (isValidArray(rgb, 3, 3) && isValidNumber(rgb[0], 0, 255) && isValidNumber(rgb[1], 0, 255) && isValidNumber(rgb[2], 0, 255)) {
              this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} component ${hk}${label}${nf}:${zb}rgb ${YELLOW}${rgb[0]},${rgb[1]},${rgb[2]}${nf}`);
              const { hue, saturation } = rgbToMatterHueSaturation({ r: rgb[0], g: rgb[1], b: rgb[2] });
              this.log.debug(`ColorRgbToHsv: R:${rgb[0]} G:${rgb[1]} B:${rgb[2]} => Hue:${hue} Saturation:${saturation}`);
              // White and gray have no hue: with saturation 0 the stored hue is kept
              if (saturation > 0) await childEndpoint.setAttribute(ColorControl.id, 'currentHue', hue, shellyDevice.log);
              if (isValidNumber(saturation, 0, 254)) await childEndpoint.setAttribute(ColorControl.id, 'currentSaturation', saturation, shellyDevice.log);
              await childEndpoint.setAttribute(ColorControl.id, 'colorMode', ColorControl.ColorMode.CurrentHueAndCurrentSaturation, shellyDevice.log);
              await childEndpoint.setAttribute(ColorControl.id, 'enhancedColorMode', ColorControl.EnhancedColorMode.CurrentHueAndCurrentSaturation, shellyDevice.log);
            }
          }
        }
        // Use the Shelly reading to refresh any temperature persisted under the old conversion.
        if (childEndpoint.hasClusterServer(ColorControl)) {
          const lightComponent = shellyDevice.getComponent(label);
          const temperature = lightComponent?.getProperty('ct')?.value ?? (shellyDevice.profile === 'color' ? undefined : lightComponent?.getProperty('temp')?.value);
          await updateShellyColorTemperature(childEndpoint, temperature, shellyDevice);
        }
        // Configure the cluster WindowCovering attribute currentPositionLiftPercent100ths
        if (label.startsWith('cover') || label.startsWith('roller')) {
          const coverComponent = shellyDevice.getComponent(label);
          if (!coverComponent) continue;
          const position = coverComponent.hasProperty('current_pos') ? (coverComponent.getValue('current_pos') as number) : undefined;
          if (isValidNumber(position, 0, 100)) {
            this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} component ${hk}${label}${nf}:${zb}current_pos ${YELLOW}${position}${nf}`);
            const matterPos = 10000 - Math.min(Math.max(Math.round(position * 100), 0), 10000);
            await childEndpoint.setWindowCoveringCurrentTargetStatus(matterPos, matterPos, WindowCovering.MovementStatus.Stopped);
          } else {
            await childEndpoint.setWindowCoveringTargetAsCurrentAndStopped();
          }
          // Configure the cluster WindowCovering attribute currentPositionTiltPercent100ths for gen 2+ covers with slat control enabled
          const slatPosition = coverComponent.hasProperty('slat_pos') ? (coverComponent.getValue('slat_pos') as number) : undefined;
          if (isValidNumber(slatPosition, 0, 100)) {
            this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} component ${hk}${label}${nf}:${zb}slat_pos ${YELLOW}${slatPosition}${nf}`);
            const matterTiltPos = 10000 - Math.min(Math.max(Math.round(slatPosition * 100), 0), 10000);
            await childEndpoint.setAttribute(WindowCovering.id, 'currentPositionTiltPercent100ths', matterTiltPos, shellyDevice.log);
            await childEndpoint.setAttribute(WindowCovering.id, 'targetPositionTiltPercent100ths', matterTiltPos, shellyDevice.log);
          }
        }
        // Configure the cluster Thermostat attribute occupiedHeatingSetpoint occupiedCoolingSetpoint
        if (label.startsWith('thermostat')) {
          const thermostatComponent = shellyDevice.getComponent(label);
          if (!thermostatComponent) continue;
          const target = thermostatComponent.hasProperty('target_C') ? (thermostatComponent.getValue('target_C') as number) : undefined;
          if (isValidNumber(target, 5, 35)) {
            if (thermostatComponent.getValue('type') === 'heating') {
              this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} component ${hk}${label}${nf}:${zb}occupiedHeatingSetpoint ${YELLOW}${target}${nf}`);
              await childEndpoint.setAttribute(Thermostat.id, 'occupiedHeatingSetpoint', target * 100, shellyDevice.log);
            } else if (thermostatComponent.getValue('type') === 'cooling') {
              this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} component ${hk}${label}${nf}:${zb}occupiedCoolingSetpoint ${YELLOW}${target}${nf}`);
              await childEndpoint.setAttribute(Thermostat.id, 'occupiedCoolingSetpoint', target * 100, shellyDevice.log);
            }
          }
        }
        // Configure the cluster TemperatureMeasurement attribute measuredValue
        if (childEndpoint.hasClusterServer(TemperatureMeasurement)) {
          const tempComponent = shellyDevice.getComponent(label);
          if (!tempComponent) continue;
          const temperature = tempComponent.hasProperty('tC') ? tempComponent.getValue('tC') : tempComponent.getValue('value');
          if (isValidNumber(temperature, -100, 100)) {
            const matterTemp = Math.min(Math.max(Math.round(temperature * 100), -10000), 10000);
            this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} component ${hk}${label}${nf}:${zb}measuredValue ${YELLOW}${matterTemp}${nf}`);
            await childEndpoint.setAttribute(TemperatureMeasurement.id, 'measuredValue', matterTemp, shellyDevice.log);
          }
        }
        // Configure the cluster RelativeHumidityMeasurement attribute measuredValue
        if (childEndpoint.hasClusterServer(RelativeHumidityMeasurement)) {
          const humidityComponent = shellyDevice.getComponent(label);
          if (!humidityComponent) continue;
          const humidity = humidityComponent.hasProperty('value') ? humidityComponent.getValue('value') : humidityComponent.getValue('rh');
          if (isValidNumber(humidity, 0, 100)) {
            const matterHumidity = Math.min(Math.max(Math.round(humidity * 100), 0), 10000);
            this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} component ${hk}${label}${nf}:${zb}measuredValue ${YELLOW}${matterHumidity}${nf}`);
            await childEndpoint.setAttribute(RelativeHumidityMeasurement.id, 'measuredValue', matterHumidity, shellyDevice.log);
          }
        }
        // Update the electrical attributes
        if (childEndpoint.getDeviceTypes().includes(electricalSensor)) {
          const component = shellyDevice.getComponent(label);
          if (!component) continue;
          this.log.info(`Configuring device ${dn}${mbDevice.deviceName}${nf} electrical component ${hk}${label}${nf}`);
          for (const property of component.properties) {
            if (
              !['voltage', 'current', 'power', 'apower', 'act_power', 'freq', 'total', 'aenergy', 'ret_aenergy', 'total_act_energy', 'total_act_ret_energy'].includes(property.key)
            )
              continue;
            shellyUpdateHandler(this, mbDevice, shellyDevice, component.id, property.key, property.value);
          }
        }
      }
      if (shellyDevice.bthomeDevices.size > 0) {
        shellyDevice.log.info(`Configuring BLE devices paired to ${hk}${shellyDevice.id}${nf}...`);
        shellyDevice.bthomeDevices.forEach((bthomeDevice) => {
          const blu = this.bluBridgedDevices.get(bthomeDevice.addr);
          if (!blu) return;
          blu.log.debug(
            `Configuring BLE device id ${CYAN}${bthomeDevice.id}${db} key ${CYAN}${bthomeDevice.key}${db} addr ${CYAN}${bthomeDevice.addr}${db} model ${CYAN}${bthomeDevice.model}${db}`,
          );
          shellyDevice.bthomeSensors.forEach((bthomeSensor) => {
            if (bthomeSensor.addr !== bthomeDevice.addr) return;
            blu.log.debug(
              `Configuring BLE sensor id ${CYAN}${bthomeSensor.id}${db} key ${CYAN}${bthomeSensor.key}${db} addr ${CYAN}${bthomeSensor.addr}${db} ` +
                // oxlint-disable-next-line typescript/no-base-to-string typescript/restrict-template-expressions
                `sensorId ${CYAN}${bthomeSensor.sensorId}-${shellyDevice.getBTHomeObjIdText(bthomeSensor.sensorId)}${db} sensorIdx ${CYAN}${bthomeSensor.sensorIdx}${db} value ${CYAN}${bthomeSensor.value}${db}`,
            );
            shellyDevice.emit('bthomesensor_update', bthomeSensor.addr, shellyDevice.getBTHomeObjIdText(bthomeSensor.sensorId), bthomeSensor.sensorIdx, bthomeSensor.value);
          });
        });
      }
    }

    this.log.info(`Platform ${this.config.name} configured successfully`);
  }

  override async onShutdown(reason?: string): Promise<void> {
    await super.onShutdown(reason);
    this.log.info(`Shutting down platform ${this.config.name} with reason: ${reason ?? 'no reason provided'}...`);

    if (this.nodeStorage) {
      this.log.info(`Saving ${CYAN}${this.changedDevices.size}${nf} changed Shelly devices to the storage`);
      await this.nodeStorage.set<string[]>('ChangedDevices', Array.from(this.changedDevices.values()));
      this.log.info(`Saving ${CYAN}${this.gatewayDevices.size}${nf} gateway Shelly devices to the storage`);
      await this.nodeStorage.set<string[]>('GatewayDevices', Array.from(this.gatewayDevices.values()));
    } else {
      this.log.error('NodeStorage is not initialized');
      return;
    }

    this.shelly.removeAllListeners();
    this.shelly.destroy();

    this.discoveredDevices.clear();
    this.storedDevices.clear();
    this.changedDevices.clear();
    this.gatewayDevices.clear();
    this.bridgedDevices.clear();
    this.bluBridgedDevices.clear();

    if (this.config.unregisterOnShutdown) await this.unregisterAllDevices();

    this.log.info(`Platform ${this.config.name} shut down successfully`);
  }

  // oxlint-disable-next-line typescript/require-await
  override async onChangeLoggerLevel(logLevel: LogLevel): Promise<void> {
    this.log.info(`Changing logger level of platform ${this.config.name} to ${logLevel}...`);
    this.log.debug(
      `Changing logger level for platform ${idn}${this.config.name}${rs}${db} to ${logLevel} with debugMdns ${this.config.debugMdns}, debugCoap ${this.config.debugCoap} and debugWs ${this.config.debugWs}`,
    );
    this.shelly.setLogLevel(logLevel, this.config.debugMdns, this.config.debugCoap, this.config.debugWs, this.config.debugUdp);
    this.bridgedDevices.forEach((device) => (device.log.logLevel = logLevel));
    this.bluBridgedDevices.forEach((bluDevice) => (bluDevice.log.logLevel = logLevel));
    this.log.info(`Platform ${this.config.name} logger level changed successfully to ${logLevel}`);
  }

  override async onAction(action: string, value?: string): Promise<void> {
    this.log.info(`Executing action ${action} on platform ${this.config.name} with value: ${value ?? 'no value provided'}...`);
    if (action === 'addDevice' && value && isValidString(value)) {
      const address = value
        .trim()
        .replace(/^https?:\/\//i, '')
        .replace(/\/+$/, '');
      const [host, portValue, ...unexpectedParts] = address.split(':');
      const port = portValue === undefined ? 80 : Number(portValue);
      if (unexpectedParts.length > 0 || !isValidIpv4Address(host) || !Number.isInteger(port) || !isValidNumber(port, 1, 65_535)) {
        this.log.error(`Failed to add device on IP address ${value}. Please check the IP address.`);
        return;
      }
      this.log.info(`Adding device on IP address ${zb}${host}${nf} port ${CYAN}${port}${nf}`);
      const device = await ShellyDevice.create(this.shelly, this.log, host, port);
      if (device) {
        this.discoveredDevices.set(device.id, { id: device.id, host: device.host, port: device.port, gen: device.gen });
        this.storedDevices.set(device.id, { id: device.id, host: device.host, port: device.port, gen: device.gen });
        await this.saveStoredDevices();
        await this.addDevice(device.id, device.host, device.port);
        device.destroy();
      } else {
        this.log.error(`Failed to add device on IP address ${zb}${address}${er}`);
      }
    }
    if (action === 'removeDevice' && value && isValidString(value)) {
      // oxlint-disable-next-line no-param-reassign
      value = value.trim();
      if (this.shelly.hasDevice(value)) {
        this.log.warn(`Removing device id ${hk}${value}${wr} while it is still in use. Please blacklist the device first and restart before removing it.`);
        this.config.blackList.push(value);
        this.shelly.getDevice(value)?.destroy();
        this.shelly.removeDevice(value);
        this.wssSendRestartRequired();
      }
      this.log.info(`Removing device id ${hk}${value}${nf}`);
      this.storedDevices.delete(value);
      this.changedDevices.delete(value);
      this.gatewayDevices.delete(value);
      if (this.nodeStorage) {
        await this.nodeStorage.set<DiscoveredDevice[]>('DeviceIdentifiers', Array.from(this.storedDevices.values()));
        await this.nodeStorage.set<string[]>('ChangedDevices', Array.from(this.changedDevices.values()));
        await this.nodeStorage.set<string[]>('GatewayDevices', Array.from(this.gatewayDevices.values()));
      }
      const fileName = path.join(this.matterbridge.matterbridgePluginDirectory, 'matterbridge-shelly', `${value}.json`);
      try {
        this.log.debug(`Deleting cache file: ${fileName}`);
        fs.unlinkSync(fileName);
        this.log.debug(`Deleted cache file: ${fileName}`);
        this.log.info(`Removed cache file for device id ${hk}${value}${nf}`);
      } catch (error) {
        this.log.debug(`****Failed to delete cache for device ${value} file ${fileName} error: ${getErrorMessage(error)}`);
      }
      await this.clearDeviceSelect(value);
      this.log.debug(`Deleted select for device: ${value}`);
      this.log.info(`Removed device id ${hk}${value}${nf}`);
    }
    if (action === 'scanNetwork') {
      this.log.info(`Scanning the network for Shelly devices`);
      this.shelly.mdnsScanner.sendQuery();
    }

    this.log.info(`Platform ${this.config.name} action ${action} executed successfully`);
  }

  /**
   * Read the battery of a Shelly device as the bridged node PowerSource reports it, to start a smoke alarm PowerSource with the same values.
   *
   * @param {ShellyDevice} device - The Shelly device.
   * @returns {{ level: number | null; status: PowerSource.BatChargeLevel; voltage: number | null }} The level in percent, the charge level and the voltage in mV (null when unknown).
   */
  private batteryOf(device: ShellyDevice): { level: number | null; status: PowerSource.BatChargeLevel; voltage: number | null } {
    let level: number | null = null;
    let voltage: number | null = null;
    const batteryComponent = device.getComponent('battery');
    const devicepower = device.getComponent('devicepower:0')?.getValue('battery');
    if (batteryComponent) {
      const batteryLevel = batteryComponent.getValue('level');
      const batteryVoltage = batteryComponent.getValue('voltage');
      if (isValidNumber(batteryLevel, 0, 100)) level = batteryLevel;
      if (isValidNumber(batteryVoltage, 0, 12)) voltage = Math.round(batteryVoltage * 1000);
    } else if (isValidObject(devicepower, 2)) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const battery = devicepower as { V: number; percent: number };
      if (isValidNumber(battery.percent, 0, 100)) level = battery.percent;
      if (isValidNumber(battery.V, 0, 12)) voltage = Math.round(battery.V * 1000);
    }
    let status = PowerSource.BatChargeLevel.Ok;
    if (level !== null && level < 10) status = PowerSource.BatChargeLevel.Critical;
    else if (level !== null && level < 20) status = PowerSource.BatChargeLevel.Warning;
    return { level, status, voltage };
  }

  private addTagList(component: ShellyComponent): Semtag[] | undefined {
    // if (this.matterbridge.edge) return undefined;
    // Add the tagList to the descriptor cluster: components 0-4 use their index (switch:0 → Zero),
    // add-on peripherals start at index 100 (temperature:100 → Zero, temperature:101 → One)
    let number: number | undefined;
    if (component.index >= 0 && component.index <= 4) number = component.index;
    else if (component.index >= 100 && component.index <= 130) number = component.index - 100;
    const semtag = number === undefined ? undefined : Object.values(CommonNumberTag).find((tag) => tag.tag === number);
    return semtag ? [getSemtag(semtag, component.id)] : undefined;
  }

  // Tag the em:0 (total) and em:1/em:2/em:3 (phase A/B/C) components of a triphase device (shellypro3em and shelly3em63g3)
  // with the Matter Electrical Measurement namespace, per Device Library § 14.9.6.1 (Electrical Utility Meter Topology)
  // The standard tags describe themselves, so they carry no Label (Matter 1.6.1 Core § 7.19.2.46)
  private addPhaseTagList(component: ShellyComponent): Semtag[] | undefined {
    let tagList: Semtag | undefined;
    if (component.index === 0) tagList = getSemtag(ElectricalMeasurementTag.Ac);
    else if (component.index === 1) tagList = getSemtag(ElectricalMeasurementTag.AcPhase1);
    else if (component.index === 2) tagList = getSemtag(ElectricalMeasurementTag.AcPhase2);
    else if (component.index === 3) tagList = getSemtag(ElectricalMeasurementTag.AcPhase3);
    return tagList ? [tagList] : undefined;
  }

  private hasElectricalMeasurements(shelly: ShellyDevice, component: ShellyComponent): boolean {
    // Check if PowerMetering is enabled
    if (isValidArray(this.config.entityBlackList, 1) && this.config.entityBlackList.includes('PowerMeter')) {
      return false;
    }
    // Check if the component has electricalSensor
    if (component.hasProperty('voltage') || component.hasProperty('current') || component.hasProperty('apower') || component.hasProperty('aenergy')) {
      return true;
    }
    return false;
  }

  // Add electrical measurements to the child endpoint of the switch light cover component
  private addElectricalMeasurements(device: MatterbridgeEndpoint, endpoint: MatterbridgeEndpoint, shelly: ShellyDevice, component: ShellyComponent): void {
    // Check if PowerMetering is enabled
    if (!this.validateEntity(shelly.id, 'PowerMeter')) return;
    // Add the Matter 1.3 electricalSensor device type and the PowerTopology, ElectricalPowerMeasurement and ElectricalEnergyMeasurement clusters on the same endpoint
    if (component.hasProperty('voltage') || component.hasProperty('current') || component.hasProperty('apower') || component.hasProperty('aenergy')) {
      shelly.log.debug(`Adding ElectricalPowerMeasurement and ElectricalEnergyMeasurement clusters to endpoint ${hk}${endpoint.name}${db} component ${hk}${component.id}${db}`);
      endpoint.createDefaultPowerTopologyClusterServer();
      endpoint.createDefaultElectricalPowerMeasurementClusterServer();
      endpoint.createDefaultElectricalEnergyMeasurementClusterServer();
    }
  }

  private async saveStoredDevices(): Promise<boolean> {
    if (!this.nodeStorage) {
      this.log.error('NodeStorage is not initialized');
      return false;
    }
    this.log.debug(`Saving ${CYAN}${this.storedDevices.size}${db} discovered Shelly devices to the storage`);
    await this.nodeStorage.set<DiscoveredDevice[]>('DeviceIdentifiers', Array.from(this.storedDevices.values()));
    return true;
  }

  private async loadStoredDevices(): Promise<boolean> {
    if (!this.nodeStorage) {
      this.log.error('NodeStorage is not initialized');
      return false;
    }
    const storedDevices = await this.nodeStorage.get<DiscoveredDevice[]>('DeviceIdentifiers', []);
    for (const device of storedDevices) this.storedDevices.set(device.id, device);
    this.log.debug(`Loaded ${CYAN}${this.storedDevices.size}${db} discovered Shelly devices from the storage`);
    return true;
  }

  // Called from onStart to add a device from storedDevice, from discovered shelly event and from onAction()
  private async addDevice(deviceId: string, host: string, port = 80): Promise<ShellyDevice | undefined> {
    if (this.shelly.hasDevice(deviceId) || this.shelly.devices.some((device) => device.host === host && device.port === port)) {
      this.log.info(`Shelly device ${hk}${deviceId}${nf} host ${zb}${host}${nf} already added`);
      return undefined;
    }
    this.log.info(`Adding shelly device ${hk}${deviceId}${nf} host ${zb}${host}${nf} port ${CYAN}${port}${nf}`);
    const log = new AnsiLogger({ logName: deviceId, logTimestampFormat: TimestampFormat.TIME_MILLIS, logLevel: this.log.logLevel });
    const cacheFileName = path.join(this.matterbridge.matterbridgePluginDirectory, 'matterbridge-shelly', `${deviceId}.json`);
    let device: ShellyDevice | undefined;

    let loadFromCache = true;
    if (isValidArray(this.config.nocacheList, 1) && this.config.nocacheList.includes(deviceId)) {
      loadFromCache = false;
      this.log.debug(`Adding with nocacheList Shelly device ${hk}${deviceId}${db} host ${zb}${host}${db}`);
    }
    if (this.changedDevices.has(deviceId)) {
      this.changedDevices.delete(deviceId);
      loadFromCache = false;
      this.log.debug(`Adding with changedDevices Shelly device ${hk}${deviceId}${db} host ${zb}${host}${db}`);
    }

    if (loadFromCache && fs.existsSync(cacheFileName)) {
      this.log.info(`Loading from cache Shelly device ${hk}${deviceId}${nf} host ${zb}${host}${nf} port ${CYAN}${port}${nf}`);
      device = await ShellyDevice.create(this.shelly, log, cacheFileName, port);
      if (device) {
        this.log.info(`Loaded from cache Shelly device ${hk}${deviceId}${nf} host ${zb}${host}${nf}`);
        device.setHost(host, port); // Set the real host for device and wsClient
        device.cached = true;
        device.online = true;
      }
    } else {
      this.log.info(`Creating Shelly device ${hk}${deviceId}${nf} host ${zb}${host}${nf}`);
      device = await ShellyDevice.create(this.shelly, log, host, port);
      if (device) {
        this.log.info(`Created Shelly device ${hk}${deviceId}${nf} host ${zb}${host}${nf}`);
        await device.saveDevicePayloads(this.shelly.dataPath);
      } else {
        // This fix when the device is not reachable but the cache file exist: like config changed from sleep mode devices
        if (fs.existsSync(cacheFileName)) {
          device = await ShellyDevice.create(this.shelly, log, cacheFileName, port);
          if (device) {
            this.log.info(`Loaded from cache (device unreachable) Shelly device ${hk}${deviceId}${nf} host ${zb}${host}${nf}`);
            device.setHost(host, port); // Set the real host for device and wsClient
            device.cached = true;
            device.online = true;
          }
        }
      }
    }
    if (!device) {
      this.log.error(
        `Failed to create Shelly device ${hk}${deviceId}${er} host ${zb}${host}${er} (loadFromCache: ${loadFromCache} cacheFileExist: ${fs.existsSync(cacheFileName)})`,
      );
      return undefined;
    }

    // Set the device in the selectDevice map for the frontend device selection
    this.setSelectDevice(device.id, device.name, `${port === 443 ? 'https' : 'http'}://${host}:${port}`, 'wifi');

    // Destroy the device if it is not a gateway device and it is not validated
    if (!this.gatewayDevices.has(device.id) && !this.validateDevice([device.id, device.mac, device.name])) {
      device.destroy();
      return undefined;
    }

    log.logName = device.name ?? device.id;
    await this.shelly.addDevice(device);
    return device;
  }

  private async addBluDevice(
    gateway: ShellyDevice,
    bthomeDevice: {
      id: number;
      key: string;
      name: string;
      addr: string;
      model: string;
      type: string;
      blutrv_id: number;
      packet_id: number;
      rssi: number;
      last_updated_ts: number;
    },
  ): Promise<void> {
    this.log.info(
      `- ${idn}${bthomeDevice.name}${rs}${nf} address ${CYAN}${bthomeDevice.addr}${nf} id ${CYAN}${bthomeDevice.id}${nf} ` +
        `model ${CYAN}${bthomeDevice.model}${nf} (${CYAN}${bthomeDevice.type}${nf})`,
    );
    let definition: AtLeastOne<DeviceTypeDefinition> | undefined;
    if (bthomeDevice.model === 'Shelly BLU DoorWindow' || bthomeDevice.model === 'Shelly BLU DoorWindow ZB') definition = [bridgedNode, powerSource];
    else if (bthomeDevice.model === 'Shelly BLU Motion' || bthomeDevice.model === 'Shelly BLU Motion ZB') definition = [bridgedNode, powerSource];
    else if (bthomeDevice.model === 'Shelly BLU Button1' || bthomeDevice.model === 'Shelly BLU Button Tough 1 ZB') definition = [genericSwitch, bridgedNode, powerSource];
    else if (bthomeDevice.model === 'Shelly BLU HT' || bthomeDevice.model === 'Shelly BLU H&T ZB' || bthomeDevice.model === 'Shelly BLU H&T Display ZB')
      definition = [bridgedNode, powerSource];
    else if (bthomeDevice.model === 'Shelly BLU RC Button 4' || bthomeDevice.model === 'Shelly BLU RC Button 4 ZB') definition = [bridgedNode, powerSource];
    else if (bthomeDevice.model === 'Shelly BLU Wall Switch 4' || bthomeDevice.model === 'Shelly BLU Wall Switch 4 ZB') definition = [bridgedNode, powerSource];
    else if (bthomeDevice.model === 'Shelly BLU Trv') definition = [thermostat, bridgedNode, powerSource];
    else this.log.error(`Shelly device ${hk}${gateway.id}${er} host ${zb}${gateway.host}${er} has an unknown BLU device model ${CYAN}${bthomeDevice.model}${nf}`);
    // Check if the BLU device is already registered
    if (this.bluBridgedDevices.has(bthomeDevice.addr)) {
      this.log.warn(`BLU device ${idn}${bthomeDevice.name}${rs}${wr} address ${CYAN}${bthomeDevice.addr}${wr} already registered with another ble gateway.`);
      return;
    }
    if (definition) {
      const mbDevice = new MatterbridgeEndpoint(definition, { id: bthomeDevice.name }, this.config.debug);
      this.bluBridgedDevices.set(bthomeDevice.addr, mbDevice);
      mbDevice.configUrl = `${gateway.port === 443 ? 'https' : 'http'}://${gateway.host}:${gateway.port}`;
      mbDevice.createDefaultBridgedDeviceBasicInformationClusterServer(
        bthomeDevice.name,
        bthomeDevice.addr + (this.postfix ? '-' + this.postfix : ''),
        0xfff1,
        'Shelly',
        bthomeDevice.model,
      );
      if (bthomeDevice.model === 'Shelly BLU DoorWindow' || bthomeDevice.model === 'Shelly BLU DoorWindow ZB') {
        mbDevice.createDefaultPowerSourceReplaceableBatteryClusterServer();
        void mbDevice.addFixedLabel('composed', 'Sensor');
        mbDevice.addChildDeviceTypeWithClusterServer('Contact', [contactSensor], [], undefined, this.config.debug);
        if (this.validateEntity(bthomeDevice.addr, 'Illuminance')) mbDevice.addChildDeviceTypeWithClusterServer('Illuminance', [lightSensor], [], undefined, this.config.debug);
      } else if (bthomeDevice.model === 'Shelly BLU Motion' || bthomeDevice.model === 'Shelly BLU Motion ZB') {
        mbDevice.createDefaultPowerSourceReplaceableBatteryClusterServer();
        void mbDevice.addFixedLabel('composed', 'Sensor');
        mbDevice.addChildDeviceTypeWithClusterServer('Motion', [occupancySensor], [], undefined, this.config.debug);
        if (this.validateEntity(bthomeDevice.addr, 'Illuminance')) mbDevice.addChildDeviceTypeWithClusterServer('Illuminance', [lightSensor], [], undefined, this.config.debug);
        if (this.validateEntity(bthomeDevice.addr, 'Button')) mbDevice.addChildDeviceTypeWithClusterServer('Button', [genericSwitch], [], undefined, this.config.debug);
      } else if (bthomeDevice.model === 'Shelly BLU Button1' || bthomeDevice.model === 'Shelly BLU Button Tough 1 ZB') {
        mbDevice.createDefaultPowerSourceReplaceableBatteryClusterServer();
        mbDevice.createDefaultSwitchClusterServer();
      } else if (bthomeDevice.model === 'Shelly BLU HT' || bthomeDevice.model === 'Shelly BLU H&T ZB' || bthomeDevice.model === 'Shelly BLU H&T Display ZB') {
        mbDevice.createDefaultPowerSourceReplaceableBatteryClusterServer();
        void mbDevice.addFixedLabel('composed', 'Sensor');
        mbDevice.addChildDeviceTypeWithClusterServer('Temperature', [temperatureSensor], [], undefined, this.config.debug);
        mbDevice.addChildDeviceTypeWithClusterServer('Humidity', [humiditySensor], [], undefined, this.config.debug);
        if (this.validateEntity(bthomeDevice.addr, 'Button')) mbDevice.addChildDeviceTypeWithClusterServer('Button', [genericSwitch], [], undefined, this.config.debug);
      } else if (bthomeDevice.model === 'Shelly BLU RC Button 4' || bthomeDevice.model === 'Shelly BLU RC Button 4 ZB') {
        mbDevice.createDefaultPowerSourceReplaceableBatteryClusterServer();
        void mbDevice.addFixedLabel('composed', 'Input');
        mbDevice.addChildDeviceTypeWithClusterServer('Button0', [genericSwitch], [Switch.id], { tagList: [getSemtag(CommonNumberTag.Zero, 'Button0')] }, this.config.debug);
        mbDevice.addChildDeviceTypeWithClusterServer('Button1', [genericSwitch], [Switch.id], { tagList: [getSemtag(CommonNumberTag.One, 'Button1')] }, this.config.debug);
        mbDevice.addChildDeviceTypeWithClusterServer('Button2', [genericSwitch], [Switch.id], { tagList: [getSemtag(CommonNumberTag.Two, 'Button2')] }, this.config.debug);
        mbDevice.addChildDeviceTypeWithClusterServer('Button3', [genericSwitch], [Switch.id], { tagList: [getSemtag(CommonNumberTag.Three, 'Button3')] }, this.config.debug);
      } else if (bthomeDevice.model === 'Shelly BLU Wall Switch 4' || bthomeDevice.model === 'Shelly BLU Wall Switch 4 ZB') {
        mbDevice.createDefaultPowerSourceReplaceableBatteryClusterServer();
        void mbDevice.addFixedLabel('composed', 'Input');
        mbDevice.addChildDeviceTypeWithClusterServer('Button0', [genericSwitch], [Switch.id], { tagList: [getSemtag(CommonNumberTag.Zero, 'Button0')] }, this.config.debug);
        mbDevice.addChildDeviceTypeWithClusterServer('Button1', [genericSwitch], [Switch.id], { tagList: [getSemtag(CommonNumberTag.One, 'Button1')] }, this.config.debug);
        mbDevice.addChildDeviceTypeWithClusterServer('Button2', [genericSwitch], [Switch.id], { tagList: [getSemtag(CommonNumberTag.Two, 'Button2')] }, this.config.debug);
        mbDevice.addChildDeviceTypeWithClusterServer('Button3', [genericSwitch], [Switch.id], { tagList: [getSemtag(CommonNumberTag.Three, 'Button3')] }, this.config.debug);
      } else if (bthomeDevice.model === 'Shelly BLU Trv') {
        mbDevice.createDefaultPowerSourceReplaceableBatteryClusterServer(100, PowerSource.BatChargeLevel.Ok, 3000, 'Type AA', 2);
        mbDevice.createDefaultIdentifyClusterServer();
        mbDevice.createDefaultHeatingThermostatClusterServer(undefined, undefined, 4, 30);
        mbDevice.subscribeAttribute(
          Thermostat.id,
          'systemMode',
          (newValue: number, oldValue: number) => {
            if (
              isValidNumber(newValue, Thermostat.SystemMode.Off, Thermostat.SystemMode.Heat) &&
              isValidNumber(oldValue, Thermostat.SystemMode.Off, Thermostat.SystemMode.Heat) &&
              newValue !== oldValue
            ) {
              mbDevice.log.info(`Thermostat systemMode changed from ${oldValue} to ${newValue}`);
              if (oldValue === Thermostat.SystemMode.Heat && newValue === Thermostat.SystemMode.Off) {
                if (gateway.thermostatSystemModeTimeout) clearTimeout(gateway.thermostatSystemModeTimeout);
                gateway.thermostatSystemModeTimeout = setTimeout(() => {
                  void mbDevice.setAttribute(Thermostat.id, 'systemMode', Thermostat.SystemMode.Heat, mbDevice.log);
                }, 5000);
              }
            }
          },
          mbDevice.log,
        );
        mbDevice.subscribeAttribute(
          Thermostat.id,
          'occupiedHeatingSetpoint',
          (newValue: number, oldValue: number) => {
            if (isValidNumber(newValue, 4 * 100, 30 * 100) && isValidNumber(oldValue, 4 * 100, 30 * 100) && newValue !== oldValue) {
              mbDevice.log.info(`Thermostat occupiedHeatingSetpoint changed from ${oldValue / 100} to ${newValue / 100}`);
              if (gateway.thermostatSetpointTimeout) clearTimeout(gateway.thermostatSetpointTimeout);
              gateway.thermostatSetpointTimeout = setTimeout(() => {
                mbDevice.log.info(`Setting thermostat occupiedHeatingSetpoint to ${newValue / 100}`);
                // http://192.168.1.164/rpc/BluTrv.Call?id=201&method=Trv.SetTarget&params={id:0,target_C:19}
                void shellyFetch(this.shelly, mbDevice.log, gateway.host, gateway.port, 'BluTrv.Call', {
                  id: bthomeDevice.blutrv_id,
                  method: 'Trv.SetTarget',
                  params: { id: 0, target_C: newValue / 100 },
                });
              }, 5000);
            }
          },
          mbDevice.log,
        );
      }
      mbDevice.addRequiredClusterServers();
      try {
        await this.registerDevice(mbDevice);
        mbDevice.log.logName = bthomeDevice.name;
      } catch (error) {
        this.log.error(
          `Shelly device ${hk}${gateway.id}${er} host ${zb}${gateway.host}${er} failed to register BLU device ${idn}${bthomeDevice.name}${rs}${er}: ${getErrorMessage(error)}`,
        );
      }
    }
  }
}

const baseSchema = {
  title: 'Matterbridge shelly plugin',
  description: 'matterbridge-shelly v. 0.0.1 by https://github.com/Luligu',
  type: 'object',
  properties: {
    name: {
      'description': 'Plugin name',
      'type': 'string',
      'readOnly': true,
      'ui:widget': 'hidden',
    },
    type: {
      'description': 'Plugin type',
      'type': 'string',
      'readOnly': true,
      'ui:widget': 'hidden',
    },
    username: {
      description: 'Username for password protected shelly devices (used only for gen 1 devices).',
      type: 'string',
    },
    password: {
      'description': 'Password for password protected shelly devices (must be unique for all the devices).',
      'type': 'string',
      'ui:widget': 'password',
    },
    whiteList: {
      description:
        'Only the devices in the list will be exposed. Use the device id (e.g. shellyplus2pm-5443B23D81F8) or BLU addr (i.e. 7c:c6:b6:65:2d:87). If the list is empty, all the devices will be exposed.',
      type: 'array',
      items: {
        type: 'string',
      },
      uniqueItems: true,
      selectFrom: 'serial',
    },
    blackList: {
      description:
        'The devices in the list will not be exposed. Use the device id (e.g. shellyplus2pm-5443B23D81F8) or BLU addr (i.e. 7c:c6:b6:65:2d:87). If the list is empty, no devices will be excluded.',
      type: 'array',
      items: {
        type: 'string',
      },
      uniqueItems: true,
      selectFrom: 'serial',
    },
    expertMode: {
      description: 'Enable the expert mode for the plugin configuration (restart required)',
      type: 'boolean',
      default: false,
    },
  },
};
