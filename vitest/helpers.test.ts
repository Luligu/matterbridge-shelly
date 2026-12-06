/**
 * @file vitest/helpers.test.ts
 * @description This file contains the tests for the conversion helpers between the Matter and the Shelly values.
 * @author Luca Liguori
 */

import {
  getShellyColorTemperatureRange,
  hsvColorToRgbColor,
  matterHueSaturationToRgb,
  matterToShelly,
  rgbColorToHsvColor,
  rgbToMatterHueSaturation,
  shellyToMatter,
} from '../src/helpers.js';
import { ShellyComponent } from '../src/shellyComponent.js';
import type { ShellyDevice } from '../src/shellyDevice.js';
import type { ShellyData } from '../src/shellyTypes.js';

describe('helpers', () => {
  describe('getShellyColorTemperatureRange', () => {
    function createLight(gen: number, model: string, data?: ShellyData): ShellyComponent {
      const device = { gen, model } as ShellyDevice;
      return new ShellyComponent(device, 'light:0', 'Light', data);
    }

    test.each([
      { model: 'SHBDUO-1', min: 2700 },
      { model: 'SHCB-1', min: 3000 },
    ])('should use the Gen 1 limits for $model even when ct_range is present', ({ model, min }) => {
      const component = createLight(1, model, { ct_range: [3600, 5000] });
      expect(getShellyColorTemperatureRange(component)).toEqual([min, 6500]);
    });

    test.each([
      { gen: 2, range: [2700, 5000] },
      { gen: 3, range: [3000, 6500] },
      { gen: 4, range: [4000, 4000] },
    ])('should use the configured Gen $gen range $range', ({ gen, range }) => {
      const component = createLight(gen, 'CCT', { ct_range: range });
      expect(getShellyColorTemperatureRange(component)).toEqual(range);
    });

    test('should use the default range when ct_range is absent', () => {
      expect(getShellyColorTemperatureRange(createLight(2, 'CCT'))).toEqual([2700, 6500]);
    });

    test.each([
      { name: 'undefined value', value: undefined },
      { name: 'null value', value: null },
      { name: 'non-array value', value: { min: 3000, max: 5000 } },
      { name: 'too few entries', value: [3000] },
      { name: 'too many entries', value: [2700, 4000, 5000] },
      { name: 'non-numeric minimum', value: ['3000', 5000] },
      { name: 'non-numeric maximum', value: [3000, '5000'] },
      { name: 'non-finite minimum', value: [Number.NaN, 5000] },
      { name: 'non-finite maximum', value: [3000, Number.POSITIVE_INFINITY] },
      { name: 'minimum below 2700 K', value: [2699, 5000] },
      { name: 'minimum above 6500 K', value: [6501, 6501] },
      { name: 'maximum above 6500 K', value: [3000, 6501] },
      { name: 'maximum below the minimum', value: [5000, 3000] },
    ])('should use the default range for $name', ({ value }) => {
      const component = createLight(2, 'CCT', { ct_range: value });
      expect(getShellyColorTemperatureRange(component)).toEqual([2700, 6500]);
    });
  });

  test.each([
    [1, 1],
    [2, 1],
    [3, 1],
    [64, 25],
    [127, 50],
    [200, 79],
    [253, 100],
    [254, 100],
  ])('matterToShelly(%i) should be %i', (level, brightness) => {
    expect(matterToShelly(level)).toBe(brightness);
  });

  test('matterToShelly should clamp to 1-100', () => {
    expect(matterToShelly(0)).toBe(1);
    expect(matterToShelly(255)).toBe(100);
  });

  test.each([
    [0, 1],
    [1, 3],
    [25, 64],
    [50, 127],
    [79, 201],
    [100, 254],
  ])('shellyToMatter(%i) should be %i', (brightness, level) => {
    expect(shellyToMatter(brightness)).toBe(level);
  });

  test('shellyToMatter should clamp to 1-254', () => {
    expect(shellyToMatter(101)).toBe(254);
  });

  test('shellyToMatter(matterToShelly(level)) should map each level to a level with the same brightness', () => {
    for (let level = 1; level <= 254; level++) {
      expect(matterToShelly(shellyToMatter(matterToShelly(level)))).toBe(matterToShelly(level));
    }
  });

  // TODO: remove the HSV tests with the local copies in src/helpers.ts as soon as Matterbridge 3.11.7 is required (keep the Matter hue and saturation tests).
  describe('HSV', () => {
    test('should convert HSV to RGB at full value when the value is omitted', () => {
      expect(hsvColorToRgbColor(0, 0)).toEqual({ r: 255, g: 255, b: 255 });
      expect(hsvColorToRgbColor(0, 50)).toEqual({ r: 255, g: 128, b: 128 });
      expect(hsvColorToRgbColor(0, 100)).toEqual({ r: 255, g: 0, b: 0 });
      expect(hsvColorToRgbColor(360, 100)).toEqual({ r: 255, g: 0, b: 0 });
      expect(hsvColorToRgbColor(-120, 100)).toEqual({ r: 0, g: 0, b: 255 });
      expect(hsvColorToRgbColor(60, 100)).toEqual({ r: 255, g: 255, b: 0 });
      expect(hsvColorToRgbColor(120, 100)).toEqual({ r: 0, g: 255, b: 0 });
      expect(hsvColorToRgbColor(180, 100)).toEqual({ r: 0, g: 255, b: 255 });
      expect(hsvColorToRgbColor(240, 100)).toEqual({ r: 0, g: 0, b: 255 });
      expect(hsvColorToRgbColor(300, 100)).toEqual({ r: 255, g: 0, b: 255 });
    });

    test('should convert HSV to RGB and clamp the saturation and value when they are out of range', () => {
      expect(hsvColorToRgbColor(0, 100, 50)).toEqual({ r: 128, g: 0, b: 0 });
      expect(hsvColorToRgbColor(0, 150, 150)).toEqual({ r: 255, g: 0, b: 0 });
      expect(hsvColorToRgbColor(0, -10, -10)).toEqual({ r: 0, g: 0, b: 0 });
    });

    test('should convert HSV to black when the hue, saturation or value is not finite', () => {
      expect(hsvColorToRgbColor(Number.NaN, 100)).toEqual({ r: 0, g: 0, b: 0 });
      expect(hsvColorToRgbColor(0, Number.POSITIVE_INFINITY)).toEqual({ r: 0, g: 0, b: 0 });
      expect(hsvColorToRgbColor(0, 100, Number.NaN)).toEqual({ r: 0, g: 0, b: 0 });
    });

    test('should round the exact halves up', () => {
      expect(hsvColorToRgbColor(0, 90)).toEqual({ r: 255, g: 26, b: 26 });
    });

    test('should convert RGB to HSV when the color is gray, primary or pale', () => {
      expect(rgbColorToHsvColor({ r: 0, g: 0, b: 0 })).toEqual({ h: 0, s: 0, v: 0 });
      expect(rgbColorToHsvColor({ r: 255, g: 255, b: 255 })).toEqual({ h: 0, s: 0, v: 100 });
      expect(rgbColorToHsvColor({ r: 255, g: 0, b: 0 })).toEqual({ h: 0, s: 100, v: 100 });
      expect(rgbColorToHsvColor({ r: 0, g: 255, b: 0 })).toEqual({ h: 120, s: 100, v: 100 });
      expect(rgbColorToHsvColor({ r: 0, g: 0, b: 255 })).toEqual({ h: 240, s: 100, v: 100 });
      expect(rgbColorToHsvColor({ r: 255, g: 0, b: 255 })).toEqual({ h: 300, s: 100, v: 100 });
      const pale = rgbColorToHsvColor({ r: 242, g: 246, b: 255 });
      expect(pale.h).toBeCloseTo(221.54, 2);
      expect(pale.s).toBeCloseTo(5.1, 2);
      expect(pale.v).toBe(100);
    });

    test('should convert the Matter hue and saturation to RGB when they are on the 0-254 scale', () => {
      expect(matterHueSaturationToRgb(0, 0)).toEqual({ r: 255, g: 255, b: 255 });
      expect(matterHueSaturationToRgb(0, 127)).toEqual({ r: 255, g: 128, b: 128 });
      expect(matterHueSaturationToRgb(0, 254)).toEqual({ r: 255, g: 0, b: 0 });
      expect(matterHueSaturationToRgb(254, 254)).toEqual({ r: 255, g: 0, b: 0 });
    });

    test('should convert RGB to the Matter hue and saturation when the color is pale or pink', () => {
      expect(rgbToMatterHueSaturation({ r: 242, g: 246, b: 255 })).toEqual({ hue: 156, saturation: 13 });
      expect(rgbToMatterHueSaturation({ r: 255, g: 128, b: 128 })).toEqual({ hue: 0, saturation: 127 });
      expect(rgbToMatterHueSaturation({ r: 255, g: 0, b: 0 })).toEqual({ hue: 0, saturation: 254 });
      expect(rgbToMatterHueSaturation({ r: 255, g: 255, b: 255 })).toEqual({ hue: 0, saturation: 0 });
    });

    test('should keep the Matter saturation when it goes through RGB and back', () => {
      for (let hue = 0; hue <= 254; hue++) {
        for (let saturation = 0; saturation <= 254; saturation++) {
          expect(rgbToMatterHueSaturation(matterHueSaturationToRgb(hue, saturation)).saturation).toBe(saturation);
        }
      }
    });
  });
});
