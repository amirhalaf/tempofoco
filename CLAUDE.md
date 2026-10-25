# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

A single-page Portuguese study schedule generator. Pure HTML + CSS + JavaScript ES modules — no build step, no frameworks, no dependencies. Uses hexagonal (Ports & Adapters) architecture.

## Running the app

ES modules require a real HTTP server (CORS blocks `file://`). Run:
```
npm run serve   # npx serve .
```
Then open `http://localhost:3000`.

## Tests

```
npm test            # unit tests (tests/domain.test.js), pure Node
npm run test:e2e    # browser regressions (tests/e2e/*.e2e.mjs), Playwright + Chromium
npm run test:e2e -- aud01   # only suites whose file name contains "aud01"
```

E2E needs the Chromium build once: `npx playwright install chromium`. `tests/e2e/harness.mjs` serves the repo with Node's native `http` on a free port and opens each test in a fresh, isolated browser context (own localStorage, fixed `timezoneId` and clock when given) — never a real user profile. Tests must drive the real UI (clicks, typing), not call `window.*` handlers directly. The app boots asynchronously (it first acquires the tab lock, Rule #23): after `goto`/`reload` use `waitForApp(page, 'ready')` (it reads `<html data-app-state>`: `starting` → `ready` | `locked` | `paused` | `error`).

## File layout

```
index.html          — markup only; loads style.css + main.js
style.css           — all styles
main.js             — composition root (only file that knows all layers)
script.js           — original monolith (kept as reference; NOT loaded)
shared/             — pure utilities and constants (no local imports)
domain/             — business rules, zero DOM/localStorage
application/        — use cases + port interfaces
adapters/driven/    — localStorage, DOM toast, interval timer
adapters/driving/   — UI renderers and controllers
```

## Architecture — Hexagonal (Ports & Adapters)

```
domain/ ← application/ ← adapters/
                 ↑
            ports (interfaces)
                 ↓
         adapters/driven/  (infrastructure)
         adapters/driving/ (UI)
```

Each module has a `CLAUDE.md` with its own rules and responsibilities:
- [shared/CLAUDE.md](shared/CLAUDE.md) — constants and pure utils, zero imports
- [domain/CLAUDE.md](domain/CLAUDE.md) — entities, services, 11 business rules
- [application/CLAUDE.md](application/CLAUDE.md) — use cases, port typedefs
- [adapters/CLAUDE.md](adapters/CLAUDE.md) — driven (infra) and driving (UI) adapters
- [adapters/driving/ui/CLAUDE.md](adapters/driving/ui/CLAUDE.md) — renderer factory pattern

## Views (three mutually exclusive)

- `#wizard` — 4-step setup (tasks → routine → energy → config)
- `#sched-view` — generated schedule with Pomodoro timers
- `#grades-view` — grade management panel

## State container (main.js only)

```js
let _state = { tasks, routine, energy, cfg, schedule, completions, grades, schedGenerated, currentStep, player, xpAwarded };
const getState = () => _state;
const setState = (next) => { _state = next; };
```

State shape extends the original `S` object in `script.js` with `player` (gamification) and `xpAwarded` (`{ [xpKey]: { base, pomo } }`, Rule #21). Sessions carry `xpKey`.

## Global onclick= handlers

All `onclick="..."` attributes in `index.html` call `window.*` functions. **All** `window.*` assignments live exclusively in `main.js`. Never define a global handler outside `main.js`.

## Key conventions

- Always use `esc()` when inserting user strings into `innerHTML` (prevent XSS).
- Keyboard access (AUD-09): never put `onclick` on a plain `div`/`span`. Simple controls are `<button type="button">` (reset by the `:where(button.…)` rule at the end of `style.css`); composite blocks that can't be a `<button>` (block content inside) get `role="button" tabindex="0"` — `installKeyboardActivation` (`adapters/driving/ui/keyboardActivation.js`) makes Enter/Space click them. Keep ARIA state in sync with the UI (`aria-expanded`, `aria-pressed`, `aria-current`); focus ring via `:focus-visible`. The closed mobile sidebar is `visibility:hidden` so its buttons stay out of the Tab order.
- Calendar layout (AUD-10): `#calendar-view` is a size container; below 620px of available width (`@container`) the 280px side panel stacks under the grid at full width (phones, and 769–840px when the sidebar is back). Browsers without container queries get the same stacking via `@media (max-width:640px)`.
- Time values are `"HH:MM"` strings; convert with `t2m()` / `m2t()` for arithmetic.
- Grade thresholds: ≥70% green (`gd-good`), 50–69% yellow (`gd-avg`), <50% red (`gd-low`).
- CSS variables in `style.css`: `:root` holds theme-independent tokens (`--success`, `--warn`, `--yellow`, `--r`, `--r-sm`); `[data-theme="dark"]` / `[data-theme="light"]` hold the palette (`--primary`, `--primary-rgb`, `--primary-dark`, `--accent`, `--accent-rgb`, `--on-primary`, `--bg`, `--bg-2`, `--card`, `--border`, `--text`, `--muted`…).
- Palette is medieval amber/parchment site-wide (dark = tavern, light = parchment) — no decorative blue. Text on a `--primary` background uses `--on-primary`, never `#fff`. Tints use `rgba(var(--primary-rgb),α)` / `rgba(var(--accent-rgb),α)`, never hardcoded RGB. Class colors (`domain/entities/player.js`) and task colors (`shared/constants.js`) are identity colors and stay as they are.
- Theme: `_initTheme()` in `main.js` reads `localStorage.theme`, falling back to `prefers-color-scheme`. The user picks the theme in Configurações (radio buttons `name="cfg-theme"` → `window.setTheme`); `_applyTheme` keeps those radios in sync. The sidebar has no toggle; `window.toggleTheme` still exists.
- Sidebar active item: `sidebarController.js` `NAV_PARENT` maps views without their own menu entry to the entry that opens them (`cronograma → config`).
- There is no "Cronograma" sidebar entry: Configurações shows `#wiz-existing-sched` ("Ver cronograma" → `window.openSchedule` → `navTo('cronograma')`) only when `schedGenerated && schedule.length > 0` (toggled in `wizardController.showWizard`). It only displays the saved schedule — never regenerates or mutates sessions/completions/XP.- localStorage key: `sched_v2`; `setUidFloor(state)` must be called on load to prevent ID collisions.

## Business rules (summary — full detail in domain/CLAUDE.md)

| # | Rule | Location |
|---|------|----------|
| 1 | Urgency = (prioW×3) + (diffW×2) + (30/daysLeft) | `urgencyCalculator.js` |
| 2 | Expand tasks into weighted stage sessions | `taskExpander.js` |
| 3 | Free slots = gaps between routine blocks (06:00–23:00) | `slotCalculator.js` |
| 4 | targetPerDay = ceil(total / daysWithTime) | `scheduleGenerator.js` |
| 5 | Energy mapping: alta→pesquisa/escrita, media→leitura, baixa→revisão | `unitPicker.js` |
| 6 | Don't schedule before task.taskStart date | `unitPicker.js` |
| 7 | Session state cycle: pending→done→missed→pending | `sessionStateMachine.js` |
| 8 | Reschedule: find free slot avoiding routine + existing sessions | `rescheduler.js` |
| 9 | Grade: ≥70% green, 50–69% yellow, <50% red | `gradeAnalyzer.js` |
| 10 | Single Pomodoro timer, auto-done on zero, no re-render on tick | `intervalTimerDriver.js` + `timerUseCases.js` |
| 11 | localStorage key `sched_v2`, anti-collision ID floor on load | `localStorageRepository.js` |
| 12 | Book progress/completion is the single source of truth for the one-time +100 XP completion bonus (idempotent via `xpBonusClaimed`); daily reading XP stays owned by the "Leitura" habit | `bookProgressCalculator.js` |
| 13 | Reviews: required text, optional page (positive integer ≤ book.totalPages); editing preserves `createdAt`; deleting a book cascades to its reviews; reviews never grant XP or touch reading progress/habits/goals | `reviewValidator.js` / `reviewUseCases.js` |
| 14 | Annual Goal Shelf: curated book selection per calendar year (`goalBooksByYear`), independent of the automatic `getAnnualStats()` count; never reads/writes `annualGoal`; orphan IDs (deleted books) never break stats; removing from the shelf never deletes the book | `annualGoalShelf.js` |
| 15 | Reader's Diary: derives 100% from existing "Leitura" habit logs (daily/monthly page totals, active-day average, recent entries) and delegates year-completed-books to `getAnnualStats()`; optional `HabitLog.sourceBookId` is purely informational and never read by XP/streak/checkpoint calculations | `readingHistoryAnalyzer.js` |
| 16 | Exercise catalog: `DEFAULT_EXERCISE_CATALOG` (seed) is a constant, never persisted — `getCatalog()` merges it with customized exercises read from `musculacao_exercicios_v1`; archiving is the safe default over deletion, which is refused while the exercise is referenced by any workout plan | `exerciseCatalogFilter.js` / `exerciseUseCases.js` |
| 17 | Workout plans: `targetSets`/`targetReps` are strictly validated and refused (never silently normalized) before a plan is saved; exercise order is preserved exactly as given; domain-level normalization only protects against corrupted/legacy storage data, never user input | `workoutPlanValidator.js` / `workoutPlanUseCases.js` |
| 18 | Workout diary (sessions): snapshot of plan/exercise frozen at session start, never re-read live; only one `em_andamento` session at a time; autosave on every mutation (no batching); `academiaHabitClaimed` is permanent and only set after a habit-sync attempt returns normally (success or `success:false`), never after an unexpected exception — idempotent across reopen/refinish | `workoutSessionStateMachine.js` / `workoutSessionUseCases.js` / `main.js` (`mscFinishSession`) |
| 19 | Evolution stats: read-only, derived from `finalizado` sessions only, grouped strictly by `exerciseId` (never by name — same-named exercises with different IDs are never combined); series marked `completed:false` are excluded everywhere; load/volume never mixed across units, computed separately per unit and flagged explicitly non-comparable with a reason when units are incompatible or data is missing | `workoutProgressAnalyzer.js` / `workoutProgressUseCases.js` |
| 20 | Dates are local: `fmtD()` never uses `toISOString()`; old UTC-shifted habit dates are repaired only with per-log `createdAt` evidence, a whole future day at a time, idempotently — never a mass conversion | `shared/utils.js` / `habitDateRepair.js` |
| 21 | Session XP is paid once per work unit: `xpKey = taskId#unitIndex` (stable across regeneration, reorder, priority/stage/date edits; inherited by the reposição); ledger `xpAwarded[key] = { base, pomo }` pays stage XP and Pomodoro bonus at most once each, in any order; completion + ledger + XP in one save, memory only updated if it succeeded; at most one reposição per session; legacy states migrated once (exact keys when the task definition is unchanged) | `sessionXpLedger.js` / `sessionUseCases.js` |
| 22 | Writes are explicit: every repository `save()` returns boolean and reports `onSaveError` → one central alert per operation; XP flows (habit add/claim, book bonus, name/class) apply and announce only after persistence, with cross-key compensation (`compensateFailedXp`) and an explicit inconsistency error if the compensation also fails | `storageFailureAlert.js` / `xpCompensation.js` |
| 23 | One tab writes at a time: Web Locks (`tempofoco-app`) + synchronous owner fence (`localStorage.tf_owner`) checked by `canWrite()` on every write (repositories, diary, theme); `init()` (migration, Academia recovery, defaults) runs only after acquiring control; takeover reloads to read fresh state; losing control stops timers and pauses the tab. Not an atomic transaction (see domain/CLAUDE.md #23) | `tabOwnership.js` / `main.js` (`start`) |
