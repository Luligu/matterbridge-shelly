# `matter.js` (0.18) Conformancy vs Matter 1.6.1 Spec (`OO` + `LT`, managed transitions disabled) — Gemini 4 Carbon (Medium)

1. **`Step` / `StepWithOnOff` with `stepSize === 0` is not rejected** (`LevelControlServer.js` L293–L347)
   - **Spec (§ 1.6.7.3.4)**: `StepSize == 0` SHALL have no effect and return `INVALID_COMMAND`.
   - **`matter.js`**: `@matter/model` has no `min: 1` constraint on `StepSize`, and `step()`/`stepWithOnOff()`/`stepLogic()` never check `stepSize === 0` (unlike `move()`/`moveWithOnOff()`, which reject `rate === 0` with `Status.InvalidCommand`).
   - **Impact**: `stepWithOnOff(Up, stepSize=0)` while `OnOff = false` and `currentLevel > 1` succeeds, sets `OnOff = true`, emits `stepWithOnOff`, and sends `Level()` + `On()` to Shelly.

2. **`*WithOnOff` commands do not update `GlobalSceneControl`, `OnTime`, or `OffWaitTime`** (`LevelControlServer.js` L432–L458)
   - **Spec (§ 1.6.4.1.4, § 1.5.6.3, § 1.5.8 Figure 2)**: Any `*WithOnOff` command that sets `OnOff = TRUE` SHALL set `GlobalSceneControl = TRUE` and clear `OffWaitTime = 0` (when `OnTime == 0`); setting `OnOff = FALSE` SHALL clear `OnTime = 0` and enter Delayed Off if `OffWaitTime > 0`.
   - **`matter.js`**: `#turnOnForLevel()` writes `onOff.state.onOff = true` and `#coupleOnCommit()` writes `onOff.state.onOff = false` directly, bypassing `OnOffServer.on()`/`off()`. As a result, `globalSceneControl` is never restored to `true`, and timed-on / delayed-off timers and attributes are not updated.

3. **`#turnOnForLevel()` applies `OnLevel` on LevelControl `*WithOnOff` commands** (`LevelControlServer.js` L438–L444)
   - **Spec (§ 1.6.6.11)**: `OnLevel` applies only when `OnOff` becomes `TRUE` _"as a result of processing an On/Off cluster command"_.
   - **`matter.js`**: Calls `handleOnOffChange(true)` when `onLevel !== null`, transiently setting `currentLevel = onLevel` before `Transitions.start()` overwrites it with `targetLevel`. With `managedTransitionTimeHandling = false`, `targetLevel` overwrites it immediately in the same transaction, so final state is unaffected.

4. **`OnOffServer.onWithRecallGlobalScene()` unconditionally calls `this.on()`** (`OnOffServer.js` L119–L131)
   - **Spec (§ 1.5.7.5.1)**: `OnOff` should come from the recalled global scene, not an unconditional `On`.
   - **`matter.js`**: Always calls `await this.on()` after `recallGlobalScene()`, forcing `OnOff = true` even if the stored scene had `OnOff = false` (or no scene existed).

5. **`#optionsAllowExecution()` checks `this.features.onOff`** (`LevelControlServer.js` L530–L532)
   - **Spec (§ 1.6.4.1.3, § 1.6.6.9)**: `ExecuteIfOff = 0` must still block non-WithOnOff commands when `OnOff` is on the same endpoint and `FALSE`, even when `OO` is not set.
   - **Impact**: None for our lights (always `OO` + `LT`), and `MatterbridgeLevelControlServer.#executesIfOff()` intentionally mirrors it.

6. **`moveToLevel` / `moveToLevelWithOnOff` with `currentLevel === null` and non-zero `transitionTime`** (`LevelControlServer.js` L226–L234, L388–L390)
   - Even with `managedTransitionTimeHandling = false`, `transition()` calls `changePerS(this.currentLevel)` before `Transitions.start()` checks `manageTransitions`, throwing `Status.Failure` if `currentLevel === null` despite `level` being an absolute target.

# GPT-6 Astra (Codex)

Source audit of `matter.js` 0.18.1 against Matter 1.6.1 confirms five defects. Issue 3 is an internal discrepancy with no observable effect established when managed transitions are disabled.

1. **Confirmed — zero-size `Step` and `StepWithOnOff`.** §§ 1.6.7.3.4 and 1.6.7.6 require `INVALID_COMMAND` with no effect before Options processing. Both handlers lack the zero-size check. With `OnOff = false` and `CurrentLevel > MinLevel`, `StepWithOnOff` can turn on the endpoint and cause the Shelly listener to send `Level()` and `On()`. [Step handlers](https://github.com/matter-js/matter.js/blob/v0.18.1/packages/node/src/behaviors/level-control/LevelControlServer.ts#L414-L479) · [Shelly listener](src/module.ts#L897)
2. **Confirmed — missing scene and timer updates.** The Level Control commands write `OnOff` directly, leaving `GlobalSceneControl` false if it was false and leaving `OffWaitTime` set when turning on from Delayed Off with `OnTime = 0`. Turning off during Timed On fails to clear `OnTime` and start the delayed-off countdown. In § 1.5.8 Figure 2, turning off from Timed On enters Delayed Off. Turning off from ordinary On goes directly to Off. [Level Control coupling](https://github.com/matter-js/matter.js/blob/v0.18.1/packages/node/src/behaviors/level-control/LevelControlServer.ts#L597-L632)
3. **Internal discrepancy — `OnLevel` is applied during a Level Control command.** § 1.6.6.11 ties `OnLevel` to On/Off cluster commands. With managed transitions disabled, the requested target replaces the temporary `OnLevel` in the same transaction. Shelly endpoints also default `OnLevel` to `null`. [Level Control coupling](https://github.com/matter-js/matter.js/blob/v0.18.1/packages/node/src/behaviors/level-control/LevelControlServer.ts#L597-L617)
4. **Confirmed — global scene recall forces On.** If `GlobalSceneControl` is false and the stored scene has `OnOff = false`, the trailing `this.on()` overrides the recalled state required by § 1.5.7.5.1. The implementation also turns on if the scene is missing. That section leaves the missing-scene fallback unspecified. [On/Off recall handler](https://github.com/matter-js/matter.js/blob/v0.18.1/packages/node/src/behaviors/on-off/OnOffServer.ts#L171-L191)
5. **Confirmed upstream — `ExecuteIfOff` incorrectly depends on `OO`.** §§ 1.6.4.1.3 and 1.6.6.9 require the gate for the commands without On/Off when a same-endpoint On/Off server is off and the effective `ExecuteIfOff` bit is zero, including when `OO` is disabled. Shelly dimmable lights enable `OO`, so they avoid this case. [Level Control options check](https://github.com/matter-js/matter.js/blob/v0.18.1/packages/node/src/behaviors/level-control/LevelControlServer.ts#L729-L736)
6. **Confirmed edge case — absolute moves can fail from `CurrentLevel = null`.** Both `MoveToLevel` variants evaluate the numeric getter for a nonzero effective transition time before the immediate-transition path can apply the target. The getter throws `FAILURE` if the level is still null at that point. § 1.6.4.2 permits null, and § 1.6.7.1.1 defines no rejection for that state. [Level Control transition path](https://github.com/matter-js/matter.js/blob/v0.18.1/packages/node/src/behaviors/level-control/LevelControlServer.ts#L529-L548)

# Claude Opus 5.5 (Claude Code)

I checked each finding against the installed `@matter/node` 0.18.1 (`dist/esm`) and the Matter 1.6.1 Application Cluster spec. I reproduced findings 1 and 6 on a live `dimmableLight` endpoint (Matterbridge `invokeBehaviorCommand()`, a `subscribeCommand()` listener and the committed attributes). I agree with all six. Below is what each one means for Matterbridge and for this plugin.

1. **Agree, reproduced.** Starting from `OnOff = false` and `CurrentLevel = 127`, `stepWithOnOff(Up, stepSize 0)` succeeds. It sets `OnOff = true` and emits `stepWithOnOff`, so the Shelly listener sends `Level()` + `On()`. A plain `step(Up, 0)` while on is also executed and emitted.
   - **Matterbridge:** the `MatterbridgeLevelControlServer` JSDoc lists `request.stepSize === 0 (INVALID_COMMAND)` as a skip case, but `step()` and `stepWithOnOff()` call `super` without checking it. The documented behavior is not implemented. A guard before `super` (throw `StatusResponseError` with `Status.InvalidCommand`, no emit) would fix it for all plugins until matter.js does.
   - **Plugin:** `getFinalOnOff()` returns `true`, the same as the committed state, so the helper is consistent. The wrong part is that the command executes at all.

2. **Agree.** `#turnOnForLevel()` and `#coupleOnCommit()` write `onOff.state.onOff` directly, so `OnOffServer.on()`/`off()` never run. `GlobalSceneControl`, `OnTime` and `OffWaitTime` are not updated as § 1.6.4.1.4 and § 1.5.8 require.
   - **Plugin:** the device itself is unaffected. The listeners send `On()`/`Off()` from `getFinalOnOff()`, which follows § 1.6.4.1.2, so the Shelly ends in the right state. Only the Matter-side scene and timer attributes go stale. For example, `GlobalSceneControl` can stay `false` after a `*WithOnOff` turn-on, so a later `onWithRecallGlobalScene` is executed instead of discarded.

3. **Agree, no observable effect here.** `createDefaultLevelControlClusterServer()` defaults `onLevel` to `null`, so `#turnOnForLevel()` returns before `handleOnOffChange(true)`. With a non-null `OnLevel`, the immediate transition overwrites it in the same transaction, and the listener reads the final `CurrentLevel`.

4. **Agree.** § 1.5.7.5.1 says the recall updates OnOff "accordingly", but the trailing `await this.on()` forces `OnOff = true`. I saw a related detail in the tests: the recall itself emits `on` or `off` from the stored scene, then `on()` emits `on`, then `onWithRecallGlobalScene` is emitted (three emits).
   - **Plugin:** `getFinalOnOff()` returns `true` for `onWithRecallGlobalScene`. That matches matter.js and the committed state, not the spec when the stored scene has `OnOff = false`. If matter.js is fixed, the helper should return the recalled OnOff instead (e.g. read after the recall, or leave the state unchanged and rely on the scene's own `on`/`off` emit).

5. **Agree, not reachable here.** `#optionsAllowExecution()` returns `true` when `OO` is off, contrary to § 1.6.4.1.3 ("Even if the On/Off (OO) feature set bit is set to zero, this is still true"). All Shelly lights with LevelControl use `OO` + `LT` (dimmableLight conformance), and `onOffLight` children have no LevelControl at all.

6. **Agree, reproduced.** With `CurrentLevel = null`, `moveToLevelWithOnOff(100, transitionTime 10)` throws `Failure` ("The currentLevel value is null, so we cannot operate on it."). Nothing is emitted, and level and OnOff are unchanged. With `transitionTime 0` the same command succeeds (level 100, OnOff true). The failure comes from the `effectiveRate` closure, which `transition()` evaluates with the numeric getter even though `managedTransitionTimeHandling = false` will apply the target at once.
   - **Plugin:** this corrects one of my earlier statements, that "an absolute move from null always sets a number": that only holds for a zero effective transition time. `getFinalOnOff()` is unaffected, because a failed command is never emitted. Its null branch returns the unchanged OnOff state anyway.

**Summary for this plugin.** `getFinalOnOff()` matches the committed matter.js state for every executed command, and the Shelly receives the matching `Level()` + `On()`/`Off()`. Findings 1 and 4 are cases where matter.js itself diverges from the spec, and the plugin follows matter.js. Finding 1 is worth fixing in Matterbridge now, because its own JSDoc already promises the check.
