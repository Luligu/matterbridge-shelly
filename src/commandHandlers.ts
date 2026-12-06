/**
 * @file src/commandHandlers.ts
 * @description This file contains the commandHandler for ShellyPlatform.
 * @author Luca Liguori
 * @created 2024-12-03
 * @version 1.3.0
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

import type { MatterbridgeEndpoint, SubscribeCommandData } from 'matterbridge';
import { db, debugStringify, hk, idn, nf, or, rs, YELLOW } from 'matterbridge/logger';
import { type Identify, OnOff } from 'matterbridge/matter/clusters';
import { isValidArray, isValidNumber, isValidObject } from 'matterbridge/utils';

import { matterToShelly } from './helpers.js';
import type { ShellyComponent, ShellyCoverComponent, ShellyLightComponent, ShellySwitchComponent } from './shellyComponent.js';

/** The commands accepted by the switch command handler. */
export type ShellySwitchCommand = 'On' | 'Off' | 'Toggle';
/** The commands accepted by the light command handler. */
export type ShellyLightCommand = 'On' | 'Off' | 'Toggle' | 'Level' | 'ColorRGB' | 'ColorTemp';
/** The commands accepted by the cover command handler. */
export type ShellyCoverCommand = 'Stop' | 'Open' | 'Close' | 'GoToPosition' | 'GoToTiltPosition';

/** The LevelControl 'with On/Off' commands that couple the OnOff attribute to the level (Matter 1.6.1 Application Cluster § 1.6.4.1.2). Stop with On/Off does not change the OnOff attribute. */
const LEVEL_COMMANDS_WITH_ON_OFF = new Set(['moveToLevelWithOnOff', 'moveWithOnOff', 'stepWithOnOff']);

/**
 * Returns the OnOff state an executed command leaves on a light, from inside a `subscribeCommand()` listener.
 *
 * The light has the OnOff cluster and the LevelControl cluster with the OnOff and Lighting features (dimmableLight and above).
 * The listener runs before the invoke transaction commits, so the effect on receipt of the command is applied to the committed
 * OnOff state that `endpoint.getAttribute()` returns (the state before the command). Matterbridge emits only the executed commands.
 *
 * OnOff cluster (Matter 1.6.1 Application Cluster § 1.5.7):
 * - On (§ 1.5.7.2.1) turns on, Off (§ 1.5.7.1.1) and OffWithEffect (§ 1.5.7.4.3) turn off, Toggle (§ 1.5.7.3.1) inverts the state.
 * - OnWithTimedOff (§ 1.5.7.6.4) turns on: it is not emitted when discarded (AcceptOnlyWhenOn while off) or in the delayed off state.
 * - OnWithRecallGlobalScene (§ 1.5.7.5.1) recalls the global scene and turns on: it is not emitted when discarded (GlobalSceneControl TRUE).
 *
 * LevelControl cluster (Matter 1.6.1 Application Cluster § 1.6):
 * - MoveToLevelWithOnOff, MoveWithOnOff and StepWithOnOff (§ 1.6.4.1.2) turn off when CurrentLevel is at MinLevel and on otherwise.
 *   The CurrentLevel in the listener attributes is already final because Matterbridge does not manage the transitions.
 *   MinLevel is 1 with the Lighting feature (§ 1.6.4.2 and § 1.6.6.4).
 *   With CurrentLevel null (an undefined value, § 1.6.4.2) the coupling cannot apply and the OnOff state is returned unchanged.
 * - StopWithOnOff (§ 1.6.7.4.1) and the commands without On/Off (§ 1.6.4.1.2) leave the OnOff state unchanged.
 *
 * Any other command leaves the OnOff state unchanged.
 *
 * Temporary helper: it will move to matterbridgeEndpointHelpers.
 *
 * @param {SubscribeCommandData} data - The data received by the `subscribeCommand()` listener of a light. Use it only in the synchronous body of the listener.
 * @returns {boolean} The final OnOff state.
 */
export function getFinalOnOff(data: SubscribeCommandData<unknown, object>): boolean {
  const { endpoint, cluster, command } = data;
  const onOff = endpoint.getAttribute(OnOff, 'onOff') === true;
  if (cluster === 'onOff') {
    if (command === 'on' || command === 'onWithTimedOff' || command === 'onWithRecallGlobalScene') return true;
    if (command === 'off' || command === 'offWithEffect') return false;
    if (command === 'toggle') return !onOff;
  }
  if (cluster !== 'levelControl' || !LEVEL_COMMANDS_WITH_ON_OFF.has(command)) return onOff;
  const attributes = data.attributes;
  // CurrentLevel null is an undefined value (Matter 1.6.1 Application Cluster § 1.6.4.2): the coupling cannot apply, the OnOff state is unchanged
  if (!('currentLevel' in attributes) || typeof attributes.currentLevel !== 'number') return onOff;
  // MinLevel SHALL be 1 with the Lighting feature (Matter 1.6.1 Application Cluster § 1.6.6.4)
  const minLevel = 'minLevel' in attributes && typeof attributes.minLevel === 'number' ? attributes.minLevel : 1;
  return attributes.currentLevel > minLevel;
}

/**
 * Handles the identify command for a Shelly device.
 *
 * @param {MatterbridgeDevice} endpoint - The Matterbridge device endpoint.
 * @param {ShellyComponent} component - The Shelly component.
 * @param {Identify.IdentifyRequest} request - The request payload.
 */
export function shellyIdentifyCommandHandler(endpoint: MatterbridgeEndpoint, component: ShellyComponent, request: Identify.IdentifyRequest): void {
  endpoint.log.info(
    `Identify command received for endpoint ${or}${endpoint.name}${nf}:${or}${endpoint.number}${nf} component ${hk}${component.name}${nf}:${hk}${component.id}${nf} request ${debugStringify(request)}`,
  );
}

/**
 * Handles switch commands (On, Off, Toggle) for a Shelly switch component.
 *
 * @param {MatterbridgeDevice} endpoint - The Matterbridge device endpoint.
 * @param {ShellySwitchComponent} switchComponent - The Shelly switch component.
 * @param {ShellySwitchCommand} command - The command to execute (On, Off, Toggle).
 */
export function shellySwitchCommandHandler(endpoint: MatterbridgeEndpoint, switchComponent: ShellySwitchComponent, command: ShellySwitchCommand): void {
  if (command === 'On') switchComponent.On();
  else if (command === 'Off') switchComponent.Off();
  else if (command === 'Toggle') switchComponent.Toggle();
  endpoint.log.info(
    `${db}Sent command ${hk}${switchComponent.name}${db}:${hk}${switchComponent.id}${db}:${hk}${command}()${db} to shelly device ${idn}${switchComponent.device.id}${rs}${db}`,
  );
}

/**
 * Handles light commands (On, Off, Toggle, Level, ColorRGB, ColorTemp) for a Shelly light component.
 *
 * @param {MatterbridgeDevice} endpoint - The Matterbridge device endpoint.
 * @param {ShellyLightComponent} lightComponent - The Shelly light component.
 * @param {ShellyLightCommand} command - The command to execute.
 * @param {boolean} [state] - The optional final on/off state: with the Level command, On() or Off() is sent after Level() (i.e. for moveToLevelWithOnOff, moveWithOnOff and stepWithOnOff).
 * @param {number | null} [level] - The level for the command.
 * @param {{ r: number; g: number; b: number }} [color] - The color for the command.
 * @param {number} [color.r] - The red component of the color.
 * @param {number} [color.g] - The green component of the color.
 * @param {number} [color.b] - The blue component of the color.
 * @param {number} [colorTemp] - The color temperature for the command.
 */
export function shellyLightCommandHandler(
  endpoint: MatterbridgeEndpoint,
  lightComponent: ShellyLightComponent,
  command: ShellyLightCommand,
  state?: boolean,
  level?: number | null,
  color?: { r: number; g: number; b: number },
  colorTemp?: number,
): void {
  // Send On() Off() Toggle() command
  if (command === 'On') lightComponent.On();
  else if (command === 'Off') lightComponent.Off();
  else if (command === 'Toggle') lightComponent.Toggle();
  if (command === 'On' || command === 'Off' || command === 'Toggle')
    endpoint.log.info(
      `${db}Sent command ${hk}${lightComponent.name}${db}:${hk}${lightComponent.id}${db}:${hk}${command}()${db} to shelly device ${idn}${lightComponent.device.id}${rs}${db}`,
    );

  // Send Level() command
  if (command === 'Level' && isValidNumber(level, 1, 254)) {
    const shellyLevel = matterToShelly(level);
    lightComponent.Level(shellyLevel);
    endpoint.log.info(
      `${db}Sent command ${hk}${lightComponent.name}${db}:${hk}${lightComponent.id}${db}:${hk}Level(${YELLOW}${shellyLevel}${hk})${db} to shelly device ${idn}${lightComponent.device.id}${rs}${db}`,
    );
  }

  // Send On() or Off() with the Level() command: a Shelly does not change its on/off state with the brightness alone
  if (command === 'Level' && state !== undefined) {
    if (state) lightComponent.On();
    else lightComponent.Off();
    endpoint.log.info(
      `${db}Sent command ${hk}${lightComponent.name}${db}:${hk}${lightComponent.id}${db}:${hk}${state ? 'On' : 'Off'}()${db} to shelly device ${idn}${lightComponent.device.id}${rs}${db}`,
    );
  }

  // Send ColorRGB() command
  if (command === 'ColorRGB' && isValidObject(color, 3, 3)) {
    color.r = Math.max(Math.min(color.r, 255), 0);
    color.g = Math.max(Math.min(color.g, 255), 0);
    color.b = Math.max(Math.min(color.b, 255), 0);
    lightComponent.ColorRGB(color.r, color.g, color.b);
    endpoint.log.info(
      `${db}Sent command ${hk}${lightComponent.name}${db}:${hk}${lightComponent.id}${db}:${hk}ColorRGB(${YELLOW}${color.r}${hk}, ${YELLOW}${color.g}${hk}, ${YELLOW}${color.b}${hk})${db} to shelly device ${idn}${lightComponent.device.id}${rs}${db}`,
    );
  }

  // Send ColorTemp() command
  if (command === 'ColorTemp' && isValidNumber(colorTemp, 147, 500)) {
    const minColorTemp = 147;
    const maxColorTemp = 500;
    let minTemp = lightComponent.device.model === 'SHBDUO-1' ? 2700 : 3000;
    let maxTemp = 6500;
    if (lightComponent.device.gen > 1 && isValidArray(lightComponent.getProperty('ct_range')?.value, 2, 2)) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const range = lightComponent.getProperty('ct_range')?.value as unknown as number[];
      minTemp = range[0];
      maxTemp = range[1];
    }
    const temp = Math.max(Math.min(Math.round(((colorTemp - minColorTemp) / (maxColorTemp - minColorTemp)) * (minTemp - maxTemp) + maxTemp), maxTemp), minTemp);
    lightComponent.ColorTemp(temp);
    endpoint.log.info(
      `${db}Sent command ${hk}${lightComponent.name}${db}:${hk}${lightComponent.id}${db}:${hk}ColorTemp(for model ${lightComponent.device.model} range ${minTemp}-${maxTemp} ${YELLOW}${colorTemp}${hk}->${YELLOW}${temp}${hk})${db} to shelly device ${idn}${lightComponent.device.id}${rs}${db}`,
    );
  }
}

/**
 * Handles cover commands (Stop, Open, Close, GoToPosition, GoToTiltPosition) for a Shelly cover component.
 *
 * @param {MatterbridgeDevice} endpoint - The Matterbridge device endpoint.
 * @param {ShellyCoverComponent} coverComponent - The Shelly cover component.
 * @param {ShellyCoverCommand} command - The command to execute.
 * @param {number} [pos] - The lift position (0-10000) for GoToPosition or the tilt position (0-10000) for GoToTiltPosition.
 */
export function shellyCoverCommandHandler(endpoint: MatterbridgeEndpoint, coverComponent: ShellyCoverComponent, command: ShellyCoverCommand, pos?: number): void {
  // Matter uses 10000 = fully closed   0 = fully opened
  // Shelly uses 0 = fully closed   100 = fully opened
  if (command === 'Stop') {
    endpoint.log.info(
      `${db}Sent command ${hk}${coverComponent.name}${db}:${hk}${coverComponent.id}${db}:${hk}${command}()${db} to shelly device ${idn}${coverComponent.device.id}${rs}${db}`,
    );
    coverComponent.Stop();
  } else if (command === 'Open') {
    endpoint.log.info(
      `${db}Sent command ${hk}${coverComponent.name}${db}:${hk}${coverComponent.id}${db}:${hk}${command}()${db} to shelly device ${idn}${coverComponent.device.id}${rs}${db}`,
    );
    coverComponent.Open();
  } else if (command === 'Close') {
    endpoint.log.info(
      `${db}Sent command ${hk}${coverComponent.name}${db}:${hk}${coverComponent.id}${db}:${hk}${command}()${db} to shelly device ${idn}${coverComponent.device.id}${rs}${db}`,
    );
    coverComponent.Close();
  } else if (command === 'GoToPosition' && isValidNumber(pos, 0, 10000)) {
    const shellyPos = 100 - Math.max(Math.min(Math.round(pos / 100), 100), 0);
    endpoint.log.info(
      `${db}Sent command ${hk}${coverComponent.name}${db}:${hk}${coverComponent.id}${db}:${hk}${command}(${YELLOW}${shellyPos}${hk})${db} to shelly device ${idn}${coverComponent.device.id}${rs}${db}`,
    );
    coverComponent.GoToPosition(shellyPos);
  } else if (command === 'GoToTiltPosition' && isValidNumber(pos, 0, 10000)) {
    const shellySlatPos = 100 - Math.max(Math.min(Math.round(pos / 100), 100), 0);
    endpoint.log.info(
      `${db}Sent command ${hk}${coverComponent.name}${db}:${hk}${coverComponent.id}${db}:${hk}${command}(${YELLOW}${shellySlatPos}${hk})${db} to shelly device ${idn}${coverComponent.device.id}${rs}${db}`,
    );
    coverComponent.GoToSlatPosition(shellySlatPos);
  }
}
