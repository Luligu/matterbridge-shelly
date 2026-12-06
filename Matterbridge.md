# Follow-up to the `matterbridge/utils` color fixes

Matterbridge 3.11.7 (`packages/utils/src/colorUtils.ts`) fixes the xy conversions (`y = 0`, non-finite input, channels above 255, black) and adds `HSV`, `hsvColorToRgbColor`, `rgbColorToHsvColor`, `xyToHsv` and `hsvToXy`. Matterbridge 3.11.6 and earlier still have the bugs, so the plugins keep local workarounds until they require 3.11.7.

Matter recommends interpreting the ColorControl hue and saturation as HSV. A plugin that uses HSL reports a pale color as fully saturated, and `hslColorToRgbColor(h, s, 50)` dims the color as the saturation drops (saturation 0 gives gray `128, 128, 128` instead of white).

## Callers

| Repository               | Call                                                                                                | To do                                                                                         |
| ------------------------ | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| matterbridge-shelly      | Local `hsvColorToRgbColor` and `rgbColorToHsvColor`, and `Math.max(currentY, 1)` in `sendColorXy()` | After requiring 3.11.7: import the shared helpers, remove the local copies and the workaround |
| matterbridge-webhooks    | `hslColorToRgbColor(h, s, 50)` (`src/module.ts`)                                                    | Switch to `hsvColorToRgbColor(h, s)`                                                          |
| matterbridge-zigbee2mqtt | `xyToHsl(x, y)` to report CurrentHue and CurrentSaturation (`src/entity.ts`)                        | Switch to `xyToHsv(x, y)`                                                                     |

## Plan

1. Release Matterbridge 3.11.7.
2. matterbridge-shelly: raise the minimum Matterbridge version to 3.11.7, import the HSV helpers from `matterbridge/utils`, and remove the local copies in `src/helpers.ts` (with their tests) and the `Math.max(currentY, 1)` workaround.
3. matterbridge-webhooks: switch to `hsvColorToRgbColor`.
4. matterbridge-zigbee2mqtt: switch to `xyToHsv`.
