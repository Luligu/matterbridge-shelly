/**
 * @file src/helpers.ts
 * @description This file contains the conversion helpers between the Matter and the Shelly values.
 * @author Luca Liguori
 * @created 2026-12-06
 * @version 1.0.0
 * @license Apache-2.0
 *
 * Copyright 2026 Luca Liguori.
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

import { hsvColorToRgbColor, isValidArray, isValidNumber, type RGB, rgbColorToHsvColor } from 'matterbridge/utils';

import type { ShellyComponent } from './shellyComponent.js';

/**
 * Get the Shelly light's native color temperature range in kelvin.
 *
 * @param {ShellyComponent} component - The Shelly light component.
 * @returns {readonly [number, number]} The ordered Kelvin range, with model defaults for missing or invalid configuration.
 */
export function getShellyColorTemperatureRange(component: ShellyComponent): readonly [number, number] {
  if (component.device.gen === 1) return [component.device.model === 'SHBDUO-1' ? 2700 : 3000, 6500];

  const range = component.getProperty('ct_range')?.value;
  if (isValidArray(range, 2, 2) && isValidNumber(range[0], 2700, 6500) && isValidNumber(range[1], range[0], 6500)) {
    return [range[0], range[1]];
  }
  return [2700, 6500];
}

/**
 * Convert a Matter LevelControl level (1-254) to a Shelly brightness (1-100).
 *
 * @param {number} level - The Matter level.
 * @returns {number} The Shelly brightness, clamped to 1-100.
 */
export function matterToShelly(level: number): number {
  return Math.max(Math.min(Math.round((level / 254) * 100), 100), 1);
}

/**
 * Convert a Shelly brightness (0-100) to a Matter LevelControl level (1-254).
 *
 * @param {number} brightness - The Shelly brightness.
 * @returns {number} The Matter level, clamped to 1-254.
 *
 * @remarks
 * 254 levels map to 100 brightness steps, so the conversion is not lossless: shellyToMatter(matterToShelly(level)) can differ from level
 * (i.e. 1 -> 1% -> 3). Compare with matterToShelly() before updating a level to keep the exact level of an echo.
 */
export function shellyToMatter(brightness: number): number {
  return Math.max(Math.min(Math.round((brightness / 100) * 254), 254), 1);
}

/**
 * Convert a Matter ColorControl CurrentHue and CurrentSaturation (0-254) to the RGB color sent to the Shelly, at full value.
 *
 * @param {number} hue - The Matter hue (0-254).
 * @param {number} saturation - The Matter saturation (0-254).
 * @returns {RGB} The RGB color (0-255).
 */
export function matterHueSaturationToRgb(hue: number, saturation: number): RGB {
  return hsvColorToRgbColor((hue / 254) * 360, (saturation / 254) * 100);
}

/**
 * Convert a Shelly RGB color to a Matter ColorControl CurrentHue and CurrentSaturation (0-254).
 *
 * @param {RGB} rgb - The RGB color (0-255).
 * @returns {{ hue: number; saturation: number }} The Matter hue and saturation, clamped to 0-254.
 */
export function rgbToMatterHueSaturation(rgb: RGB): { hue: number; saturation: number } {
  const hsv = rgbColorToHsvColor(rgb);
  return {
    hue: Math.min(Math.max(Math.round((hsv.h / 360) * 254), 0), 254),
    saturation: Math.min(Math.max(Math.round((hsv.s / 100) * 254), 0), 254),
  };
}
