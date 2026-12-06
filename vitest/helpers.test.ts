/**
 * @file vitest/helpers.test.ts
 * @description This file contains the tests for the conversion helpers between the Matter and the Shelly values.
 * @author Luca Liguori
 */

import { matterToShelly, shellyToMatter } from '../src/helpers.js';

describe('helpers', () => {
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
});
