# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

TempoFoco: a single-page, gamified productivity app in Portuguese. Habits, reading and workouts earn XP, levels and streaks for an RPG-style character. Pure HTML + CSS + JavaScript ES modules — no build step, no frameworks, no runtime dependencies. Uses hexagonal (Ports & Adapters) architecture. All data lives in the browser's `localStorage`.

## Legacy academic system (removed)

The app started as a study schedule generator. That whole system — schedule, generator, setup wizard, routine, energy, grades per subject, Pomodoro, the side tools panel — has been removed, along with `script.js`. Don't reintroduce it, and don't document it as a feature.

Old user data was **deliberately kept**: `sched_v2` may still hold `tasks`, `routine`, `energy`, `cfg`, `schedule`, `completions`, `grades`, `schedGenerated`, `currentStep` and `xpAwarded`. Nothing reads them, but `init()` spreads them into `_state`, so every save keeps them. `setUidFloor()` still reads the old lists so new IDs never collide with them (Rule #11). Never clean, migrate or delete these fields, and never delete `sched_v2`: it also holds the player. `tests/e2e/preservation.e2e.mjs` and `tests/e2e/academic-removal.e2e.mjs` guard this.

## Running the app

ES modules require a real HTTP server (CORS blocks `file://`). Node 20+ (full suite validated on 20 and 24). Run:
```
npm ci          # installs Playwright only (tests)
npm run serve   # npx serve .
```
Then open `http://localhost:3000`.

## Tests

```
npm test            # unit tests (tests/domain.test.js), pure Node
npm run test:e2e    # browser regressions (tests/e2e/*.e2e.mjs), Playwright + Chromium
npm run test:e2e -- aud01   # only suites whose file name contains "aud01"
# real Supabase (TEST project only, never the main one; see the header of the file):
SUPABASE_TEST_URL=… SUPABASE_TEST_KEY=sb_publishable_… node tests/supabase/real.mjs
```

E2E needs the Chromium build once: `npx playwright install chromium`. `tests/e2e/harness.mjs` serves the repo with Node's native `http` on a free port and opens each test in a fresh, isolated browser context (own localStorage, fixed `timezoneId` and clock when given) — never a real user profile. Tests must drive the real UI (clicks, typing), not call `window.*` handlers directly. The app boots asynchronously (it first acquires the tab lock, Rule #23): after `goto`/`reload` use `waitForApp(page, 'ready')` (it reads `<html data-app-state>`: `starting` → `ready` | `locked` | `paused` | `error`). `<html data-storage-scope>` says `local`, `account` or `blocked` (Rule #26); `open({ initScript, initArg })` injects a fake session provider for account-mode tests (`tests/e2e/namespaces.e2e.mjs`).

## File layout

```
index.html          — markup only; loads style.css + main.js
style.css           — all styles
main.js             — composition root (only file that knows all layers)
shared/             — pure utilities and constants (no local imports)
domain/             — business rules, zero DOM/localStorage
application/        — use cases + port interfaces
adapters/driven/    — repositories, DOM toast, tab ownership, storage failure alert
adapters/driving/ui/ — UI renderers and controllers
tests/              — domain.test.js (unit), sync/ (sync engine, run by npm test), fakes/ (fake server and in-memory device), e2e/ (browser)
assets/             — dashboard-village.jpg (Início hero)
```

`audit_screenshots/` and the root `ss_*.png` files are old captures, not used by the app; many show removed screens.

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
- [domain/CLAUDE.md](domain/CLAUDE.md) — entities, services, business rules
- [application/CLAUDE.md](application/CLAUDE.md) — use cases, port typedefs
- [adapters/CLAUDE.md](adapters/CLAUDE.md) — driven (infra) and driving (UI) adapters
- [adapters/driving/ui/CLAUDE.md](adapters/driving/ui/CLAUDE.md) — renderer factory pattern

## Views (mutually exclusive)

`window.navTo(view)` in `main.js` hides every view and shows one. Each has a sidebar entry:

| Route | Element | Content |
|-------|---------|---------|
| `dashboard` | `#inicio-view` | Início hub (landing screen); path badge or old-player invite, order by path (Rule #28) |
| `calendario` | `#calendar-view` | Visual calendar |
| `missoes` | `#missions-view` | Daily habit missions (ordered by path, Rule #28) + annual reading goal |
| `saude` | `#saude-view` | Water, Creatina |
| `treino` | `#treino-view` | Cardio + the Academia habit card |
| `biblioteca` | `#biblioteca-view` | Books, reviews, annual shelf, reader's diary |
| `musculacao` | `#musculacao-view` | Workout plans, sessions, evolution — **no navigation entry** (replaced by Treino); code, data and sync are kept. E2E opens it with `openMusculacao(page)` from the harness |
| `perfil` | `#perfil-view` | Player summary, streaks |
| `anotacoes` | `#notes-view` | Free notes (`diaryRenderer`, `diary_v1`) |
| `config` | `#config-view` | Theme, development path (Rule #28), backup, XP ledger status, habit toggles |

The `.wrap > header` element only shows in Configurações (`_setHeaderVisible`).

## State container (main.js only)

```js
let _state = { player: createPlayer() };
const getState = () => _state;
const setState = (next) => { _state = next; };
```

`_state` is only what `sched_v2` holds: the player, plus untouched legacy fields (see above). Every other feature has its own repository and storage key.

## Storage keys

| Key | Content | Written by |
|-----|---------|------------|
| `sched_v2` | Player (incl. optional `focusPath`, Rule #28) + legacy academic fields | `localStorageRepository.js` |
| `habit_water_v1`, `habit_leitura_v1`, `habit_academia_v1`, `habit_creatina_v1` | Habit data | `habitRepository.js` (keys in `HABIT_CONFIGS`) |
| `biblioteca_v1` | Books, annual goal, annual shelf | `bookRepository.js` |
| `biblioteca_resenhas_v1` | Reviews | `reviewRepository.js` |
| `musculacao_exercicios_v1` | Custom exercises | `exerciseRepository.js` |
| `musculacao_fichas_v1` | Workout plans | `workoutPlanRepository.js` |
| `musculacao_sessoes_v1` | Workout sessions | `workoutSessionRepository.js` |
| `calendar_v1` | Calendar events | `calendarRepository.js` |
| `diary_v1` | Notes | `diaryRenderer.js` (direct) |
| `xp_ledger_v1` | XP ledger: keyed events, migration records with the original player (Rule #24) | `xpLedgerRepository.js` |
| `theme` | Theme choice | `main.js` (direct) |

**Local backup (Etapa 3):** Configurações → "Baixar backup" (`window.exportBackup`) downloads `tempofoco-backup-YYYY-MM-DD.json` through a local Blob — no network, no storage write, export only (no restore yet). It holds every key above except `tf_owner`, each as its exact raw text with a SHA-256; `sched_v2` is reduced to `{ player }`, so legacy academic fields never leave the device. The key list is closed (`BACKUP_KEYS` in `domain/services/backupBuilder.js`): a new storage key must be added there, and `tests/e2e/backup-export.e2e.mjs` fails if the app writes a key the backup misses.
| `tf_owner` | Tab ownership fence | `tabOwnership.js` |
| `tf_auth_v1` | Login session (Etapa 10, only with `?conta=1`): tokens + user id/email. Device key (never prefixed), never in the backup, not gated by `canWrite()` (read before the tab lock exists) | `supabaseAuth.js` |
| `tf_auth_pkce_v1` | PKCE secret of the last sign-up / password-reset request (Etapa 10): an e-mail link only works in the browser that asked for it. Device key, never in the backup | `supabaseAuth.js` |

**Namespaces (Etapa 7, Rule #26):** the table above is the **local** scope (no account) and stays exactly as it is. Data tied to an account lives under `acct:<accountId>:<key>` (`acct:<id>:biblioteca_v1`...), never in the local keys. `tf_owner`, `theme`, `tf_auth_v1` and `tf_auth_pkce_v1` are per device and never prefixed. Repositories, Anotações and the backup snapshot get `keyFor` from `main.js`; never call `localStorage` with a data key directly (a static test in `tests/domain.test.js` fails).

## Global onclick= handlers

All `onclick="..."` attributes in `index.html` call `window.*` functions. **All** `window.*` assignments live exclusively in `main.js`. Never define a global handler outside `main.js`.

## Key conventions

- XSS (AUD-18): every value that comes from data (user input or `localStorage`, numbers included — storage can be tampered with, and will later come from other devices) goes through `esc()` when inserted into `innerHTML` text or an attribute. Inside an inline handler, a value goes between single quotes through `jsArg()`, never `esc()`: `onclick="fn('${jsArg(id)}')"`. A static test in `tests/domain.test.js` fails if a handler interpolates a quoted value without `jsArg()`.
- Keyboard access (AUD-09): never put `onclick` on a plain `div`/`span`. Simple controls are `<button type="button">` (reset by the `:where(button.…)` rule at the end of `style.css`); composite blocks that can't be a `<button>` (block content inside) get `role="button" tabindex="0"` — `installKeyboardActivation` (`adapters/driving/ui/keyboardActivation.js`) makes Enter/Space click them. Keep ARIA state in sync with the UI (`aria-pressed`, `aria-current`); focus ring via `:focus-visible`. The closed mobile sidebar is `visibility:hidden` so its buttons stay out of the Tab order.
- Calendar layout (AUD-10): `#calendar-view` is a size container; below 620px of available width (`@container`) the 280px side panel stacks under the grid at full width (phones, and 769–840px when the sidebar is back). Browsers without container queries get the same stacking via `@media (max-width:640px)`.
- CSS variables in `style.css`: `:root` holds shared tokens (`--success`, `--warn`, `--yellow`, `--r`, `--r-sm`, `--ev-*`); `[data-theme="dark"]` / `[data-theme="light"]` hold the palette (`--primary`, `--primary-rgb`, `--primary-dark`, `--accent`, `--accent-rgb`, `--on-primary`, `--bg`, `--bg-2`, `--card`, `--border`, `--text`, `--muted`…). The light theme also darkens `--success`, `--warn` and `--yellow`.
- Palette is medieval amber/parchment site-wide (dark = tavern, light = parchment) — no decorative blue. Text on a `--primary` background uses `--on-primary`, never `#fff`. Tints use `rgba(var(--primary-rgb),α)` / `rgba(var(--accent-rgb),α)`, never hardcoded RGB. Class colors (`domain/entities/player.js`) are identity colors and stay as they are.
- Theme: `_initTheme()` in `main.js` reads `localStorage.theme`, falling back to `prefers-color-scheme`. The user picks the theme in Configurações (radio buttons `name="cfg-theme"` → `window.setTheme`); `_applyTheme` keeps those radios in sync. The sidebar has no toggle; `window.toggleTheme` still exists.
- A few class names outlived the removed system and are now shared, so keep them: `.sched-header` (screen titles), `.tool-card` (cards in Início, Saúde, Anotações), `.pomo-toggle-row` / `.pomo-toggle-label` (habit toggles in Configurações). The calendar event type `prova` is generic and stays.
- IDs (Etapa 4): new records get a UUID v4 from `newId()` (`shared/utils.js`), never from `uid()`. Existing ids keep their exact value (`"57"`, `"mh1a2b3"`, `seed-*`, `sem-id-*`) with no migration; ids are only ever compared as strings, so formats mix freely in one collection. The old counter stays for compatibility: `setUidFloor(state)` must be called on load (Rule #11); `main.js` also calls `raiseUidFloor` for every other storage source.
- Rule numbers are stable: never renumber or reuse them, because code comments cite them.

## Business rules (summary — full detail in domain/CLAUDE.md)

| # | Rule | Location |
|---|------|----------|
| 1 | **Removed** (task urgency) | — |
| 2 | **Removed** (task expansion into sessions) | — |
| 3 | **Removed** (free slots in the routine) | — |
| 4 | **Removed** (sessions per day) | — |
| 5 | **Removed** (energy mapping) | — |
| 6 | **Removed** (task start date) | — |
| 7 | **Removed** (session state cycle) | — |
| 8 | **Removed** (rescheduling) | — |
| 9 | **Removed** (grade classification) | — |
| 10 | **Removed** (Pomodoro timer) | — |
| 11 | localStorage key `sched_v2`, anti-collision ID floor on load | `localStorageRepository.js` / `shared/utils.js` |
| 12 | Book progress/completion is the single source of truth for the one-time +100 XP completion bonus (idempotent via `xpBonusClaimed`); daily reading XP stays owned by the "Leitura" habit | `bookProgressCalculator.js` |
| 13 | Reviews: required text, optional page (positive integer ≤ book.totalPages); editing preserves `createdAt`; deleting a book cascades to its reviews; reviews never grant XP or touch reading progress/habits/goals | `reviewValidator.js` / `reviewUseCases.js` |
| 14 | Annual Goal Shelf: curated book selection per calendar year (`goalBooksByYear`), independent of the automatic `getAnnualStats()` count; never reads/writes `annualGoal`; orphan IDs (deleted books) never break stats; removing from the shelf never deletes the book | `annualGoalShelf.js` |
| 15 | Reader's Diary: derives 100% from existing "Leitura" habit logs (daily/monthly page totals, active-day average, recent entries) and delegates year-completed-books to `getAnnualStats()`; optional `HabitLog.sourceBookId` is purely informational and never read by XP/streak/checkpoint calculations | `readingHistoryAnalyzer.js` |
| 16 | Exercise catalog: `DEFAULT_EXERCISE_CATALOG` (seed) is a constant, never persisted — `getCatalog()` merges it with customized exercises read from `musculacao_exercicios_v1`; archiving is the safe default over deletion, which is refused while the exercise is referenced by any workout plan | `exerciseCatalogFilter.js` / `exerciseUseCases.js` |
| 17 | Workout plans: `targetSets`/`targetReps` are strictly validated and refused (never silently normalized) before a plan is saved; exercise order is preserved exactly as given; domain-level normalization only protects against corrupted/legacy storage data, never user input | `workoutPlanValidator.js` / `workoutPlanUseCases.js` |
| 18 | Workout diary (sessions): snapshot of plan/exercise frozen at session start, never re-read live; only one `em_andamento` session at a time; autosave on every mutation (no batching); `academiaHabitClaimed` is permanent and only set after a habit-sync attempt returns normally (success or `success:false`), never after an unexpected exception — idempotent across reopen/refinish | `workoutSessionStateMachine.js` / `workoutSessionUseCases.js` / `main.js` (`mscFinishSession`) |
| 19 | Evolution stats: read-only, derived from `finalizado` sessions only, grouped strictly by `exerciseId` (never by name — same-named exercises with different IDs are never combined); series marked `completed:false` are excluded everywhere; load/volume never mixed across units, computed separately per unit and flagged explicitly non-comparable with a reason when units are incompatible or data is missing | `workoutProgressAnalyzer.js` / `workoutProgressUseCases.js` |
| 20 | Dates are local: `fmtD()` never uses `toISOString()`; old UTC-shifted habit dates are repaired only with per-log `createdAt` evidence, a whole future day at a time, idempotently — never a mass conversion | `shared/utils.js` / `habitDateRepair.js` |
| 21 | **Removed** (session XP ledger; `xpAwarded` stays in old `sched_v2` data) | — |
| 22 | Writes are explicit: every repository `save()` returns boolean and reports `onSaveError` → one central alert per operation; XP flows (habit add/claim, book bonus, name/class) apply and announce only after persistence, with cross-key compensation (`compensateFailedXp`) and an explicit inconsistency error if the compensation also fails | `storageFailureAlert.js` / `xpCompensation.js` |
| 24 | XP ledger (Etapa 5): once the user confirms the migration preview, XP is the sum of keyed events in `xp_ledger_v1`; the same key never pays twice; `sched_v2.player.level/xp` stays as a computed copy. Nothing with data migrates silently: until confirmation (or when the ledger/`sched_v2` is unreadable) XP works the old way. F5: with nothing to migrate (level 1, 0 XP, nothing to fix, no paid rewards — e.g. a new profile) the ledger is created at boot with a 0 `migration:initial` event (`auto:true`), no preview. D14: negative or non-integer XP becomes 0 keeping the level; positive XP above the level limit is converted through the total with no loss (level 3 + 450 XP → level 4 + 150 XP); invalid level becomes 1, all shown and acknowledged first; the original player is kept in the ledger. A copy changed outside the ledger (older app version) goes back to the preview, never overwritten | `xpLedger.js` / `xpLedgerUseCases.js` / `xpMigrationRenderer.js` |
| 25 | Streaks (Etapa 6, D4): computed from each habit's `completedDates` (real calendar dates up to today, duplicates once, future/invalid ignored) — current = consecutive days ending at the last completed day if it is today or yesterday; best = longest run. The stored `streak`/`bestStreak` are a historical floor (stored streak with the usual reset), so nothing ever shows less than before. Calendar arithmetic via `shiftDate` (no time zone/DST effects). Read-only on load; XP rules unchanged | `habitStreakCalculator.js` / `habitUseCases.js` |
| 26 | Storage namespaces (Etapa 7): each page has one scope, fixed until reload — `local` (today's keys, no auth, no network) or `account` (`acct:<id>:` + key, only when a session provider is present: in this stage only the test flag `globalThis.__TEMPOFOCO_TEST_AUTH__`). Account ids are `[A-Za-z0-9_-]{1,64}`. An account never reads or writes local keys or another account's keys; an unreadable session is `blocked` (app doesn't open, nothing read or written, never falls back to local). Signing in, out or switching reloads the page; signing out deletes nothing (D7 pending). No automatic migration between scopes | `storageScope.js` / `authSession.js` / `main.js` |
| 27 | Sync engine (Etapa 8; ports in Etapa 11b — `localSyncSource.js` local port, `supabaseSync.js` server port ; wired in Etapa 11c — `_bootAccount` in `main.js` + `adapters/driving/syncController.js`, only with `?conta=1`, a login and tab ownership): 3-way field-by-field merge against the last known server version (base); same field changed on both sides → the local pending edit wins and the other value goes to the conflict list (D20), free text keeps a full conflict copy (D15); delete beats edit but the content stays in the logical delete and the edit is recorded (D16); workout sets merge by id. Server `version` only, never clocks; stale versions ignored. Outbox = one op per row derived from `local ≠ base` (same content keeps the same `op_id`, so resends are idempotent); an op leaves only on server confirmation; received rows never re-enqueue. Write order: conflict → local row → base. Base/outbox in IndexedDB `tempofoco-sync:<accountId>` (D17), never opened in local mode. 11b: an applied op whose server row differs from what was sent (e.g. bestStreak never lowered) is adopted locally if the local row is still the one sent; profile only syncs after the class is chosen; a habit log deleted on one device is NOT removed from the server or other devices, and an edit that loses to a delete stays only in that device's conflicts (accepted, Etapa 13); XP changes from sync keep the level/XP copy coherent with an IndexedDB journal + `recoverXpCopy()`, which 11c must call at boot before the ledger check (and the first sync must run before onboarding); 11c must also give the three ports (`local`, `store`, `server`) the database and identity of the same open account — see adapters/CLAUDE.md | `syncMerge.js` / `syncSchema.js` / `syncUseCases.js` / `indexedDbSyncStore.js` |
| 23 | One tab writes at a time: Web Locks (`tempofoco-app`) + synchronous owner fence (`localStorage.tf_owner`) checked by `canWrite()` on every write (repositories, notes, theme); `init()` (load, Academia recovery) runs only after acquiring control; takeover reloads to read fresh state; losing control pauses the tab. Not an atomic transaction (see domain/CLAUDE.md #23) | `tabOwnership.js` / `main.js` (`start`) |
| 28 | Development path (Onboarding RPG, O1–O5): optional `sched_v2.player.focusPath` = `saude` / `inteligencia` / `equilibrio` (no new key; absent = not chosen; written only by a choice — `setPath` or `completeOnboarding`). Independent of the class: class = character identity, path = what shows first; the suggested class is only a suggestion, and changing one never changes the other. New player: mandatory onboarding (intro → path → class, saved together). Old player (class, no path): never forced, nothing written; discreet optional invite on Início → Configurações. Personalization is visual only: `orderByPath` (O1 `priorities`) reorders Início nav cards, Início habit cards and daily missions in the DOM (Tab order = screen order), plus a "🧭 Seu caminho" tag and the path badge; Equilíbrio/no path = current order. Never hides, blocks, toggles habits or touches XP, levels, rewards or the ledger | `focusPath.js` / `playerUseCases.js` / `onboardingRenderer.js` / `pathSettingsRenderer.js` / `pathPersonalizer.js` |
