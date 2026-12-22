/**
 * @file src/updateHandler.ts
 * @description This file contains the commandHandler for ShellyPlatform.
 * @author Luca Liguori
 * @created 2024-12-03
 * @version 1.2.0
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

/* oxlint-disable complexity */
/* oxlint-disable no-param-reassign */

import type { MatterbridgeEndpoint } from 'matterbridge';
import { db, debugStringify, dn, er, hk, idn, or, rs, YELLOW, zb } from 'matterbridge/logger';
import {
  BooleanState,
  ColorControl,
  ElectricalEnergyMeasurement,
  ElectricalPowerMeasurement,
  IlluminanceMeasurement,
  LevelControl,
  OccupancySensing,
  OnOff,
  PowerSource,
  RelativeHumidityMeasurement,
  SmokeCoAlarm,
  TemperatureMeasurement,
  Thermostat,
  WindowCovering,
} from 'matterbridge/matter/clusters';
import { isValidArray, isValidBoolean, isValidNumber, isValidObject, isValidString, kelvinToMired } from 'matterbridge/utils';

import { matterToShelly, rgbToMatterHueSaturation, shellyToMatter } from './helpers.js';
import type { ShellyPlatform } from './module.js';
import { isLightComponent, isSwitchComponent } from './shellyComponent.js';
import type { ShellyDevice } from './shellyDevice.js';
import type { ShellyData, ShellyDataType } from './shellyTypes.js';

/**
 * Report the Shelly light's native temperature and color mode together.
 *
 * @param {MatterbridgeEndpoint} endpoint - The bridged light endpoint.
 * @param {ShellyDataType} temperature - The Shelly temperature in kelvin. Values outside the Shelly protocol range are ignored.
 * @param {ShellyDevice} device - The Shelly device that reported the temperature.
 * @returns {Promise<void>} Resolves after applying the temperature within the advertised Matter bounds.
 */
export async function updateShellyColorTemperature(endpoint: MatterbridgeEndpoint, temperature: ShellyDataType, device: ShellyDevice): Promise<void> {
  if (!isValidNumber(temperature, 2700, 6500) || !endpoint.hasClusterServer(ColorControl)) return;

  const minMireds = endpoint.getAttribute(ColorControl, 'colorTempPhysicalMinMireds');
  const maxMireds = endpoint.getAttribute(ColorControl, 'colorTempPhysicalMaxMireds');
  if (minMireds === undefined || maxMireds === undefined) return;

  const colorTemperatureMireds = Math.min(maxMireds, Math.max(minMireds, kelvinToMired(temperature)));
  endpoint.log.debug(`ColorTemp for ${device.model}: colorTemperature:${temperature} => colorTemperatureMireds:${colorTemperatureMireds}`);
  await endpoint.setCluster(
    ColorControl,
    { colorMode: ColorControl.ColorMode.ColorTemperatureMireds, enhancedColorMode: ColorControl.EnhancedColorMode.ColorTemperatureMireds, colorTemperatureMireds },
    device.log,
  );
}

/**
 * Get all the endpoints at any depth below the given endpoint, each parent before its children.
 *
 * @param {MatterbridgeEndpoint} endpoint - The endpoint whose descendants are collected.
 * @returns {MatterbridgeEndpoint[]} The descendants, without the endpoint itself.
 */
export function getDescendantEndpoints(endpoint: MatterbridgeEndpoint): MatterbridgeEndpoint[] {
  return endpoint.getChildEndpoints().flatMap((child) => [child, ...getDescendantEndpoints(child)]);
}

/**
 * Find a child endpoint by id at any depth below the device, so nested endpoints (the triphase em:1/em:2/em:3 phases under em:0) are found too.
 *
 * @param {MatterbridgeEndpoint} endpoint - The endpoint whose descendants are searched.
 * @param {string} id - The id of the child endpoint to find.
 * @returns {MatterbridgeEndpoint | undefined} The first matching descendant, or undefined when none matches.
 */
export function findChildEndpointById(endpoint: MatterbridgeEndpoint, id: string): MatterbridgeEndpoint | undefined {
  for (const child of endpoint.getChildEndpoints()) {
    if (child.id === id) return child;
    const nested = findChildEndpointById(child, id);
    if (nested) return nested;
  }
  return undefined;
}

/**
 * Handles updates from Shelly devices and updates the corresponding Matterbridge endpoint.
 *
 * @param {ShellyPlatform} platform - The Shelly platform instance.
 * @param {MatterbridgeEndpoint} matterbridgeDevice - The Matterbridge endpoint for the device.
 * @param {ShellyDevice} shellyDevice - The Shelly device instance.
 * @param {string} component - The component name to update.
 * @param {string} property - The property name to update.
 * @param {ShellyDataType} value - The new value for the property.
 * @param {string} [endpointName] - The name of the endpoint to update (optional).
 * @returns {void}
 */
export function shellyUpdateHandler(
  platform: ShellyPlatform,
  matterbridgeDevice: MatterbridgeEndpoint,
  shellyDevice: ShellyDevice,
  component: string,
  property: string,
  value: ShellyDataType,
  endpointName?: string,
): void {
  let endpoint: MatterbridgeEndpoint | undefined;
  if (endpointName === 'PowerSource') endpoint = matterbridgeDevice;
  endpoint ??= findChildEndpointById(matterbridgeDevice, endpointName ?? component);
  endpoint ??= findChildEndpointById(matterbridgeDevice, component.replace(':', ''));
  if (!endpoint) {
    shellyDevice.log.debug(`shellyUpdateHandler error: endpoint ${component} not found for shelly device ${dn}${shellyDevice?.id}${db}`);
    return;
  }
  const shellyComponent = shellyDevice.getComponent(component);
  if (!shellyComponent) {
    shellyDevice.log.debug(`shellyUpdateHandler error: component ${component} not found for shelly device ${dn}${shellyDevice?.id}${db}`);
    return;
  }
  shellyDevice.log.info(
    `${db}Shelly message for device ${idn}${shellyDevice.id}${rs}${db} ` +
      `${hk}${shellyComponent.name}${db}:${hk}${component}${db}:${zb}${property}${db}:${YELLOW}${value !== null && typeof value === 'object' ? debugStringify(value) : value}${rs}`,
  );
  // Update state
  if ((isLightComponent(shellyComponent) || isSwitchComponent(shellyComponent)) && property === 'state' && isValidBoolean(value)) {
    void endpoint.setAttribute(OnOff.id, 'onOff', value, shellyDevice.log);
  }
  // Update brightness: skip the echo of a Level() already sent, so the exact Matter level is kept (i.e. level 1 sent as 1% would come back as 3)
  if (isLightComponent(shellyComponent) && (property === 'gain' || property === 'brightness') && isValidNumber(value, 0, 100)) {
    const currentLevel = endpoint.getAttribute(LevelControl, 'currentLevel');
    if (typeof currentLevel !== 'number' || matterToShelly(currentLevel) !== value) {
      void endpoint.setAttribute(LevelControl.id, 'currentLevel', shellyToMatter(value), shellyDevice.log);
    }
  }
  // Update color gen 1
  if (isLightComponent(shellyComponent) && ['red', 'green', 'blue'].includes(property) && isValidNumber(value, 0, 255)) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const red = property === 'red' ? value : (shellyComponent.getValue('red') as number);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const green = property === 'green' ? value : (shellyComponent.getValue('green') as number);
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const blue = property === 'blue' ? value : (shellyComponent.getValue('blue') as number);
    const { hue, saturation } = rgbToMatterHueSaturation({ r: red, g: green, b: blue });
    matterbridgeDevice.log.debug(`ColorRgbToHsv: R:${red} G:${green} B:${blue} => Hue:${hue} Saturation:${saturation}`);
    if (shellyDevice.colorUpdateTimeout) clearTimeout(shellyDevice.colorUpdateTimeout);
    shellyDevice.colorUpdateTimeout = setTimeout(() => {
      // White and gray have no hue: with saturation 0 the current hue is kept, so a following saturation command starts from the hue the controller set
      if (saturation > 0) void endpoint?.setAttribute(ColorControl.id, 'currentHue', hue, shellyDevice.log);
      /* v8 ignore next cause saturation is always clamped to 0-254 by rgbToMatterHueSaturation(), so it is always a valid number */
      if (isValidNumber(saturation, 0, 254)) void endpoint?.setAttribute(ColorControl.id, 'currentSaturation', saturation, shellyDevice.log);
      // Matter 1.6.1 Application Cluster § 3.2.7.13: a new ColorMode value is copied to EnhancedColorMode
      void endpoint?.setAttribute(ColorControl.id, 'colorMode', ColorControl.ColorMode.CurrentHueAndCurrentSaturation, shellyDevice.log);
      void endpoint?.setAttribute(ColorControl.id, 'enhancedColorMode', ColorControl.EnhancedColorMode.CurrentHueAndCurrentSaturation, shellyDevice.log);
    }, shellyDevice.colorUpdateTimeoutMs).unref();
  }
  // Report native color temperature from Gen 1 (temp) and Gen 2+ (ct).
  // A Gen 1 light in its color profile keeps the hue and saturation mode, as in onConfigure(): its temp update is not reported.
  if (isLightComponent(shellyComponent) && (property === 'ct' || (property === 'temp' && shellyDevice.profile !== 'color'))) {
    void updateShellyColorTemperature(endpoint, value, shellyDevice);
  }
  // Update color gen 2+
  if (
    isLightComponent(shellyComponent) &&
    property === 'rgb' &&
    isValidArray(value, 3, 3) &&
    isValidNumber(value[0], 0, 255) &&
    isValidNumber(value[1], 0, 255) &&
    isValidNumber(value[2], 0, 255)
  ) {
    const { hue, saturation } = rgbToMatterHueSaturation({ r: value[0], g: value[1], b: value[2] });
    matterbridgeDevice.log.debug(`ColorRgbToHsv: R:${value[0]} G:${value[1]} B:${value[2]} => Hue:${hue} Saturation:${saturation}`);
    // White and gray have no hue: with saturation 0 the current hue is kept, so a following saturation command starts from the hue the controller set
    if (saturation > 0) void endpoint.setAttribute(ColorControl.id, 'currentHue', hue, shellyDevice.log);
    /* v8 ignore next cause saturation is always clamped to 0-254 by rgbToMatterHueSaturation(), so it is always a valid number */
    if (isValidNumber(saturation, 0, 254)) void endpoint.setAttribute(ColorControl.id, 'currentSaturation', saturation, shellyDevice.log);
    // Matter 1.6.1 Application Cluster § 3.2.7.13: a new ColorMode value is copied to EnhancedColorMode
    void endpoint.setAttribute(ColorControl.id, 'colorMode', ColorControl.ColorMode.CurrentHueAndCurrentSaturation, shellyDevice.log);
    void endpoint.setAttribute(ColorControl.id, 'enhancedColorMode', ColorControl.EnhancedColorMode.CurrentHueAndCurrentSaturation, shellyDevice.log);
  }
  // Update Input component with state
  if (shellyComponent.name === 'Input' && property === 'state' && isValidBoolean(value)) {
    if (platform.config.inputContactList?.includes(shellyDevice.id)) {
      void endpoint.setAttribute(BooleanState.id, 'stateValue', value, shellyDevice.log);
    }
    if (platform.config.inputMomentaryList?.includes(shellyDevice.id) && value) {
      void endpoint.triggerSwitchEvent('Single', shellyDevice.log);
    }
    if (platform.config.inputLatchingList?.includes(shellyDevice.id)) {
      void endpoint.triggerSwitchEvent(value ? 'Press' : 'Release', shellyDevice.log);
    }
  }
  // Update Input component with event for Gen 1 devices
  if (shellyComponent.name === 'Input' && property === 'event_cnt' && isValidNumber(value) && shellyComponent.hasProperty('event')) {
    /* v8 ignore next cause a Gen 1 Input endpoint is only ever created when the device is on the inputMomentaryList (see module.ts), so this check is always true here */
    if (platform.config.inputMomentaryList?.includes(shellyDevice.id)) {
      const event = shellyComponent.getValue('event');
      if (!isValidString(event, 1)) return;
      if (event === 'S') {
        void endpoint.triggerSwitchEvent('Single', shellyDevice.log);
      }
      if (event === 'SS') {
        void endpoint.triggerSwitchEvent('Double', shellyDevice.log);
      }
      if (event === 'L') {
        void endpoint.triggerSwitchEvent('Long', shellyDevice.log);
      }
    }
  }
  // The smoke alarm child endpoints carry their own PowerSource (Matter 1.6.1 Device Library § 7.9.4): keep them in sync with the bridged node
  // With the PowerSource entity blacklisted the bridged node has no PowerSource, so only the smoke alarm endpoints are updated
  const powerSourceEndpoints =
    endpointName === 'PowerSource' ? [endpoint, ...matterbridgeDevice.getChildEndpoints()].filter((target) => target.hasClusterServer(PowerSource.id)) : [endpoint];
  // Update for Battery
  if (shellyComponent.name === 'Battery' && property === 'level' && isValidNumber(value, 0, 100)) {
    for (const target of powerSourceEndpoints) {
      void target.setAttribute(PowerSource.id, 'batPercentRemaining', Math.min(Math.max(value * 2, 0), 200), shellyDevice.log);
      if (value < 10) void target.setAttribute(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Critical, shellyDevice.log);
      else if (value < 20) void target.setAttribute(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Warning, shellyDevice.log);
      else void target.setAttribute(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Ok, shellyDevice.log);
    }
  }
  if (shellyComponent.name === 'Battery' && property === 'voltage' && isValidNumber(value, 0)) {
    for (const target of powerSourceEndpoints) void target.setAttribute(PowerSource.id, 'batVoltage', value * 1000, shellyDevice.log);
  }
  if (shellyComponent.name === 'Battery' && property === 'charging' && isValidNumber(value)) {
    void endpoint.setAttribute(PowerSource.id, 'batChargeState', value ? PowerSource.BatChargeState.IsCharging : PowerSource.BatChargeState.IsNotCharging, matterbridgeDevice.log);
  }
  // Update for Devicepower
  if (shellyComponent.name === 'Devicepower' && property === 'battery' && isValidObject(value, 2)) {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const battery = value as { V: number; percent: number };
    if (isValidNumber(battery.V, 0, 12) && isValidNumber(battery.percent, 0, 100)) {
      for (const target of powerSourceEndpoints) {
        void target.setAttribute(PowerSource.id, 'batPercentRemaining', battery.percent * 2, shellyDevice.log);
        if (battery.percent < 10) void target.setAttribute(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Critical, shellyDevice.log);
        else if (battery.percent < 20) void target.setAttribute(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Warning, shellyDevice.log);
        else void target.setAttribute(PowerSource.id, 'batChargeLevel', PowerSource.BatChargeLevel.Ok, shellyDevice.log);
        void target.setAttribute(PowerSource.id, 'batVoltage', battery.V * 1000, shellyDevice.log);
      }
    }
  }

  // Update for Motion
  if (shellyComponent.name === 'Sensor' && property === 'motion' && isValidBoolean(value)) {
    void endpoint.setAttribute(OccupancySensing.id, 'occupancy', { occupied: value }, shellyDevice.log);
  }
  // Update for Contact
  if (shellyComponent.name === 'Sensor' && property === 'contact_open' && isValidBoolean(value)) {
    void endpoint.setAttribute(BooleanState.id, 'stateValue', !value, shellyDevice.log);
  }
  // Update for Flood Gen 1
  if (shellyComponent.name === 'Flood' && property === 'flood' && isValidBoolean(value)) {
    // void endpoint.setAttribute(BooleanState.id, 'stateValue', !value, shellyDevice.log);
    void endpoint.setAttribute(BooleanState.id, 'stateValue', value, shellyDevice.log); // Water Leak Detector: true = leak, false = no leak
  }
  // Update for Flood Gen 2+
  if (shellyComponent.name === 'Flood' && property === 'alarm' && isValidBoolean(value)) {
    // void endpoint.setAttribute(BooleanState.id, 'stateValue', !value, shellyDevice.log);
    void endpoint.setAttribute(BooleanState.id, 'stateValue', value, shellyDevice.log); // Water Leak Detector: true = leak, false = no leak
  }
  // Update for Gas
  if (shellyComponent.name === 'Gas' && property === 'alarm_state' && isValidString(value)) {
    void endpoint.setAttribute(BooleanState.id, 'stateValue', value === 'none', shellyDevice.log);
  }
  // Update for Smoke (smoke for Gen 1, alarm for Gen 2+)
  if (shellyComponent.name === 'Smoke' && (property === 'smoke' || property === 'alarm') && isValidBoolean(value)) {
    // void endpoint.setAttribute(BooleanState.id, 'stateValue', !value, shellyDevice.log);
    void endpoint.setAttribute(SmokeCoAlarm.id, 'smokeState', value ? SmokeCoAlarm.AlarmState.Critical : SmokeCoAlarm.AlarmState.Normal, shellyDevice.log);
  }
  // Update for Lux
  if (shellyComponent.name === 'Lux' && property === 'value' && isValidNumber(value, 0)) {
    const matterLux = Math.round(Math.max(Math.min(10000 * Math.log10(value), 0xfffe), 0));
    void endpoint.setAttribute(IlluminanceMeasurement.id, 'measuredValue', matterLux, shellyDevice.log);
  }
  // Update for Temperature when has value or tC
  if (shellyComponent.name === 'Temperature' && (property === 'value' || property === 'tC') && isValidNumber(value, -100, 100)) {
    void endpoint.setAttribute(TemperatureMeasurement.id, 'measuredValue', Math.round(value * 100), shellyDevice.log);
  }
  // Update for Humidity when has value or rh
  if (shellyComponent.name === 'Humidity' && (property === 'value' || property === 'rh') && isValidNumber(value, 0, 100)) {
    void endpoint.setAttribute(RelativeHumidityMeasurement.id, 'measuredValue', Math.round(value * 100), shellyDevice.log);
  }
  // Update for Illuminance when has lux
  if (shellyComponent.name === 'Illuminance' && property === 'lux' && isValidNumber(value, 0)) {
    const matterLux = Math.round(Math.max(Math.min(10000 * Math.log10(value), 0xfffe), 0));
    void endpoint.setAttribute(IlluminanceMeasurement.id, 'measuredValue', matterLux, shellyDevice.log);
  }
  // Update for vibration
  if (shellyComponent.name === 'Vibration' && property === 'vibration' && isValidBoolean(value)) {
    if (value) void endpoint.triggerSwitchEvent('Single', shellyDevice.log);
  }
  if (shellyDevice.gen === 1) {
    // Update for Thermostat target_t.enabled (Gen1)
    if (shellyComponent.name === 'Thermostat' && property === 'target_t' && isValidObject(value)) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const target = value as { enabled: boolean; value: number; value_op: number; units: string };
      // oxlint-disable-next-line typescript/no-unnecessary-boolean-literal-compare -- target.enabled is only type-asserted, not runtime-validated, so it may not actually be a boolean
      if (target.enabled === false) void endpoint.setAttribute(Thermostat.id, 'systemMode', Thermostat.SystemMode.Off, shellyDevice.log);
      // oxlint-disable-next-line typescript/no-unnecessary-boolean-literal-compare -- target.enabled is only type-asserted, not runtime-validated, so it may not actually be a boolean
      else if (target.enabled === true) void endpoint.setAttribute(Thermostat.id, 'systemMode', Thermostat.SystemMode.Heat, shellyDevice.log);
      if (isValidNumber(target.value, 4, 31)) void endpoint.setAttribute(Thermostat.id, 'occupiedHeatingSetpoint', target.value * 100, shellyDevice.log);
    }
    // Update for Thermostat tmp.value (Gen1)
    if (shellyComponent.name === 'Thermostat' && property === 'tmp' && isValidObject(value)) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const current = value as { value: number; units: string; is_valid: boolean };
      if (isValidNumber(current.value, -55, 125) && current.is_valid) void endpoint.setAttribute(Thermostat.id, 'localTemperature', current.value * 100, shellyDevice.log);
    }
  } else if (shellyDevice.gen > 1) {
    // Update for Thermostat enable (Gen2+)
    if (shellyComponent.name === 'Thermostat' && property === 'enable' && isValidBoolean(value)) {
      if (!value) void endpoint.setAttribute(Thermostat.id, 'systemMode', Thermostat.SystemMode.Off, shellyDevice.log);
      else if (value && shellyComponent.hasProperty('type') && shellyComponent.getValue('type') === 'heating')
        void endpoint.setAttribute(Thermostat.id, 'systemMode', Thermostat.SystemMode.Heat, shellyDevice.log);
      else if (value && shellyComponent.hasProperty('type') && shellyComponent.getValue('type') === 'cooling')
        void endpoint.setAttribute(Thermostat.id, 'systemMode', Thermostat.SystemMode.Cool, shellyDevice.log);
    }
    // Update for Thermostat current_C (Gen2+)
    if (shellyComponent.name === 'Thermostat' && property === 'current_C' && isValidNumber(value, -100, 100)) {
      void endpoint.setAttribute(Thermostat.id, 'localTemperature', value * 100, shellyDevice.log);
    }
    // Update for Thermostat target_C (Gen2+)
    if (shellyComponent.name === 'Thermostat' && property === 'target_C' && isValidNumber(value, -100, 100)) {
      if (shellyComponent.hasProperty('type') && shellyComponent.getValue('type') === 'heating')
        void endpoint.setAttribute(Thermostat.id, 'occupiedHeatingSetpoint', value * 100, shellyDevice.log);
      if (shellyComponent.hasProperty('type') && shellyComponent.getValue('type') === 'cooling')
        void endpoint.setAttribute(Thermostat.id, 'occupiedCoolingSetpoint', value * 100, shellyDevice.log);
    }
  }
  // Update cover
  if (shellyComponent.name === 'Cover' || shellyComponent.name === 'Roller') {
    // Matter uses 10000 = fully closed   0 = fully opened
    // Shelly uses 0 = fully closed   100 = fully opened

    // Gen 1 has state:open|close|stop current_pos:XXX ==> open means opening, close means closing, stop means stopped
    // Gen 1 open sequence: state:open current_pos:80 state:stop
    // Gen 1 close sequence: state:close current_pos:80 state:stop
    // Gen 1 stop sequence: state:stop current_pos:80

    // Gen 2 has state:open|opening|closed|closing|stopped target_pos:XXX current_pos:XXX ==> open means fully open, closed means fully closed
    // Gen 2 open sequence: state:open state:opening target_pos:88 current_pos:100 state:open
    // Gen 2 close sequence: state:closing target_pos:88 current_pos:95 state:stopped state:close
    // Gen 2 position sequence: state:closing target_pos:88 current_pos:95 state:stopped state:close
    // Gen 2 stop sequence: state:stop current_pos:80 state:stopped
    // Gen 2 state close or open is the position
    if (property === 'state' && isValidString(value, 4)) {
      // Gen 1 devices send stop. Gen 2 devices send stopped.
      if ((shellyDevice.gen === 1 && value === 'stop') || (shellyDevice.gen > 1 && value === 'stopped')) {
        const status = WindowCovering.MovementStatus.Stopped;
        void endpoint.setAttribute(WindowCovering.id, 'operationalStatus', { global: status, lift: status }, shellyDevice.log);
        shellyDevice.coverUpdateTimeout = setTimeout(() => {
          shellyDevice.log.debug(`Setting target position to current position on endpoint ${or}${endpoint?.name}:${endpoint?.number}${db}`);
          const current = endpoint?.getAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths', shellyDevice.log);
          /* v8 ignore next cause is just a safety check, it should never happen that current position is not valid */
          if (!isValidNumber(current, 0, 10000)) {
            matterbridgeDevice.log.error(`Error: current position not found on endpoint ${or}${endpoint?.name}:${endpoint?.number}${er}`);
            return;
          }
          void endpoint?.setAttribute(WindowCovering.id, 'targetPositionLiftPercent100ths', current, shellyDevice.log);
        }, shellyDevice.coverUpdateTimeoutMs).unref();
      }
      // Gen 2 devices send open for fully open
      if (shellyDevice.gen > 1 && value === 'open') {
        void endpoint.setAttribute(WindowCovering.id, 'targetPositionLiftPercent100ths', 0, shellyDevice.log);
        void endpoint.setAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths', 0, shellyDevice.log);
        const status = WindowCovering.MovementStatus.Stopped;
        void endpoint.setAttribute(WindowCovering.id, 'operationalStatus', { global: status, lift: status }, shellyDevice.log);
      }
      // Gen 2 devices send closed for fully closed
      if (shellyDevice.gen > 1 && value === 'closed') {
        void endpoint.setAttribute(WindowCovering.id, 'targetPositionLiftPercent100ths', 10000, shellyDevice.log);
        void endpoint.setAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths', 10000, shellyDevice.log);
        const status = WindowCovering.MovementStatus.Stopped;
        void endpoint.setAttribute(WindowCovering.id, 'operationalStatus', { global: status, lift: status }, shellyDevice.log);
      }
      if ((shellyDevice.gen === 1 && value === 'open') || (shellyDevice.gen > 1 && value === 'opening')) {
        const status = WindowCovering.MovementStatus.Opening;
        void endpoint.setAttribute(WindowCovering.id, 'operationalStatus', { global: status, lift: status }, shellyDevice.log);
      }
      if ((shellyDevice.gen === 1 && value === 'close') || (shellyDevice.gen > 1 && value === 'closing')) {
        const status = WindowCovering.MovementStatus.Closing;
        void endpoint.setAttribute(WindowCovering.id, 'operationalStatus', { global: status, lift: status }, shellyDevice.log);
      }
    } else if (property === 'current_pos' && isValidNumber(value, 0, 100)) {
      const matterPos = 10000 - Math.min(Math.max(Math.round(value * 100), 0), 10000);
      void endpoint.setAttribute(WindowCovering.id, 'currentPositionLiftPercent100ths', matterPos, shellyDevice.log);
    } else if (property === 'target_pos' && isValidNumber(value, 0, 100)) {
      const matterPos = 10000 - Math.min(Math.max(Math.round(value * 100), 0), 10000);
      void endpoint.setAttribute(WindowCovering.id, 'targetPositionLiftPercent100ths', matterPos, shellyDevice.log);
    } else if (property === 'slat_pos' && isValidNumber(value, 0, 100)) {
      // Gen 2+ covers with slat control enabled report the slat position (Shelly 0 = closed 100 = open): the endpoint has the tilt feature.
      // Shelly doesn't report a target slat position, so the target is kept in sync with the reported position.
      const matterTiltPos = 10000 - Math.min(Math.max(Math.round(value * 100), 0), 10000);
      void endpoint.setAttribute(WindowCovering.id, 'currentPositionTiltPercent100ths', matterTiltPos, shellyDevice.log);
      void endpoint.setAttribute(WindowCovering.id, 'targetPositionTiltPercent100ths', matterTiltPos, shellyDevice.log);
    }
    // const statusLookup = ['stopped', 'opening', 'closing', 'unknown'];
  }
  // Update energy from main components (gen 2 devices send power total inside the component not with meter)
  if (['Light', 'Rgb', 'Relay', 'Switch', 'Cover', 'Roller', 'PowerMeter'].includes(shellyComponent.name)) {
    /* v8 ignore next cause is tested elsewhere */
    if (!platform.validateEntity(shellyDevice.id, 'PowerMeter')) return;

    // For triphase devices (shellypro3em and shelly3em63g3) we have em:0 and emdata:0. We add phase A, B and C components as well and we use em:0 as total. The em:1, em:2 and em:3 need to be updated from the em:0 phases.
    if (shellyDevice.profile === 'triphase' && shellyComponent.id === 'em:0') {
      // Set the total current and active power and energy for triphase devices (no voltage on total)
      if (property === 'total_current') property = 'current';
      if (property === 'total_act_power') property = 'act_power';
      if (property === 'total_act') property = 'total_act_energy';
      if (property === 'total_act_ret') property = 'total_act_ret_energy';
      // Set the voltage, current, active power and energy for phase A, B and C for triphase devices
      if (property.startsWith('a_') || property.startsWith('b_') || property.startsWith('c_')) {
        if (property.startsWith('a_')) endpoint = findChildEndpointById(matterbridgeDevice, 'em:1');
        if (property.startsWith('b_')) endpoint = findChildEndpointById(matterbridgeDevice, 'em:2');
        if (property.startsWith('c_')) endpoint = findChildEndpointById(matterbridgeDevice, 'em:3');
        /* v8 ignore next cause is just a safety check, it should never happen that endpoint is not found */
        if (!endpoint) {
          shellyDevice.log.debug(`****shellyUpdateHandler error: endpoint not found for triphase shelly device ${dn}${shellyDevice?.id}${db}`);
          return;
        }
        const originalProperty = property;
        property = property.replace(/^a_/, '').replace(/^b_/, '').replace(/^c_/, '');
        shellyDevice.log.debug(
          `***shellyUpdateHandler property ${originalProperty} remapped to ${endpoint?.id}:${property} for triphase shelly device ${dn}${shellyDevice?.id}${db}`,
        );
      }
    }

    // Gen. 1 devices have: power, total (not all) in PowerMeters and voltage in status (not all)
    // PRO devices have: apower, voltage, freq, current, aenergy.total (wh) and no PowerMeters
    if ((property === 'power' || property === 'apower' || property === 'act_power') && isValidNumber(value, 0)) {
      if (property === 'power' && shellyComponent.id.startsWith('light') && shellyDevice.id.startsWith('shellyrgbw2')) return; // Skip the rest for shellyrgbw2 devices
      const power = Math.round(value * 1000) / 1000;
      void endpoint.setAttribute(ElectricalPowerMeasurement.id, 'activePower', Math.round(power * 1000), shellyDevice.log);
      if (property === 'act_power') return; // Skip the rest for PRO devices
      if (shellyComponent.id.startsWith('emeter')) return; // Skip the rest for em3 devices
      if (shellyComponent.hasProperty('current')) return; // Skip if we have already current reading
      // Check if we have voltage on Gen. 1 devices (eg. Shelly 2.5)
      if (property === 'power' && shellyDevice.hasComponent('sys') && shellyDevice.getComponent('sys')?.hasProperty('voltage')) {
        const voltage = shellyDevice.getComponent('sys')?.getValue('voltage');
        if (isValidNumber(voltage, 10)) {
          void endpoint.setAttribute(ElectricalPowerMeasurement.id, 'voltage', Math.round(voltage * 1000), shellyDevice.log);
          const current = Math.round((value / voltage) * 1000) / 1000;
          void endpoint.setAttribute(ElectricalPowerMeasurement.id, 'activeCurrent', Math.round(current * 1000), shellyDevice.log);
        }
      }
      // Calculate current from power and voltage
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const voltage = shellyComponent.hasProperty('voltage') ? (shellyComponent.getValue('voltage') as number) : undefined;
      /* v8 ignore next */
      if (isValidNumber(voltage, 10)) {
        const current = Math.round((value / voltage) * 1000) / 1000;
        void endpoint.setAttribute(ElectricalPowerMeasurement.id, 'activeCurrent', Math.round(current * 1000), shellyDevice.log);
      }
    }
    // frequency
    if (property === 'freq' && isValidNumber(value, 0, 100)) {
      // Matter ElectricalPowerMeasurement.frequency is expressed in mHz
      const frequency = Math.round(value * 1000);
      void endpoint.setAttribute(ElectricalPowerMeasurement.id, 'frequency', frequency, shellyDevice.log);
      return;
    }
    if (property === 'total' && isValidNumber(value, 0)) {
      const energy = Math.round(value * 1000) / 1000;
      void endpoint.setAttribute(ElectricalEnergyMeasurement.id, 'cumulativeEnergyImported', { energy: Math.round(energy * 1000) }, shellyDevice.log);
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    if (property === 'aenergy' && isValidObject(value) && isValidNumber((value as ShellyData).total, 0)) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const energy = Math.round(((value as ShellyData).total as number) * 1000) / 1000;
      void endpoint.setAttribute(ElectricalEnergyMeasurement.id, 'cumulativeEnergyImported', { energy: Math.round(energy * 1000) }, shellyDevice.log);
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    if (property === 'ret_aenergy' && isValidObject(value) && isValidNumber((value as ShellyData).total, 0)) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const energy = Math.round(((value as ShellyData).total as number) * 1000) / 1000;
      void endpoint.setAttribute(ElectricalEnergyMeasurement.id, 'cumulativeEnergyExported', { energy: Math.round(energy * 1000) }, shellyDevice.log);
    }
    if (property === 'total_act_energy' && isValidNumber(value, 0)) {
      const energy = Math.round(value * 1000) / 1000;
      void endpoint.setAttribute(ElectricalEnergyMeasurement.id, 'cumulativeEnergyImported', { energy: Math.round(energy * 1000) }, shellyDevice.log);
    }
    if (property === 'total_act_ret_energy' && isValidNumber(value, 0)) {
      const energy = Math.round(value * 1000) / 1000;
      void endpoint.setAttribute(ElectricalEnergyMeasurement.id, 'cumulativeEnergyExported', { energy: Math.round(energy * 1000) }, shellyDevice.log);
    }
    if (property === 'voltage' && isValidNumber(value, 0)) {
      void endpoint.setAttribute(ElectricalPowerMeasurement.id, 'voltage', Math.round(value * 1000), shellyDevice.log);
    }
    if (property === 'current' && isValidNumber(value, 0)) {
      void endpoint.setAttribute(ElectricalPowerMeasurement.id, 'activeCurrent', Math.round(value * 1000), shellyDevice.log);
      if (shellyComponent.hasProperty('act_power')) return;
      if (shellyComponent.hasProperty('apower')) return;
      if (shellyComponent.hasProperty('power')) return;
      /* v8 ignore next */
      if (shellyComponent.id.startsWith('emeter')) return; // Skip the rest for em3 devices
      // Calculate power from current and voltage
      /* oxlint-disable-next-line typescript/no-unsafe-type-assertion */ /* v8 ignore next */
      const voltage = shellyComponent.hasProperty('voltage') ? (shellyComponent.getValue('voltage') as number) : undefined;
      /* v8 ignore next */
      if (isValidNumber(voltage, 0)) {
        const power = Math.round(value * voltage * 1000) / 1000;
        void endpoint.setAttribute(ElectricalPowerMeasurement.id, 'activePower', Math.round(power * 1000), shellyDevice.log);
      }
    }
  }
}
