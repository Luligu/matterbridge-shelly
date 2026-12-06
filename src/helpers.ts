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
