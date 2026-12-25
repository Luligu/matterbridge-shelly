# <img src="https://matterbridge.io/assets/matterbridge.svg" alt="Matterbridge Logo" width="64px" height="64px">&nbsp;&nbsp;&nbsp;Matterbridge shelly plugin changelog

[![npm version](https://img.shields.io/npm/v/matterbridge-shelly.svg)](https://www.npmjs.com/package/matterbridge-shelly)
[![npm downloads](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/Luligu/b21088ab9c9f2b119b42c33f0fef218d/raw/npm-matterbridge-shelly.json)](https://www.npmjs.com/package/matterbridge-shelly)
[![Docker Version](https://img.shields.io/docker/v/luligu/matterbridge/latest?label=docker%20version)](https://hub.docker.com/r/luligu/matterbridge)
[![Docker Pulls](https://img.shields.io/endpoint?url=https://gist.githubusercontent.com/Luligu/b21088ab9c9f2b119b42c33f0fef218d/raw/docker.json)](https://hub.docker.com/r/luligu/matterbridge)
![Node.js CI](https://github.com/Luligu/matterbridge-shelly/actions/workflows/build.yml/badge.svg)
![CodeQL](https://github.com/Luligu/matterbridge-shelly/actions/workflows/codeql.yml/badge.svg)
[![codecov](https://codecov.io/gh/Luligu/matterbridge-shelly/branch/main/graph/badge.svg)](https://codecov.io/gh/Luligu/matterbridge-shelly)
[![tested with Vitest](https://img.shields.io/badge/tested_with-Vitest-6E9F18.svg?logo=vitest&logoColor=white)](https://vitest.dev)
[![styled with Oxc](https://img.shields.io/badge/styled_with-Oxc-9BE4E0.svg?logo=oxc&logoColor=white)](https://oxc.rs/docs/guide/usage/formatter.html)
[![linted with Oxc](https://img.shields.io/badge/linted_with-Oxc-9BE4E0.svg?logo=oxc&logoColor=white)](https://oxc.rs/docs/guide/usage/linter.html)
[![TypeScript Native](https://img.shields.io/badge/TypeScript_Native-3178C6?logo=typescript&logoColor=white)](https://github.com/microsoft/typescript-go)
[![ESM](https://img.shields.io/badge/ESM-Node.js-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![matterbridge.io](https://img.shields.io/badge/matterbridge.io-online-brightgreen)](https://matterbridge.io)

[![powered by](https://img.shields.io/badge/powered%20by-matterbridge-blue)](https://www.npmjs.com/package/matterbridge)
[![powered by](https://img.shields.io/badge/powered%20by-node--ansi--logger-blue)](https://www.npmjs.com/package/node-ansi-logger)
[![powered by](https://img.shields.io/badge/powered%20by-node--persist--manager-blue)](https://www.npmjs.com/package/node-persist-manager)

You can also sponsor Tamer here https://buymeacoffee.com/6sjde6vkzl for his invaluable contribution to this project.

---

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

If you like this project and find it useful, please consider giving it a star on [GitHub](https://github.com/Luligu/matterbridge-shelly) and sponsoring it.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="120"></a>

---

## [2.9.1] - Dev branch

### Changed

- [agents]: Update `.agents/README.md` to v.1.0.9.
- [config]: Update `.github/agents/matterbridge-no-delegate.agent.md` to v.1.0.1.
- [config]: Update `.github/agents/matterbridge-orchestrator.agent.md` to v.1.0.2.
- [agents]: Remove `.github/copilot-instructions.md`.
- [vscode]: Update `.vscode/extensions.json` to v.1.0.6.
- [agents]: Remove `CLAUDE.md`.
- [agents]: Remove `GEMINI.md`.
- [config]: Update `SHARED-AGENTS.md` to v.1.0.3.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.9.0] - 2026-12-23

### Breaking changes

- [matterbridge]: Require matterbridge v.3.11.8, which lists nested endpoints in the Bridged Node `PartsList` and in `PowerSource.EndpointList`, and use the updated multicast interface API.

### Added

- [lnm]: Add a standalone multicast listener for Shelly LNM status and event messages.
- [lnm]: Add a standalone `shelly-lnm` command to monitor LNM messages.
- [udp]: Add a standalone `shelly-udp` command to monitor UDP RPC messages.
- [coiot]: Add a standalone `shelly-coiot` command to monitor Shelly Gen 1 CoIoT messages, with `--request` to send multicast `/cit/s` and `/cit/d` requests.
- [mdns]: Add a standalone `shelly-mdns` command to monitor the Shelly devices discovered with mDNS.
- [mdns]: `shelly-mdns` only listens by default and sends the mDNS queries with `--query`; the verbose output logs only the Shelly messages.
- [shelly]: Verified `firmware 2.2.0` and `firmware 2.2.1` (Gen3, Gen4 and Pro).
- [shelly]: Verified `firmware 2.0.3` (Flood Gen4, H&T Gen3, Plus RGBW PM, Plus Smoke).
- [shelly]: Verified `firmware 1.7.6` (Plus and Mini Gen2).
- [shelly]: Verified `Wall Display firmware 2.8.5`.
- [test]: Refresh the device fixtures.
- [agents]: Add `.agents/skills/chip-tool/SKILL.md`, `.claude/skills/chip-tool/SKILL.md` and `.github/skills/chip-tool/SKILL.md` v.1.0.0.
- [agents]: Add `.agents/skills/chip-tool/scripts/preflight.mjs`.

### Changed

- [helpers]: Remove the local HSV, hsvColorToRgbColor and rgbColorToHsvColor copies and import them from `matterbridge/utils`, now that Matterbridge 3.11.7 is required.
- [module]: Remove the `Math.max(currentY, 1)` guard before `xyColorToRgbColor`, since Matterbridge 3.11.7 clamps `y = 0` itself.
- [coiot]: Use Matterbridge CoAP for Shelly Gen 1 CoIoT updates and queries, and rename `CoapServer` to `CoiotServer`.
- [coiot]: Add `getMulticastDeviceDescription()` to query the CoIoT multicast group for `/cit/d`.
- [mdns]: Use Matterbridge mDNS (`matterbridge/dgram`) in `MdnsScanner` instead of `multicast-dns`; the first query is sent once the socket is ready, and in debug mode the messages are logged with the Matterbridge mDNS logger.
- [package]: Remove the `multicast-dns` and `@types/multicast-dns` dependencies.
- [agents]: Update `AGENTS.md` to v.1.0.16.
- [package]: Bump `oxfmt` to v.0.84.0.
- [package]: Bump `oxlint` to v.1.99.0.
- [agents]: Update `.agents/README.md` to v.1.0.8.
- [vscode]: Update `.vscode/settings.json` to v.1.0.23.
- [config]: Update `SHARED-AGENTS.md` to v.1.0.2.
- [switch] [light] [cover] [thermostat]: Forward the executed `identify`, `on` and `off` commands with `subscribeCommand()` instead of `addCommandHandler()`: a Toggle is forwarded as the `On()` or `Off()` it delegates to.
- [light]: Forward the executed `moveToLevel` and `moveToLevelWithOnOff` commands with `subscribeCommand()` instead of `addCommandHandler()`: the level clipped to MinLevel and MaxLevel is sent and a `moveToLevel` skipped while off (ExecuteIfOff = 0) is no longer forwarded.
- [light]: Forward the `move`, `moveWithOnOff`, `step`, `stepWithOnOff`, `stop` and `stopWithOnOff` commands with the final level: the transitions are not managed, so the level is reached at once and a stop sends the current level again.
- [light]: Forward the executed `moveToColorTemperature` with `subscribeCommand()` instead of `addCommandHandler()`, and add `moveColorTemperature`, `stepColorTemperature` and `stopMoveStep`. With managed transitions disabled, moves and steps send the final color temperature immediately, and `stopMoveStep` resends the current temperature in color temperature mode.
- [light]: Forward the executed `moveToHue`, `moveToSaturation` and `moveToHueAndSaturation` with `subscribeCommand()` instead of `addCommandHandler()`, and add `moveSaturation`, `stepHue`, `stepSaturation` and `stopMoveStep` in hue and saturation mode. Steps send the final CurrentHue and CurrentSaturation immediately, `moveSaturation` sends the 254 or 0 Matterbridge sets, `moveHue` sends nothing and logs a warning (no end point), and `stopMoveStep` resends the current color.
- [light]: Forward the executed `moveToColor` with `subscribeCommand()` instead of `addCommandHandler()`, and add `moveColor`, `stepColor` and `stopMoveStep` in xy mode. With managed transitions disabled, steps send the final CurrentX and CurrentY immediately as RGB, `moveColor` sends the end point Matterbridge sets, each axis with a nonzero rate at its CurrentX/CurrentY limit (both rates zero resend the current color of the active color mode), and `stopMoveStep` resends the current color. The Shelly color update keeps the hue and saturation mode (most controllers, i.e. Apple Home, do not support xy), so `stepColor` and `moveColor` start from the xy converted from hue and saturation.
- [package]: Bump `ws` to v.8.23.4.
- [package]: Bump `@types/node` to v.26.6.12.
- [agents]: Update `.agents/rules/chip-tests.instructions.md`, `.claude/rules/chip-tests/chip-tests.instructions.md` and `.github/instructions/chip-tests/chip-tests.instructions.md` to v.1.0.2.
- [package]: Bump `oxlint-tsgolint` to v.7.1.2000.
- [package]: Bump `typescript` to v.7.1.2.
- [agents]: Update `.agents/rules/testing.instructions.md`, `.claude/rules/testing/testing.instructions.md` and `.github/instructions/testing/testing.instructions.md` to v.1.0.9.
- [agents]: Update `.claude/settings.json` to v.1.0.13.
- [codex]: Update `.codex/config.toml` to v.1.0.10.
- [styleguide]: Update `STYLEGUIDE.md` to v.1.2.0.
- [config]: Update `src/shellyDevice.ts`.
- [config]: Update `src/wsClient.ts`.
- [config]: Update `vitest/wsClient.test.ts`.

### Fixed

- [badges]: Retry HTTP 409 conflicts when multiple repositories update the shared Gist.
- [cli]: Reject timeouts above the Node.js timer limit in `shelly-lnm` and `shelly-udp`.
- [light]: `moveToLevelWithOnOff`, `moveWithOnOff` and `stepWithOnOff` send `On()` with the level above MinLevel and `Off()` at MinLevel: a Shelly does not change its on/off state with the brightness alone.
- [light]: Keep the exact Matter level when the Shelly brightness update is the echo of a `Level()` command (i.e. level 1 no longer comes back as 3), with the `matterToShelly()` and `shellyToMatter()` helpers.
- [light]: Use reciprocal Kelvin and mired conversion for native color temperature commands and reports, and advertise each light's supported range.
- [light]: Convert CurrentY 0 as 1 when sending an xy color: the xy to RGB conversion divides by y and sent an invalid blue channel.
- [light]: Use HSV instead of HSL between the Matter hue and saturation and the Shelly RGB, with the `hsvColorToRgbColor()` and `rgbColorToHsvColor()` helpers: a pale color is no longer reported fully saturated, and a lower saturation no longer dims the light (saturation 0 is white, not gray).
- [light]: Keep the current hue when the Shelly reports a color with saturation 0 (white or gray has no hue): a following saturation command started from red.
- [light]: `moveColor` with both rates zero sends the color of the active color mode: in hue and saturation mode it sent the stale CurrentX and CurrentY.
- [light]: A color command sent at once cancels a pending debounced `moveToHue` or `moveToSaturation`, which overwrote it 500 ms later.
- [light]: Set EnhancedColorMode with ColorMode when the Shelly reports a color (Matter 1.6.1 § 3.2.7.13).
- [light]: `moveColorTemperature` and `moveSaturation` with MoveMode Stop send the color of the active color mode: they sent the stale color temperature or hue and saturation.
- [thermostat]: Send only the changes made by a controller to the Gen 1 and Gen 2+ thermostats: the updates from the Shelly were sent back to it.
- [thermostat]: The controller has priority: a pending controller command (2 to 5 s) is still sent when the Gen 1 or Gen 2+ thermostat is changed on the device in the meantime.
- [illuminance]: Use `luxToMatter()` for Gen 1, Gen 2+ and BLU sensors so 1 lux reports as 1 and 100 lux as 20001 (Matter 1.6.1 Application Cluster § 2.2.5.1).
- [illuminance]: Initialize Gen 2+ sensors with the first lux reading so `MeasuredValue` is available at startup.
- [powerSource]: Tag a `devicepower:0` component with no `battery` property (i.e. Wall Display) with `PowerSourceTag.Grid` and give it a wired `PowerSource` cluster, whatever the `external.present` value: the device was left untagged and without the cluster when `external` was missing, invalid or briefly `false`.
- [powerSource]: Report a `Critical` battery instead of `Ok` when a device is added with the battery at 0%.
- [powerSource]: Report a `devicepower:0` battery as `Warning` from 10% to 19% and `Ok` at 20% when a device is added, as the updates already do: it was `Critical` up to 20%.
- [smoke]: Report the alarm of a Shelly Smoke Gen 1 from both the status poll and the first CoIoT message: Matter could stay at `Normal`.
- [powerMeter]: Tag the `em:0` (total) and `em:1`, `em:2` and `em:3` (phase A, B and C) endpoints of the triphase devices (Pro 3EM and 3EM-63 Gen3) with the Electrical Measurement namespace tags `Ac` and `AcPhase1` to `AcPhase3` instead of the Common Number tags, per the Device Library § 14.9.6.1. These standard tags describe themselves, so they carry no Label (Matter 1.6.1 Core § 7.19.2.46), and they apply only to the `em:` components.
- [powerMeter]: Nest the phase endpoints `em:1`, `em:2` and `em:3` of the triphase devices (Pro 3EM and 3EM-63 Gen3) under the total endpoint `em:0`, per the Device Library § 14.9.6.1 (figure 31): `em:0` keeps the Tree Topology and its PartsList lists the three phases, so the total measures itself and its phases. Node Topology would claim the total measures the whole bridge node. `onConfigure()` configures the nested phases too.
- [test]: Send multicast test datagrams over loopback (`127.0.0.1`) in `coiotServer.test.ts` and `lnmServer.test.ts` and handle send errors cleanly, fixing macOS CI `EHOSTUNREACH` failures (https://github.com/Luligu/matterbridge-shelly/issues/221). Thanks to https://github.com/lboue.
- [test]: Raise `beforeAll`/`afterAll` hook timeouts to 30 s in `module.test.ts` and `updateHandler.test.ts`, and await both tilt attributes with `vi.waitFor()` in `module.test.ts`.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.8.3] - 2026-11-29

### Changed

- [package]: Bump `node-ansi-logger` to v.3.3.3.
- [package]: Bump `node-persist-manager` to v.2.1.3.
- [package]: Bump `ws` to v.8.23.1.
- [package]: Bump `@types/node` to v.26.6.11.
- [package]: Bump `@vitest/coverage-v8` to v.5.1.2.
- [package]: Bump `oxfmt` to v.0.80.0.
- [package]: Bump `oxlint` to v.1.95.0.
- [package]: Bump `oxlint-tsgolint` to v.7.0.2009.
- [package]: Bump `vitest` to v.5.1.2.
- [agents]: Update `.agents/rules/chip-tests.instructions.md`, `.claude/rules/chip-tests/chip-tests.instructions.md` and `.github/instructions/chip-tests/chip-tests.instructions.md` to v.1.0.1.
- [config]: Remove `.github/agents/matterbridge.agent.md`.
- [config]: Update `.oxlintrc.json` to v.1.2.1.
- [agents]: Update `AGENTS.md` to v.1.0.12.
- [config]: Update `SHARED-AGENTS.md` to v.1.0.0.
- [scripts]: Update `scripts/downloads.mjs` to v.2.3.0.
- [scripts]: Update `scripts/prepublish-clean.mjs` to v.2.2.1.
- [test]: Add explicit return types in `vitest/module.test.ts`.
- [config]: Add `.github/agents/matterbridge-no-delegate.agent.md` v.1.0.0.
- [config]: Add `.github/agents/matterbridge-orchestrator.agent.md` v.1.0.1.
- [workflows]: Add `.github/workflows/badges.yml`, skipped when the `GIST_ID` variable or the `GIST_TOKEN` secret is not set.
- [scripts]: Add `scripts/badges.mjs` to v.1.0.1.

### Fixed

- [wsClient]: Log the code and message of a WebSocket error response instead of `[object Object]` in the frontend log.
- [shellyDevice]: Log `Updated cache file` for a sleepy device only when the cache is saved, and log when the device does not answer or the save fails.
- [shellyDevice]: Log a warning instead of two errors when a gen 2+ device (i.e. the Wall Display) has no `rpc_udp` in its `sys` component.
- [tags]: Add a distinct number tagList to the temperature and humidity endpoints, including the add-on peripherals (e.g. `temperature:100` and `temperature:101`), to fix the missing `TAGLIST` conformance on generated sibling endpoints.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.8.2] - 2026-11-14

### Added

- [homeAssistant]: Report a friendly ha_entitylabel (Total, Phase A/B/C) on the em:0-3 endpoints of triphase devices (shellypro3em, shelly3em63g3), so Home Assistant's Matter integration can override the entity name (https://github.com/Luligu/matterbridge-shelly/pull/213). Thanks to https://github.com/lboue.
- [basicInformation]: Report the firmware build identifier as hardwareVersionString on the BridgedDeviceBasicInformation cluster (https://github.com/Luligu/matterbridge-shelly/pull/212). Thanks to https://github.com/lboue.
- [tags]: Add Grid/Battery semantic tags to device power supplies without classifying measured circuits (https://github.com/Luligu/matterbridge-shelly/pull/211). Thanks to https://github.com/lboue.
- [test]: Improve `module.test.ts` coverage for component update/event handlers and `shellyblugwg3` BLU gateway and BTHome devices.

### Changed

- [basicInformation]: Report Matter test productId 0x8000 for all Shelly devices to support Home Assistant entity labels.
- [agents]: Update `AGENTS.md` to v.1.0.12.
- [agents]: Update `.antigravity/settings.json` to v.1.0.6.
- [agents]: Update `.claude/settings.json` to v.1.0.12.
- [codex]: Update `.codex/rules/default.rules` to v.1.0.8.
- [workflows]: Update `.github/workflows/build.yml` to v.2.0.8.
- [workflows]: Update `.github/workflows/codecov.yml` to v.2.0.8.
- [workflows]: Update `.github/workflows/codeql.yml` to v.2.0.0.
- [workflows]: Update `.github/workflows/publish.yml` to v.2.0.7.
- [config]: Update `.gitignore` to v.1.0.5.
- [config]: Update `.oxfmtrc.json` to v.1.2.0.
- [config]: Update `.oxlintrc.json` to v.1.2.0.
- [config]: Update `vitest.config.ts` to v.2.0.9.
- [package]: Bump `@vitest/coverage-v8` to v.5.1.0.
- [package]: Bump `vitest` to v.5.1.0.
- [package]: Bump `node-ansi-logger` to v.3.3.2.
- [package]: Bump `node-persist-manager` to v.2.1.2.
- [package]: Bump `ws` to v.8.23.0.
- [package]: Bump `oxfmt` to v.0.78.0.
- [package]: Bump `oxlint` to v.1.93.0.
- [package]: Bump `oxlint-tsgolint` to v.7.0.2007.
- [agents]: Update `.agents/README.md` to v.1.0.6.
- [agents]: Update `.agents/rules/chip-tests.instructions.md`, `.claude/rules/chip-tests/chip-tests.instructions.md` and `.github/instructions/chip-tests/chip-tests.instructions.md` to v.1.0.1.
- [agents]: Update `.agents/rules/matterbridge.instructions.md`, `.claude/rules/matterbridge/matterbridge.instructions.md` and `.github/instructions/matterbridge/matterbridge.instructions.md` to v.1.0.4.
- [agents]: Update `.agents/rules/plugin-frontend.instructions.md`, `.claude/rules/plugin-frontend/plugin-frontend.instructions.md` and `.github/instructions/plugin-frontend/plugin-frontend.instructions.md` to v.1.0.3.
- [agents]: Update `.agents/rules/testing.instructions.md`, `.claude/rules/testing/testing.instructions.md` and `.github/instructions/testing/testing.instructions.md` to v.1.0.8.
- [agents]: Update `.agents/skills/verify-agent-context/SKILL.md`, `.claude/skills/verify-agent-context/SKILL.md` and `.github/skills/verify-agent-context/SKILL.md` to v.1.0.6.
- [codex]: Update `.codex/config.toml` to v.1.0.8.
- [vscode]: Update `.vscode/extensions.json` to v.1.0.6.
- [vscode]: Update `.vscode/settings.json` to v.1.0.21.
- [config]: Update `SHARED-AGENTS.md` to v.1.0.0.
- [styleguide]: Update `STYLEGUIDE.md` to v.1.1.1.
- [config]: Update `src/shellyDevice.ts`.

### Fixed

- [logging]: Use the configured log level when protocol debug logging is disabled.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.8.1] - 2026-10-31

### Added

- [cover]: Add tilt support for Gen 2+ covers with slat control enabled, including tilt commands and position updates (https://github.com/Luligu/matterbridge-shelly/pull/204). Thanks to https://github.com/sin0light.
- [frequency]: Add electrical frequency readings for supported devices (https://github.com/Luligu/matterbridge-shelly/pull/209). Thanks to https://github.com/lboue.
- [agents]: Add `SHARED-AGENTS.md` documenting the shared agent instruction setup.
- [toolchain]: Add `TOOLCHAIN.md` v.1.0.1 documenting the repository toolchain.

### Changed

- [platform]: Uniform the constructor, onStart, onConfigure, onShutdown, onChangeLoggerLevel and onAction log messages.
- [agents]: Update `AGENTS.md` to v.1.0.8: document commit sign-off and sensitive data rules.
- [agents]: Update `.github/commit-message-instructions.md` to v.1.0.1: let Git add the sign-off trailer.
- [vscode]: Update `.vscode/settings.json` to v.1.0.17: enable automatic commit sign-off.
- [docs]: Update `CODE_OF_CONDUCT.md` to v.1.0.0 and `CONTRIBUTING.md` to v.1.0.1.
- [scripts]: Update `scripts/downloads.mjs` to v.2.2.0: query explicit dates and mark unpublished download counts as pending.
- [agents]: Update the mirrored plugin frontend rules to v.1.0.2: document base paths and trailing slashes for Home Assistant Ingress.
- [codex]: Update `.codex/config.toml` to v.1.0.6: clarify the default workspace permissions and opt-in profiles.
- [vscode]: Update `.vscode/tasks.json`: pack local sources and download Docker installer scripts before running them.
- [scripts]: Update `scripts/git-sync-dev.mjs` to v.2.1.0: guard against overwriting remote dev commits.
- [scripts]: Update `scripts/prepublish-clean.mjs` to v.2.2.0: remove development fields from `package.json`, preserving indentation and line endings.
- [package]: Delegate development-field removal in `prepublishOnly` to `scripts/prepublish-clean.mjs` to v.2.2.1.
- [package]: Bump `@types/node` to v.26.6.6.
- [package]: Bump `oxfmt` to v.0.75.0.
- [package]: Bump `oxlint` to v.1.90.0.
- [package]: Bump `oxlint-tsgolint` to v.7.0.2005.
- [package]: Bump `ws` to v.8.22.1.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.8.0] - 2026-10-23

### Breaking changes

- [matterbridge]: Require matterbridge v.3.11.0 with matter v.1.6.1.
- [node]: Drop Node.js 20 support, matching matterbridge v.3.11.0. Supported versions are Node.js 22.13, 24 and 26.

### Added

- [agents]: Add the Copilot `Matterbridge` custom agent (`.github/agents/matterbridge.agent.md`) that works without subagents.

### Changed

- [test]: Migrate tests from `matterbridge/vitest-utils` to the unified `matterbridge/test-utils`.
- [test]: Replace the fixed waits in `module.test.ts` and `updateHandler.test.ts` with `waiter` and awaited event handlers (about 20 s less per CI test run).
- [test]: Run `module.test.ts` and `updateHandler.test.ts` under strict validation (matter.js 0.18).
- [agents]: Update the shared agent setup: `AGENTS.md`, `CLAUDE.md` and `.github/copilot-instructions.md` to v.1.0.7, `GEMINI.md` to v.1.0.1 and `.agents/README.md` to v.1.0.4.
- [agents]: Update the `testing` rules to v.1.0.7, the `matterbridge` rules to v.1.0.3 and the `verify-agent-context` skill to v.1.0.5.
- [agents]: Update `.claude/settings.json` to v.1.0.9, `.antigravity/settings.json` to v.1.0.6 and `.codex/rules/default.rules` to v.1.0.7.
- [vscode]: Update `.vscode/settings.json` to v.1.0.16: configure commit message instructions, exclude templates from Vitest discovery and refine terminal command approvals.
- [vscode]: Add Bundle, Minify, Obfuscate, Pack and Docker install tasks to `.vscode/tasks.json`.
- [gitignore]: Update `.gitignore` to v.1.0.5: ignore `tmp/`, `.DS_Store` and Windows `Zone.Identifier` files.
- [lint]: Update `.oxlintrc.json` and `.oxfmtrc.json` to v.1.2.0: align shared ignore patterns.
- [vitest]: Replace `vite.config.ts` with `vitest.config.ts` v.2.0.9 and update test and coverage exclusions.
- [scripts]: Update `scripts/clean.mjs` and `scripts/deep-clean.mjs` to v.2.0.0: log removed paths, add dry-run support and expose importable entry points.
- [scripts]: Update release, download, Git status, Git sync, prepublish, pruning, workflow cleanup and version helpers to v.2.0.0 with CLI previews and importable entry points.
- [scripts]: Update `scripts/deep-clean.mjs` and `scripts/prepublish-clean.mjs` to v.2.1.0: also remove `tmp/` and `bun.lock`.
- [package]: Remove the `softReset:bun` script.
- [package]: Run `checkDependencies` and `updateDependencies` with `npx npm-check-updates@latest`.
- [package]: Bump `@types/node` to v.26.6.5.
- [package]: Bump `@vitest/coverage-v8` to v.5.0.5.
- [package]: Bump `oxfmt` to v.0.74.0.
- [package]: Bump `oxlint` to v.1.89.0.
- [package]: Bump `oxlint-tsgolint` to v.7.0.2004.
- [package]: Bump `vitest` to v.5.0.5.

### Fixed

- [temperature]: Set the initial `measuredValue` of temperature sensors in `onConfigure` (https://github.com/Luligu/matterbridge-shelly/issues/202).
- [humidity]: Set the initial `measuredValue` of humidity sensors in `onConfigure`.
- [platform]: Fix `onConfigure` stopping at the first child endpoint without a matching Shelly component.
- [coap]: Fix `CoapServer.stop()` removing the `stopped` listeners when the agent closes before the server, so `stopped` was never received.
- [cover]: Drop the `tilt` field from `operationalStatus` on lift-only covers: Matter 1.6.1 allows it only with the Tilt feature.
- [switch]: Add the mandatory ScenesManagement cluster to relay, switch and light endpoints.
- [input]: Add a Common Number tag to the fifth input (`input:4`), which strict validation refused next to its sibling inputs.
- [blu]: Add Common Number tags to the four buttons of the BLU RC Button 4 and BLU Wall Switch 4.
- [smoke]: Add the mandatory PowerSource device type and a replaceable-battery PowerSource cluster to smoke alarm endpoints, started from and kept in sync with the device battery. It is required also when the PowerSource entity is blacklisted.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.7.0] - 2026-09-29

### Breaking changes

- [matterbridge]: Require matterbridge v.3.11.0 with matter v.1.6.1.

### Added

- [devcontainer]: Add [`Dev Container`](.devcontainer/README.md) v.2.2.0 with dual Node and Bun runtime support.
- [agents]: Add a [`shared setup`](.agents/README.md) for all agents: OpenAI Codex, Claude Code, GitHub Copilot and Google Gemini / Antigravity.
- [cloud]: Add the typed `Cloud` component (Cloud in the device UI).
- [sys]: Add the typed `Sys` component (used for RPC over UDP in the device UI).
- [ws]: Add the typed `Ws` component (Outbound websocket in the device UI).
- [wifi]: Add the typed `WiFi` component (Wi-Fi in the device UI).
- [matter]: Add the typed `Matter` component (Matter in the device UI).
- [port]: Add `port` to ShellyDevice to allow connections with `https` and `wss`.
- [config]: Add [`caBundlePath`](README.md#cabundlepath) to the config to allow connections with `https` and `wss`.
- [config]: Add [`rejectUnauthorized`](README.md#rejectunauthorized) to the config to allow connections with `https` and `wss`.
- [config]: Add device now supports a full URL http(s)://ip_address:port if necessary.
- [shelly]: Add support for [Secure Connection](https://shelly-api-docs.shelly.cloud/gen2/General/CustomHTTPSCertificates) with `https://` and `wss://` for Gen2+ devices.
- [shelly]: Add support for [Range Extender](https://shelly-api-docs.shelly.cloud/gen2/ComponentsAndServices/WiFi#rangeextender) for Gen2+ devices.
- [agents]: Add [`commit message instructions`](.github/commit-message-instructions.md) v.1.0.0 for the VS Code Copilot "Generate Commit Message" button (Conventional Commits).

### Changed

- [vscode]: Update `.vscode/settings.json` to v.1.0.13: point the Copilot "Generate Commit Message" button to `.github/commit-message-instructions.md`.
- [styleguide]: Update [`STYLEGUIDE.md`](STYLEGUIDE.md) to v.1.1.0: align it with the lint and format config and add the Commit Messages and Changelog sections.
- [scripts]: Update `scripts/clean.mjs` and `scripts/deep-clean.mjs` to v.1.3.0: log every removed path, add `--help` and `--version` and reject unknown arguments.
- [package]: Upgrade package.
- [package]: Bump `node-ansi-logger` to v.3.3.1.
- [package]: Bump `node-persist-manager` to v.2.1.1.
- [package]: Bump `oxfmt` to v.0.71.0.
- [package]: Bump `oxlint` to v.1.86.0.
- [package]: Bump `oxlint-tsgolint` to v.7.0.2003.
- [package]: Bump `vitest` to v.5.0.2.
- [package]: Bump `@vitest/coverage-v8` to v.5.0.2.
- [package]: Bump `@types/node` to v.26.6.3.
- [package]: Bump `typescript` to v.7.0.2.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.6.0] - 2026-08-29

### Added

- [udp]: Add support for [RPC over UDP](README.md#how-to-configure-rpc-over-udp) to receive Shelly device updates. It is an alternative to the traditional WebSocket connection and is also useful for Gen 2+ battery-powered devices with sleep mode.
- [docs]: Update README.md and CHANGELOG.md.
- [meter]: Add `ret_aenergy` update.
- [devcontainer]: Add `Dev Container` v.2.0.0 with dual Node and Bun runtime support.

### Changed

- [test]: Improve test coverage to 95%.
- [package]: Upgrade package.
- [package]: Bump `coap` to v.1.6.0.
- [package]: Bump `oxfmt` to v.0.65.0.
- [package]: Bump `oxlint` to v.1.80.0.
- [package]: Bump `vitest` to v.4.1.11.
- [package]: Bump `@types/node` to v.26.4.0.
- [vscode]: Bump `settings` to v.1.0.10.

### Fixed

- [tmp]: Fix Gen1 temperature conversion when sensor.units = 'F'.
- [meter]: Fix configure for `ret_aenergy` and `total_act_ret_energy`.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.5.1] - 2026-08-09

### Firmware 2.0.0

- [shelly]: The new firmware 2.0.0 is still under test. At the moment I see very frequent websocket disconnections.

### Breaking changes

- [matterbridge]: Require matterbridge v.3.10.0 with matter v.1.6.0.

### Added

- [chip]: Add chip-test toolchain agents instruction and chip-test runner.
- [frontend]: Add plugin-frontend agents instructions.
- [blu]: Add `Shelly BLU Motion ZB` (`SBMO-103Z`).
- [blu]: Verified `BLU Door Window ZB` with firmware 1.2.23.
- [blu]: Verified `BLU H&T ZB` with firmware 1.2.12.

### Changed

- [package]: Bump `ws` to v.8.21.3.
- [package]: Bump `oxfmt` to v.0.62.0.
- [package]: Bump `oxlint` to v.1.77.0.
- [package]: Bump `oxlint-tsgolint` to v.7.0.2001.
- [package]: Bump `@types/node` to v.26.2.0.
- [package]: Update agents configs.
- [package]: Update dependencies.
- [package]: Upgrade package.

### Fixed

- [blu]: Fix BTHome device validation rejecting all `bthomedevice:*` components on gateway firmware 2.0.0+: the gateway now omits the `key` property from `config` (down to 4 properties: `id`, `name`, `addr`, `meta`) instead of sending it as `null`, even though the Shelly API docs still document `key` as part of the `BTHomeDevice` config schema. Relaxed the config validation minimum from 5 to 4 properties.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.5.0] - 2026-07-17

### Breaking changes

- [matterbridge]: Require matterbridge v.3.9.0.

### Changed

- [package]: Apply uniform style.
- [native]: Migrated the toolchain from ESLint/Prettier/Jest to oxlint/oxfmt/tsgo/Vitest.
- [package]: Update dependencies.
- [package]: Upgrade package.
- [mdns]: Bump MdnsScanner v.1.4.0.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.4.0] - 2025-06-06

### Breaking changes

- [matterbridge]: Require matterbridge v.3.8.0 with matter v.1.5.1 and matter.js v.0.17.1.

### Added

- [codecov]: Add merge of Jest and Vitest coverage reports. This allows to run both Jest and Vitest tests in the same package and have a unified coverage report in Codecov.

### Changed

- [package]: Update dependencies.
- [package]: Bump package to `automator` v.3.1.11.

- [package]: Bump `@eslint/json` to v.2.0.0.
- [package]: Bump `@eslint/markdown` to v.8.0.2.
- [package]: Bump `@types/node` to v.25.9.2.
- [package]: Bump `@vitest/coverage-istanbul` to v.4.1.8.
- [package]: Bump `@vitest/eslint-plugin` to v.1.6.19.
- [package]: Bump `eslint` to v.10.4.1.
- [package]: Bump `eslint-plugin-jsdoc` to v.63.0.2.
- [package]: Bump `eslint-plugin-prettier` to v.5.5.6.
- [package]: Bump `npm-check-updates` to v.22.2.3.
- [package]: Bump `ts-jest` to v.29.4.11.
- [package]: Bump `typescript-eslint` to v.8.60.1.
- [package]: Bump `vitest` to v.4.1.8.

- [oxlint]: Bump `oxlint` config to v.1.0.2.
- [oxfmt]: Bump `oxfmt` config to v.1.0.2.
- [jest]: Bump `jest` config to v.2.0.2.
- [vitest]: Bump `vitest` config to v.2.0.5.
- [eslint]: Bump `eslint` config to v.2.0.6.
- [prettier]: Bump `.prettierignore` config to v.1.0.1.
- [package]: Bump `.devcontainer/devcontainer.json` config to v.1.0.2.
- [package]: Bump `.vscode/settings.json` config to v.1.0.2.
- [package]: Bump `.vscode/extensions.json` config to v.1.0.1.
- [workflow]: Bump `.github\workflows\build.yml` config to v.2.0.4.
- [workflow]: Bump `.github\workflows\codecov.yml` config to v.2.0.4.
- [workflow]: Bump `.github\workflows\publish.yml` config to v.2.0.4.

- [claude]: Move CLAUDE.md in the repo root.
- [claude]: Add .claude/settings.json with permissions configuration.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.3.0] - 2025-05-22

### Added

- [shelly]: Verified `firmware 1.7.5`.
- [shelly]: Verified `BLU firmware 1.0.23`.
- [shelly]: Verified `Shelly EM Mini Gen4` (shellyemminig4).
- [shelly]: Verified `Shelly Shutter` (shellyshutter).
- [shelly]: Add support for `Shelly Flood Gen4` (shellyfloodg4).
- [shelly]: Verified `BLU H&T Display ZB` with firmware 1.1.10.
- [shelly]: Verified `BLU Button Tough 1 ZB` with firmware 1.1.12.
- [shelly]: Add new `authentication` method in firmware 2.0.0 (beta). Thanks 0FakE (https://github.com/Luligu/matterbridge-shelly/issues/188).
- [shelly]: Verify `special characters` in password. Thanks 0FakE (https://github.com/Luligu/matterbridge-shelly/issues/188).

### Changed

- [package]: Update dependencies.
- [package]: Bump package to `automator` v.3.1.10.
- [package]: Bump `eslint` to v.10.4.0.
- [package]: Bump `@types/node` to v.25.9.1.
- [package]: Bump `ts-jest` to v.29.4.10.
- [package]: Bump `typescript-eslint` to v.8.59.4.
- [package]: Bump `vitest` to v.4.1.7.
- [package]: Bump `@vitest/coverage-v8` to v.4.1.7.
- [package]: Bump `eslint-plugin-jsdoc` to v.63.0.0.
- [package]: Bump `@eslint/markdown` to v.8.0.2.
- [package]: Update `.devcontainer/devcontainer.json`.
- [package]: Update `.vscode/settings.json`.
- [package]: Add `.vscode/extensions.json`.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.2.7] - 2025-05-15

### Changed

- [package]: Preliminary compatibility update to `matterbridge 3.8.0`, matter 1.5.1 and matter.js 0.17.0.
- [package]: Update dependencies.
- [package]: Bump package to `automator` v.3.1.9.
- [package]: Bump `typescript` to v.6.0.3.
- [package]: Bump `eslint` to v.10.3.0.
- [package]: Bump `typescript-eslint` to v.8.59.3.
- [package]: Bump `prettier` to v.3.8.3.
- [package]: Bump `node-ansi-logger` to v.3.2.1.
- [package]: Bump `node-persist-manager` to v.2.0.2.
- [package]: Bump `jest` to v.30.4.2.
- [package]: Add `.vscode\tasks.json`.
- [package]: Add `.vscode\settings.json`.
- [devcontainer]: Add `Claude Code for VS Code extension` to Dev Container.
- [agent]: Add `.github\copilot-instructions.md` for Copilot.
- [agent]: Add `.claude\CLAUDE.md` for Claude.
- [agent]: Add agent custom instructions (`testing`) for Copilot and Claude.
- [agent]: Add agent custom instructions (`matterbridge`) for Copilot and Claude.
- [devcontainer]: Fix pull of new image.
- [devcontainer]: Update VS Code settings.
- [devcontainer]: Leave matterbridge scripts in the cloned repo.
- [package]: Refactor `scripts`.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.2.6] - 2026-03-23

### Fixed

- [cover]: Fix command handler to Matterbridge v.3.7.0.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.2.5] - 2026-03-21

### Added

- [blu]: Add `Shelly BLU H&T ZB`.
- [blu]: Add `Shelly BLU H&T Display ZB`.
- [platform]: Require matterbridge v.3.7.0.

If you have any of the new ble devices, send me the full log and I will add them.

### Changed

- [package]: Update dependencies.
- [package]: Bump package to `automator` v.3.1.3.
- [devcontainer]: Update `Dev Container` configuration.
- [devcontainer]: Add postStartCommand to the `Dev Container` configuration.
- [package]: Refactor `build.yml` to use matterbridge dev branch for push and main for pull requests.
- [package]: Add `type checking` script for Jest tests.
- [package]: Update actions versions in workflows.
- [package]: Bump `eslint` to v.10.1.0.
- [package]: Add `CODE_OF_CONDUCT.md`.
- [package]: Bump `typescript-eslint` to v.8.57.1.

### Fixed

- [blu]: Fix blu device detection: unknown devices and sensors are ignored.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.2.4] - 2026-02-28

### Added

- [shelly]: Verified firmware 1.7.4.
- [Jest]: Add jest test on UpdateHandler with coverage 100%.

### Changed

- [package]: Update dependencies.
- [package]: Bump package to `automator` v.3.1.1.
- [package]: Add `@eslint/json`.
- [package]: Add `@eslint/markdown`.
- [package]: Add `CONTRIBUTING.md`.
- [package]: Add `STYLEGUIDE.md`.
- [package]: Bump `node-persist-manager` to v.2.0.1.
- [package]: Bump `eslint` to v.10.0.2.
- [package]: Bump `typescript-eslint` to v.8.56.0.
- [package]: Replace `eslint-plugin-import` with `eslint-plugin-simple-import-sort`.

### Fixed

- [smoke]: Fix shelly smoke detection.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.2.3] - 2026-02-07

### Changed

- [package]: Updated dependencies.
- [package]: Bumped package to automator v.3.0.6.
- [package]: Bumped node-ansi-logger to v.3.2.0.
- [vite]: Added cache under .cache/vite.
- [workflow]: Migrated to trusted publishing / OIDC. Since you can authorize only one workflow with OIDC, publish.yml now does both the publishing with tag latest (on release) and with tag dev (on schedule or manual trigger).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.2.2] - 2026-01-20

### Added

- [matter]: Conformance to Matter 1.4.2 and matterbridge 3.5.x.
- [thermostat]: Conformance to Matter 1.4.2.

### Changed

- [package]: Updated dependencies.
- [package]: Updated package to automator v. 3.0.0.
- [package]: Refactored Dev Container to use Matterbridge mDNS reflector.
- [package]: Requires Matterbridge v.3.5.0.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.2.1] - 2025-12-12

### Changed

- [package]: Updated dependencies.
- [package]: Updated to the current Matterbridge signatures.
- [package]: Required matterbridge v.3.4.0.
- [package]: Updated to the Matterbridge Jest module.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.2.0] - 2025-11-14

### Added

- [test]: Refactored real tests on Gen 1/2/3.
- [test]: Refactored all test for consistency with the matterbridge test setup.
- [package]: Updated to the current Matterbridge signatures.

### Changed

- [package]: Updated dependencies.
- [package]: Bumped package to automator v. 2.0.12.
- [jest]: Updated jestHelpers to v. 1.0.12.
- [workflows]: Use shallow clones and --no-fund --no-audit for faster builds.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.2] - 2025-09-28

### Added

- [workflows]: Ignore any .md in build.yaml.
- [workflows]: Ignore any .md in codeql.yaml.
- [workflows]: Ignore any .md in codecov.yaml.
- [workflows]: Improved speed on Node CI.
- [devcontainer]: Added the plugin name to the container.
- [devcontainer]: Improved performance of first build with shallow clone.

### Changed

- [package]: Updated package to Automator v. 2.0.7.
- [package]: Updated dependencies.
- [jest]: Updated jestHelpers to v. 1.0.6.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.1.1] - 2025-07-22

### Added

- [npm]: The dev of matterbridge-shelly is published with tag **dev** on **npm** each day at 00:00 UTC if there is a new commit.
- [DevContainer]: Added support for the [**Matterbridge Plugin Dev Container**](https://github.com/Luligu/matterbridge/blob/dev/README-DEV.md#matterbridge-plugin-dev-container) with optimized named volumes for `matterbridge` and `node_modules`.
- [GitHub]: Added GitHub issue templates for bug reports and feature requests.
- [ESLint]: Refactored the flat config.
- [ESLint]: Added the plugins `eslint-plugin-promise`, `eslint-plugin-jsdoc`, and `@vitest/eslint-plugin`.
- [Jest]: Refactored the flat config.
- [Vitest]: Added Vitest for TypeScript project testing. It will replace Jest, which does not work correctly with ESM module mocks.
- [JSDoc]: Added missing JSDoc comments, including `@param` and `@returns` tags.
- [CodeQL]: Added CodeQL badge in the readme.
- [Codecov]: Added Codecov badge in the readme.

- [Jest]: Jest test on WsClient with coverage 100%.
- [Jest]: Jest test on WsServer with coverage 100%.
- [Jest]: Jest test on CoapServer with coverage 100%.
- [Jest]: Jest test on ShellyDevice with coverage 100%.

- [triphase]: Added support for shellypro3em with profile triphase. Four PowerMeters are created: the first is the total, then phase A, B and C.
- [pro]: Added support for returned energy.
- [BLU]: Added bthomedevice_event for BLU buttons.
- [config]: Added the default config file for new setups (requires Matterbridge 3.1.5).

### Changed

- [package]: Updated package to Automator v. 2.0.2.
- [package]: Updated dependencies.
- [storage]: Bumped `node-storage-manager` to 2.0.0.
- [logger]: Bumped `node-ansi-logger` to 3.1.1.
- [package]: Required matterbridge 3.1.4.
- [package]: Updated workflows.
- [worflows]: Removed workflows running on node 18 since it reached the end-of-life in April 2025.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.10] - 2025-05-26

### Added

- [shelly]: Verified firmware 1.6.2.
- [shelly]: Verified firmware 1.6.1.

### Changed

- [package]: Updated package.
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 3.0.4.

### Fixed

- [energy]: Fixed reading of energy component coming not rounded from certain devices.
- [mcast]: Fixed detection of coap setting in old gen1 devices.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.9] - 2025-04-30

### Added

### Changed

- [package]: Added tsconfig.jest.json with "isolatedModules": true for ts-jest.
- [package]: Updated package.
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 3.0.0.

### Fixed

- [WallDisplay]: Fixed PowerSource component.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.8] - 2025-04-19

### Breaking Changes

New device types:

- shellyflood device type has been updated from contact sensor to water leak sensor.
- shellysmoke device type has been updated from contact sensor to smoke sensor.
- the device type for all the rgb lights has been updated from colorTemperatureLight to extendedColorLight. This solves SmartThings issues with color lights.

If your controller has issues detecting the new device type, blacklist these devices, restart, wait 5 minutes, remove the blacklist and restart again. This will create a new endpoint on the controller.
For shellyflood, if you have SmartThings, blacklist the Temperature entity for each flood device with deviceEntityBlackList to allow the controller to setup the correct driver.

### Added

- [Cct]: Added support for Cct component of Shelly Pro RGBWW PM in rgbcct mode. Thanks https://github.com/ericdispencer.
- [CoIoT]: Refactor decoding of cit/s to send a single event.
- [CoIoT]: Added Inputs components decoding.
- [CoIoT]: Added overpower decoding.
- [ShellyWsServer]: Added check for ws:// in the settings of the device web ui.

### Changed

- [CoIoT]: The cit/s and cit/d response file in debug mode are saved with the device id name.
- [extenedColorLight]: Added extenedColorLight for rgb color device (solve SmartThings issues with color lights).
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 2.2.9.

### Fixed

- [restart]: Fixed the case when a device with sleep mode has not updated the cache file. Thanks Pasqualito.
- [entity]: Fixed the black list of PowerMeter in deviceEntityBlackList. Thanks Tamer.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.7] - 2025-04-13

### Added

- [shelly]: Added more information on the log for disconnection events.
- [ShellyWsClient]: Added immediate offline event in case of WebSocketClient errors.

### Changed

- [package]: Updated dependencies.
- [shellyflood]: Updated the device type from contact sensor to water leak sensor.
- [shellysmoke]: Updated the device type from contact sensor to smoke sensor.

### Fixed

- [restart]: Fixed the case when a device with sleep mode sends config changed.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.6] - 2025-04-02

### Added

- [Gen4]: Added support for Gen4 devices.
- [SHTRV-01]: Added support for Shelly TRV Gen1 (SHTRV-01). Thanks https://github.com/vandan380.
- [SHRGBWW-01]: Added support for Shelly RGBW1 Gen1 (SHRGBWW-01). Thanks D.D.
- [Shelly]: Optimized Shelly class Jest test.
- [CoIoT]: Optimized /cit/d request using http instead of coap. Thanks D.D.

### Changed

- [package]: Updated package.
- [package]: Updated dependencies.

### Fixed

- [battery]: Fixed voltage reading for Gen1 battery powered devices.
- [configUrl]: When a device IP change is detected, the configUrl is updated too.
- [CoIoT]: Fixed wrong error message for the first generation of Gen 1 device that don't have peer and enable in the CoIoT component. Thanks D.D.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.5] - 2025-03-19

### Added

- [config] Added config action: manually add a device with IP address. It allows to add the devices that are not discovered on the network with the mdns.
- [config] Added config action: remove a device from the storage with its device id. It allows to remove from the storage a single device when it has been removed from the network.
- [config] Added config action: scan network. It will send a mdns request on the network.
- [mdns] Added a fully automatic IP change detection when the device is discovered on a different IP (no need to restart).
- [shelly] Verified AZ Plug Gen3.
- [shelly] Verified PlugSG3 Matter Gen3.
- [BLU]: Verified new BLU firmware 1.0.22 on all BLU devices.
- [TRV]: Verified new BLU TRV firmware 1.2.1.

### Removed

- [fetch]: Removed node-fetch package and use the global fetch.

### Changed

- [config] Removed enableConfigDiscover and deviceIp. Replaced by a config action (manually add a device with IP address).
- [package]: Updated package.
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 2.2.5.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.4] - 2025-03-13

### Added

- [MdnsScanner]: Refactor Jest test to include all gen 1, 2, 3 and 4 devices mdns responses (gen 4 are still not supported and blocked).
- [CoapServer]: CoapServer v. 2.0.0.
- [WsServer]: WsServer v. 1.3.1.
- [WsClient]: WsClient v. 2.0.2.
- [Shelly]: Shelly v. 2.2.0.
- [ShellyDevice]: ShellyDevice v. 3.1.0
- [shelly]: Refactor fetchInterval logic to reduce cpu load and network traffic on the board in the first 5 minutes from start.
- [shelly]: Added check of ws component configuration for gen 2+ battery powered device (i.e. shellyhtg3).
- [shelly]: Optimized state updates for gen 1 and gen 2+ devices.

### Changed

- [CoapServer]: Removed log of error message for shellymotionsensor and shellymotion2 that don't answer to the /cit/s and /cit/d CoIoT requests.
- [package]: Updated package.
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 2.2.4.

### Fixed

- [platform]: Fixed initial values of battery component.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.3] - 2025-03-05

### Added

- [MdnsScanner]: Added discovery of gen 4 devices.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.2] - 2025-03-05

### Changed

- [package]: Updated dependencies.

### Fixed

- [platform]: Fixed edge case for select and unselect.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.1] - 2025-03-02

### Changed

- [blugateway]: The BLU gateways can now be disabled (with whiteList or blackList). The paired BLU devices are exposed even if the gateway is disabled.
- [mDns]: The MdnsScanner doesn't stop anymore after 10 minutes. Once all the devices have been discovered, it is possible to disable it in the config to reduce the network traffic.
- [platform]: Refactor select devices and entities for the select in the frontend.
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 2.2.1.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [2.0.0] - 2025-02-27

### Added

- [platform]: Optimized memory and memory release.
- [shelly]: Optimized memory and memory release.
- [shelly]: Added online offline status on matter.
- [BLU]: Verified firmware 1.0.21.
- [TRV]: Verified firmware 1.2.0.
- [WIFI]: Verified firmware 1.5.0.

### Changed

- [package]: Updated package.
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 2.2.0.

### Fixed

- [platform]: Removed coiot component from Select.
- [select]: Fix bthomesensor_event with select Button.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.1.6] - 2025-02-11

### Added

- [wsClient]: Optimized wsClient Jest test.
- [wsClient]: Optimized memory moving the PowerSource cluster to the main endpoint. The controller can see the devices as new.

### Changed

- [package]: Updated package.
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 2.1.5.

### Fixed

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.1.5] - 2025-02-02

### Added

- [package]: Optimized imports.
- [wsClient]: Optimized wsClient and wsClient Jest test.

### Changed

- [package]: Updated package.
- [package]: Updated dependencies.
- [plugin]: Requires Matterbridge 2.1.0.

### Fixed

- [switch]: Update triggerSwitch logic for edge.
- [shellywalldisplay]: Fix NotifyEvent for "user_1".

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.1.4] - 2025-01-20

### Added

- [platform]: Refactor onStart to await device creation to address some cases where the controller reset the configuration on slow host.
- [selectDevice]: Added selectDevice to deviceIp to get the components names from a list in the config editor.
- [em1data]: Added update for total_act_energy in onConfigure.
- [package]: Requires matterbridge 1.7.3.

### Changed

- [package]: Updated dependencies.

### Fixed

- [em1data]: Fixed typo em1data.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.1.3] - 2025-01-11

### Added

- [selectDevice]: Added selectEntity to get the components names from a list in the config editor.
- [selectDevice]: Added the possibility to exclude PowerSource.
- [schema]: Configured all lists to not have duplicates.
- [package]: Requires matterbridge 1.7.2.

### Changed

- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.1.2] - 2025-01-08

### Added

- [selectDevice]: Added selectDevice to get the device names from a list in the config editor.
- [package]: Requires matterbridge 1.7.1.

### Changed

- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.1.1] - 2024-12-22

### Added

- [matter]: Add list generation of device types and cluster servers used in the plugin for the certification.
- [plugin]: Add the possibility to validate shelly wifi devices by name, id and mac (i.e. you can put in the blacklist and whitelist the device name given in the web UI, the shelly id or the shelly mac).
- [plugin]: Add the possibility to validate shelly BLU devices by name and mac (i.e. you can put in the blacklist and whitelist the device name given in the gateway web UI or the shelly BLU mac). If you put a shelly BLU in the white list, you need to put also his BLU gateway on the white list.
- [plugin]: Refactor child endpoint creation in ShellyPlatform to use addChildDeviceType and addRequiredClusterServers.
- [platform]: Added a check for endpoint numbers changes.
- [readme]: Update COMPONENTS.md and README.md for clarity on blacklisting components.

### Changed

- [package]: Updated dependencies.

### Fixed

- [configure]: Fixed async loop.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.1.0] - 2024-12-14

### Added

- [package]: Verified to work with matterbridge edge (matter.js new API).
- [package]: Requires matterbridge 1.6.6.
- [shelly]: Remove from discovered devices the device with mongoose firmware. We ignore them.
- [shelly]: Add shellyIdentifyCommandHandler.
- [BLU]: Add validate against white and black list for BLU devices. If you put a shelly BLU in the white list, you need to put also his BLU gateway on the white list.
- [BLU]: Add global and single device component black list. You can now exclude a shelly component globally or on a device base (available also for BLU devices).
- [matter]: Add tagList to the descriptor cluster.

### Changed

- [shelly]: Refactor shellySwitchCommandHandler.
- [shelly]: Refactor shellyLightCommandHandler.
- [shelly]: Refactor shellyCoverCommandHandler.
- [colorControl]: Refactor configuration of the cluster.
- [electricalSensor]: Refactor electrical measurements initial configuration.
- [matter]: Update all device types.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.11] - 2024-12-04

### Added

- [Jest]: Jest coverage 100% on shellyProperty
- [Jest]: Jest coverage 100% on shellyComponent
- [shelly]: Verified support for shelly2pmg3 (Shelly 2PM Gen 3) mode cover with firmware 1.4.99-2pmg3prod0-ge3db05c.
- [shelly]: The cache file is saved for all sleepy devices when they wake up.
- [Jest]: Jest test on shelly2pmg3 mode cover (mock and real)

### Changed

- [package]: Requires matterbridge 1.6.5.
- [package]: Updated dependencies.
- [platform]: The ShellyPlatform class has grown too much: moved the shellySwitchCommandHandler, shellyLightCommandHandler, shellyCoverCommandHandler and shellyUpdateHandler methods to separate files.
- [platform]: Refactor Matter Thermostat component for WallDisplay
- [platform]: Refactor Matter Thermostat component for BLU Trv
- [levelControl]: Fix max level to 254.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.10] - 2024-11-21

### Added

- [edge]: Preliminary updates to support Matterbridge edge (matter.js new API).
- [Jest]: Refactor Jest real tests for Gen3 devices
- [Jest]: Refactor Jest mock tests for Gen3 devices
- [Jest]: Added Jest mock tests for shellyswitch25 switch and cover mode

### Changed

- [ShellyCommandHandler]: Refactor shellyCommandHandlers.
- [BTHome]: Update scanBTHomeComponents to the new BLU firmware 1.0.20 (model identification changes from v1.0.18).
- [log]: Show username and password with \*\*\*\* in logs.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.9] - 2024-11-11

### Added

- [shelly1]: Added support (with 1 temperature and 1 humidity) for external temperature and humidity addon (thanks IvoGruber).
- [ShellyPlusAddon]: Verified support with sensor temperature DS18B20.
- [ShellyPlusAddon]: Verified support with sensor temperature and humidity DHT22.
- [shelly]: Added change of device IP address without restart when mDns detect new IP.
- [CoIoT]: Added cfgChanged event.

### Changed

- [log]: Changed level for CoIoT configuration messages from notice to warn.
- [package]: Requires matterbridge 1.6.0.
- [package]: Updated dependencies.

### Fixed

- [BTHome]: Fixed log level for BLU devices.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.8] - 2024-10-23

### Fixed

- [BTHome]: Fixed issue to BTHome components discovery.

### Changed

- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.7] - 2024-10-23

### Added

- [shelly]: Added both mode HueAndSaturation and ColorTemp to Shelly Bulb (SHCB-1) with switching between color and white mode.

### Changed

- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.6] - 2024-10-21

### Changed

- [package]: Updated package.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.5] - 2024-10-21

### Added

- [shelly]: Verified support for shellyhtg3 (Shelly H&T Gen 3) with new firmware 1.4.5-gbf870ca.
- [shelly]: Added event awake to save sleepy device cache file.
- [shelly]: Added scheduled_restart event from Sys to set the devices that will not be loaded from cache at restart.
- [shelly]: Added config_changed event from Sys to set the devices that will not be loaded from cache at restart.
- [shelly]: Added ota_begin, ota_progress and ota_success events from Sys to set the devices that will not be loaded from cache at restart.
- [shelly]: Added ColorTemp to Shelly Duo and Shelly Bulb in white mode.
- [cockpit]: Added cockpit dashboard 1.0

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.4] - 2024-10-17

### Added

- [shelly]: Added support for shellyht (Shelly H&T Gen 1) with firmware v1.14.0-gcb84623 and added Jest test (components: Temperature, Humidity and Battery). Verified and tested by Tamer.
- [shelly]: Added mdns Jest test for shellyht (Shelly H&T Gen 1) with firmware v1.14.0-gcb84623.

### Changed

- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.3] - 2024-10-15

### Added

- [shelly]: Verified support for blutrv with new firmware 20241011-050134/v1.0.1@ed260994.

### Changed

- [plugin]: Changed required version of matterbridge to 1.5.9.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.2] - 2024-10-13

### Added

- [shelly]: Added scheduled_restart event from Sys to set the devices that will not be loaded from cache at restart.
- [shelly]: Added component Devicepower.
- [shellyplussmoke]: Added battery readings (battery level and voltage) to shellyplussmoke and shellyhtg3 (all devices with Devicepower component).

### Fixed

- [BTHome]: Fixed issue to BTHome components discovery.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.1] - 2024-10-10

### Added

- [shelly]: Verified support for shellyblugwg3 (BLU Gateway Gen 3) with new firmware v1.4.99-blugwg3prod2.
- [shelly]: Verified support for blutrv with new firmware 20241004-125638/main@4b7c4712+.
- [shelly]: Added support for external sensors of blutrv.

### Fixed

- [BTHome]: Added type checking to BTHome components discovery.
- [BTHome]: Fixed the case when blutrv ids and bthomedevice ids are different in the shellyblugwg3 config.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [1.0.0] - 2024-10-07

There are a lot of new features in this first production release. Please take the the time to read this CHANGELOG and the README.

To allow an easy update to the new version, please after the update, restart, wait at least 15 minutes for all devices to report and save the cache file, open the config from the frontend and confirm it even if you didn't change anything and restart again.

### Added

- [shelly]: Added support for BLU Wall Switch 4.

- [shelly]: Added support for BLU RC Button 4.

- [shelly]: Added support for BLU TRV with firmware v20240926-201942.

- [shelly]: Added support for shellyblugwg3 (BLU Gateway Gen 3) with firmware v1.4.99-blugwg3prod1 and added Jest test (it exposes also "Enable LED" with the ModeSelect cluster).

- [shelly]: Added mdns Jest test for shellyblugwg3 (BLU Gateway Gen 3) with firmware v1.4.99.

- [shelly]: Verified support for shellypro2cover with firmware v1.4.2 and added Jest test. Verified and tested by Tamer.

- [shelly]: Added mdns Jest test for shellypro2cover with firmware v1.4.2.

- [shelly]: Verified support for shellyplugsg3 with firmware v1.2.3-plugsg3prod0-gec79607 and added Jest test.

- [shelly]: Added mdns Jest test for shellyplugsg3 with firmware v1.4.99.

- [shelly]: Verified support for shelly2pmg3 with firmware v1.4.99-2pmg3prod0-ge3db05c and added Jest test.

- [shelly]: Added mdns Jest test for shelly2pmg3 with firmware v1.4.99.

- [shelly]: Added component Thermostat.

- [shelly]: Added support for shellywalldisplay mode thermostat with firmware v2.2.1 and added Jest test.

- [config]: Added the "switchList", "lightList" and "outletList" to individually configure how to expose a switch, regardless of the global option.

- [config]: Added the "inputContactList" to individually configure a device to expose the Input component as contact sensor, regardless of the global option (you can disable the Input component globally and enable it only for single devices).

- [config]: Added the "inputMomentaryList" to individually configure a device to expose the Input component as momentary switch, regardless of the global option (you can disable the Input component globally and enable it only for single devices).

- [config]: Added the "inputLatchingList" to individually configure a device to expose the Input component as latching switch, regardless of the global option (you can disable the Input component globally and enable it only for single devices).

- [config]: Added the "inputEventList" to individually configure a device to expose the Input event component, regardless of the global option (you can disable the Input event component globally and enable it only for single devices).

- [config]: Removed EveHistory electrical measurements since Home Assistant supports Matter 1.3 electrical measurements from version 2024.10.

- [config]: Added the "nocacheList" to individually configure a device not to be loaded from the cache at restart. The devices "shellywalldisplay" and "shellyblugwg3" are never loaded from the cache even if they are not on the list.

- [BLU]: Added sensor data in configuration process (all states and measurements are immediately available on the controller).

### Changed

- [package]: Updated dependencies.

### Fixed

- [ShellyWsClient]: Changed message from warning to debug for unknown response.

- [shelly BLU]: Fixed bthome discover when one BLU is paired with more then one gateway.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.11.0] - 2024-10-01

### Added

- [shelly]: Added component Illuminance.
- [shelly]: Added support for shellywalldisplay with firmware v2.2.1 and added Jest test. Verified and tested by Tamer.

### Changed

- [ShellyMdnsScanner]: Refactor Jest test.
- [package]: Optimized the package for space and speed for rock-s0.
- [package]: Updated dependencies.

### Fixed

- [ShellyMdnsScanner]: Fixed name discovered for shellyplug-s
- [ShellyDevice]: Fixed normalizeId.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.10.0] - 2024-09-26

### Added

- [shelly]: Added component Gas.
- [shelly]: Added support for shellygas with firmware v1.14.0 and added Jest test. Verified and tested by Tamer.
- [shelly]: Added component Smoke.
- [shelly]: Added support for shellyplussmoke with firmware v1.4.2 and added Jest test. Verified and tested by Tamer.
- [test]: Added Jest test for ShellyWsServer
- [test]: Added Jest test for ShellyWsClient
- [test]: Added Jest test for real gen 1 devices
- [test]: Added Jest test for real gen 2 devices
- [test]: Added Jest test for real gen 3 devices
- [shelly]: Added a cache validation random interval for all not sleeping devices.

### Changed

- [shelly]: All devices are loaded from cache to speed up the loading phase in huge networks.
- [shelly]: Added electricalSensor device type to Switch, Light and Cover components when enabled (will be supported by Home Assistant v. 2024.10).
- [package]: Updated dependencies.

### Fixed

- [covery]: Fixed cover closed for gen 2 devices.
- [mdns]: Fixed gen discovery.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.9.10] - 2024-09-19

### Changed

- [ShellyWsClient]: Refactor wsClient to send different src client id.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.9.9] - 2024-09-17

### Changed

- [matterbridge]: Removed Matterbridge deprecated method to get the child endpoints.
- [package]: Updated dependencies.

### Fixed

- [shelly]: Fixed the bug in configure when postfix is used.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.9.8] - 2024-09-13

### Added

- [shelly]: The Input components are not added when they are not enabled in the device web page.
- [shelly]: Input components configured like Button are now supported as momentary switches if exposeInputEvent=momentary.
- [shelly]: Configure Light and Rgb components.
- [shelly]: Extended support for Matter 1.3 electrical measurement clusters (they will soon be released in Home Automation).

### Verified

- [shelly]: Verified shellyplus010v with firmware v. 1.4.2 and added Jest test.
- [shelly]: Verified shellyplusi4 (DC) with firmware v. 1.4.2 and added Jest test.

### Changed

- [package]: Updated typescript to 5.6.2.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.9.7] - 2024-09-09

### Added

- [config]: Added option "postfix" to postfix the matter serial number to avoid eventual collisions with other devices on the network (default empty string).
- [config]: Added option "failsafeCount" to avoid to start the bridge when some network issue prevents to load all devices (default 0 = disabled).
- [matterbridge]: Added a check of the current Matterbridge version (required v1.5.4).

### Verified

- [shelly]: Verified shellyprodm1pm with firmware v. 1.4.2 and added Jest test (this device needs to be calibrated to enable level control).
- [shelly]: Verified shelly1g3 with firmware v. 1.4.2 and added Jest test.
- [shelly]: Verified shelly1pmg3 with firmware v. 1.4.2 and added Jest test.
- [shelly]: Verified shellyi4g3 with firmware v. 1.4.2 and added Jest test.

### Changed

- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.9.6] - 2024-09-06

### Verified

- [shelly]: Verified shellyplusplugs with firmware v. 1.4.2 and added Jest test.
- [shelly]: Verified shellybulbduo with firmware v. 1.14.0 and added Jest test.
- [shelly]: Verified shellycolorbulb (mode color and white) with firmware v. 1.14.0 and added Jest test.

### Fixed

- [shelly]: Fixed mode detection (color/white) for Shelly DUO RGBW.

### Changed

- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.9.5] - 2024-09-04

### Added

- [package]: Update to matter.js 0.10.0

### Changed

- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.9.4] - 2024-09-03

### Added

- [package]: Added sponsor and refactor README.md
- [package]: Verified shellyrgbw2 with profile: white
- [package]: Verified effects of upgrade to matter.js 0.10.0

### Changed

- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.9.3] - 2024-08-29

### Added

- [shelly]: When an already discovered and stored device is discovered with a new address, the change is registered and takes effect after restarting.
- [shelly]: Added support for shellypro3em (monophase only).
- [shelly]: Added a guide to add and debug BLU devices https://github.com/Luligu/matterbridge-shelly/blob/dev/BLU.md.

### Fixed

- [shelly]: Fixed WindowCovering.MovementStatus for Gen. 1 rollers

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.9.2] - 2024-08-28

### Changed

- [package]: Updated dependencies.
- [covers]: refactor Cover and Roller components for WindowCovering cluster.

### Fixed

- [package]: Fixed dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.9.1] - 2024-08-20

### Changed

- [shelly]: Refactor ShellyComponent and ShellyComponent jest tests.
- [shelly]: Refactor ShellyUpdateHandler with stronger type checking.
- [shelly]: Refactor LightCommandHandler with stronger type checking.
- [shelly]: Refactor CoverCommandHandler with stronger type checking.
- [package]: Updated dependencies.

### Added

- [plugin]: Added exposeInputEvent option to the config.
- [package]: Updated readme.MD with guidelines to add gen. 2 and 3 wifi battery-powered devices (e.g. shellyhtg3).
- [shelly]: Added support for shelly0110dimg3.

### Fixed

- [package]: Fixed dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.9.0] - 2024-08-14

### Added

- [shelly]: Added support for BLU devices (beta).
- [shelly]: Added support for Shelly BLU Button1 - SBBT-002C.
- [shelly]: Added support for Shelly BLU DoorWindow - SBDW-002C.
- [shelly]: Added support for Shelly Shelly BLU HT - SBHT-003C.
- [shelly]: Added support for Shelly BLU Motion - SBMO-003Z.
- [shelly]: Added PowerSource.BatChargeLevel.Warning state when the battery is below 20%.
- [shelly]: Added PowerSource.BatChargeLevel.Critical state when the battery is below 10%.
- [shelly]: Added component Humidity (humidity).
- [shelly]: Added detection of sleeping devices Gen. 2 and Gen. 3 (e.g. shellyhtg3).
- [shelly]: Added WsServer to get updates and events from Gen. 2 and Gen 3. devices with sleep mode.
- [shelly]: Added support for shellyhtg3 (beta).

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.8.1] - 2024-08-12

### Changed

- [package]: Updated dependencies.
- [package]: Updated readme.MD with guidelines to add wifi battery-powered devices.
- [package]: Update readme.MD with guidelines to add BLU devices.
- [shelly]: Refactor WsClient and WsClient jest tests.
- [fetch]: Changed timeout for fetch to 10 secs.

### Added

- [plugin]: Added debugWs option to the config.
- [plugin]: Enabled enableBleDiscover option in the config.
- [shelly]: Added support for BLU devices (alpha).

### Fixed

- [shelly]: Added strict type checking to updates from devices to prevent validation errors caused by unsupported devices or firmware.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.8.0] - 2024-08-09

### Added

- [shelly]: Added support for wifi battery powered devices.
- [shelly]: Added support for wifi battery powered devices with sleep_mode.
- [shelly]: Added component Battery (level and charging).
- [shelly]: Added component Sensor (motion and contact).
- [shelly]: Added component Lux (luminance).
- [shelly]: Added component Temperature (temperature).
- [shelly]: Added component Vibration (vibration).
- [shelly]: Added component Flood (flood).
- [shelly]: Added component Rgb (rgb).
- [shelly]: Added component Rgbw (rgbw).
- [shelly]: Added support for event, event_cnt Input components (they are always momentary switch in matter).
- [shelly]: Added support for shellybutton1.
- [shelly]: Added support for shellymotionsensor.
- [shelly]: Added support for shellymotion2.
- [shelly]: Added support for shellydw1.
- [shelly]: Added support for shellydw2.
- [shelly]: Added support for shellyflood.
- [shelly]: Added support for shellyplusrgbwpm in rgb mode
- [fetch]: Added a timeout of 5 secs to fetch (for devices with sleep mode).

### Changed

- [package]: Updated dependencies.
- [package]: Updated typescript-eslint to 8.0.0.
- [shelly]: Refactor MdnsScanner and MdnsScanner jest test.
- [shelly]: Refactor CoapServer and CoapServer jest test.

### Verified

- [shelly]: Verified shellypro1pm with firmware v. 1.4.0
- [shelly]: Verified shellypro2pm profile switch with firmware v. 1.4.0
- [shelly]: Verified shellypro2pm profile cover with firmware v. 1.4.0
- [shelly]: Verified shellypro4pm with firmware v. 1.4.0
- [shelly]: Verified shellyproem50 with firmware v. 1.4.0
- [shelly]: Verified shellyplus1 with firmware v. 1.4.0
- [shelly]: Verified shellyplus1pm with firmware v. 1.4.0
- [shelly]: Verified shellyplus2pm profile switch with firmware v. 1.4.0
- [shelly]: Verified shellyplus2pm profile cover with firmware v. 1.4.0
- [shelly]: Verified shellyplusi4 with firmware v. 1.4.0
- [shelly]: Verified shellyplusrgbwpm with firmware v. 1.4.0
- [shelly]: Verified shelly1mini with firmware v. 1.4.0
- [shelly]: Verified shelly1pmmini with firmware v. 1.4.0
- [shelly]: Verified shellypmminig3 with firmware v. 1.4.0
- [shelly]: Verified shelly1minig3 with firmware v. 1.4.0
- [shelly]: Verified shelly1pmminig3 with firmware v. 1.4.0
- [shelly]: Verified shelly1 with firmware v. 1.14.0
- [shelly]: Verified shelly1l with firmware v. 1.14.0
- [shelly]: Verified shellybutton1 with firmware v. 1.14.0
- [shelly]: Verified shellymotionsensor with firmware v. 2.2.4
- [shelly]: Verified shellymotion2 with firmware v. 2.2.4
- [shelly]: Verified shellyflood with firmware v. 1.14.0
- [shelly]: Verified shellydw1 with firmware v. 1.14.0
- [shelly]: Verified shellydw2 with firmware v. 1.14.0
- [shelly]: Verified shellyplug-s with firmware v. 1.14.0
- [shelly]: Verified shellyplugsg3 with firmware v. 1.2.2
- [shelly]: Verified shellyem3 with firmware v. 1.14.0
- [shelly]: Verified shellyemg3 with firmware v. g1216eb0
- [shelly]: Verified shellyddimmerg3 with firmware v. g55db545

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.7.5] - 2024-07-28

### Changed

- [imports]: Updated matterbridge imports (the plugin needs Matterbridge >= 1.4.1).
- [package]: Updated dependencies.
- [logger]: Update node-ansi-logger to 2.0.6.
- [storage]: Update node-persist-manager to 1.0.8.
- [shelly]: Changed update available message only for stable updates (ignore beta updates).

### Fixed

- [shelly]: Fixed issue when Input.state is null.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.7.4] - 2024-07-23

### Changed

- [imports]: Updated matterbridge imports.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.7.3] - 2024-07-10

### Changed

- [imports]: Updated matterbridge imports.
- [package]: Updated dependencies.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.7.2] - 2024-07-09

### Changed

- [package]: Updated dependencies.
- [imports]: Updated matterbridge imports.

### Fixed

- [shelly]: Fixed issue caused by a shelly with undefined data.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.7.1] - 2024-07-05

### Changed

- [package]: Updated dependencies (ws and coap)

### Fixed

- [shelly]: Fixed issue caused by a shelly gen 1 when it sends a CoIoT message /cit/d without blk.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.7.0] - 2024-06-30

### Changed

- [Input]: The Input component is now fully supported. The Input can be set in the config like disabled, contact, momentary or latching.

### Fixed

- [PowerMeter]: Fixed voltage error message in PowerMeter.
- [shelly]: Fixed authentication.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.6.1] - 2024-06-28

### Changed

- [firmware]: The recent firmware update for Gen 2 and Gen. 3 devices changed the way data is sent. This fix the electrical readings.
- [package]: Updated eslint to 9.6.0

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.6.0] - 2024-06-26

### Added

- [configure]: Introduced `onConfigure()` for the persisted attributes of the OnOff cluster and WindowCovering cluster. The attributes are now updated from Shelly devices.
- [websocket]: Implemented an interval check for Gen 2 and Gen 3 devices to verify if the WebSocket client is still connected. The system will attempt to reconnect and log a message if it fails.

### Changed

- [package]: Updated dependencies

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.5.1] - 2024-06-25

### Added

- [color]: Added ColorControl cluster to shelly device with rgb.
- [current]: Added the current value to EveHistory electrical cluster.

### Fixed

- [cover]: Fix cover move to position for gen 2.
- [power]: Fix power value update.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.4.0] - 2024-06-23

### Added

- [update]: If the device has a firmware update available, a message is displayed.
- [update]: If the device's CoIoT is not correctly set, a message is displayed.

### Fixed

- [deviceGen2]: Fix mdnsDiscovery for gen 2 pro devices. When you upgrade select resetStorageDiscover on the first start please.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.3.3] - 2024-06-21

### Added

- [deviceGen2]: Fix power meter update from gen. 2/3 devices.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.3.2] - 2024-06-21

### Added

- [Gen. 1]: PowerMeter and fix update from gen. 1 devices.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>

## [0.3.1] - 2024-06-19

First published release.

<a href="https://www.buymeacoffee.com/luligugithub"><img src="https://matterbridge.io/assets/bmc-button.svg" alt="Buy me a coffee" width="80"></a>
