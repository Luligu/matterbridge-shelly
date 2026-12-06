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

import { isValidArray, isValidNumber, type RGB } from 'matterbridge/utils';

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

// TODO: remove HSV, hsvColorToRgbColor and rgbColorToHsvColor (copies of matterbridge/utils 3.11.7) and import them from 'matterbridge/utils' as soon as Matterbridge 3.11.7 is required.

/**
 * A color in the HSV color space, the model Matter recommends for the ColorControl hue and saturation (the value is left to LevelControl).
 * Matter also allows device specific RGB and white color points, so a device can interpret them differently.
 */
export interface HSV {
  /** The hue in degrees (0-360). */
  h: number;
  /** The saturation in percent (0-100): 0 is white, 100 is fully saturated. */
  s: number;
  /** The value (brightness) in percent (0-100). */
  v: number;
}

/**
 * Converts from HSV to RGB color space.
 *
 * Matter recommends interpreting the ColorControl hue and saturation as HSV: use value 100 and leave the brightness to LevelControl.
 * The hue wraps around (360 and -120 are the same as 0 and 240), saturation and value are clamped to 0-100,
 * and a non-finite hue, saturation or value (NaN, Infinity) returns black.
 * The channels are rounded to nearest with exact halves rounded up (25.5 is 26), as exact arithmetic gives.
 *
 * @param {number} hue - The hue value (0-360).
 * @param {number} saturation - The saturation value (0-100).
 * @param {number} [value] - The value (0-100). Defaults to 100.
 * @returns {RGB} An object containing the RGB values (0-255).
 */
export function hsvColorToRgbColor(hue: number, saturation: number, value: number = 100): RGB {
  // Non-finite input (NaN, Infinity) has no color: return black, as xyColorToRgbColor does
  if (!Number.isFinite(hue) || !Number.isFinite(saturation) || !Number.isFinite(value)) return { r: 0, g: 0, b: 0 };
  const h = (((hue % 360) + 360) % 360) / 60;
  const s = Math.min(Math.max(saturation, 0), 100) / 100;
  const v = Math.min(Math.max(value, 0), 100) / 100;
  const sector = Math.floor(h);
  const f = h - sector;
  const max = 255 * v;
  const p = 255 * v * (1 - s);
  const q = 255 * v * (1 - s * f);
  const t = 255 * v * (1 - s * (1 - f));
  const sectors = [
    [max, t, p],
    [q, max, p],
    [p, max, t],
    [p, q, max],
    [t, p, max],
    [max, p, q],
  ];
  const [r, g, b] = sectors[sector];
  // Floating point can land an exact half just below it (1 - 0.9 is 0.09999999999999998, so 25.5 becomes 25.499999999999996):
  // add a tiny epsilon before rounding, far below the precision of any real input, so exact halves round up
  const round = (channel: number): number => Math.round(channel + 1e-9);
  return { r: round(r), g: round(g), b: round(b) };
}

/**
 * Converts from RGB to HSV color space.
 *
 * The values are not rounded, so a caller can scale them to the Matter 0-254 range without losing precision.
 *
 * @param {RGB} rgb - The RGB color object.
 * @returns {HSV} An object containing the hue (0-360), saturation (0-100) and value (0-100).
 */
export function rgbColorToHsvColor(rgb: RGB): HSV {
  const r = rgb.r / 255;
  const g = rgb.g / 255;
  const b = rgb.b / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d !== 0) {
    if (max === r) h = ((g - b) / d + 6) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return { h: h * 60, s: max === 0 ? 0 : (d / max) * 100, v: max * 100 };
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
