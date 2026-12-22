# STARWEFT engineering guide

STARWEFT is a zero-dependency browser game about trade, exploration and combat in
a procedural galaxy. It is plain HTML, CSS and classic JavaScript, drawn with
Canvas 2D, with no build step. It runs from `file://` by opening `index.html` and
is hosted as static assets.

Read this file completely before changing the repository. Read [SPEC.md](SPEC.md)
before making a product, mechanic, narrative or UX decision.

## Authority

There are exactly two living authorities:

- `SPEC.md` owns the product: what the game is, its rules, its world and voice, and
  the list of what is not done.
- `CLAUDE.md` owns engineering: architecture, file ownership, verification,
  workflow and deployment operations.

`README.md` is a public introduction. `AGENTS.md` is a pointer to this guide. Files
under `research/` are evidence, not product authority. Git history keeps retired
code, specs, contracts and devlogs. Do not start a third live contract.

If a document and the code disagree, find out which one is wrong and fix it in the
same change.

## Hard rules

1. **Zero dependencies and zero build.** Do not add npm, packages, frameworks,
   bundlers, transpilers, ES modules or generated bundles. Runtime files are classic
   scripts that share one global lexical scope.
2. **One file, one module.** Each `js/*.js` file declares exactly one top-level
   `const`, which holds that file's public functions. Everything else stays inside
   its closure.
3. **Shared types live in `js/types.d.ts`.** It holds declarations only. The game
   never loads it.
4. **The simulation is headless.** The sixteen simulation files must run without
   `window`, `document`, canvas, audio or browser storage.
5. **Presentation owns browser APIs.** `store.js`, `sound.js`, `art.js`, `chart.js`,
   `dom.js`, `panels.js`, `scenes.js` and `main.js` sit outside the simulation. Do
   not move game rules into them.
6. **Player mutations go through `Game.act.*` only.** Interface code may read state
   freely but may not change it.
7. **State is JSON-serialisable.** Store ids, not object references. No DOM nodes,
   functions, canvas objects, audio handles or formatted HTML in state.
8. **The simulation is deterministic.** All gameplay randomness uses the seeded
   helpers in `util.js`, such as `U.rnd(s)`, `U.pick(s, ...)`, `U.weighted(s, ...)`
   and `U.stream(seed)`. Never use `Math.random()`. Wall-clock time may drive
   presentation only.
9. **Preserve load order.** Classic scripts have implicit dependencies.
   `index.html` is the one manifest.
10. **Keep source text healthy.** Use ASCII. The exception is the `icon:` strings in
    `atlas.js`, `battle.js`, `data.js`, `jobs.js` and `paths.js`, which hold real
    glyphs. Elsewhere use an HTML entity or a `\u` escape. Never paste mojibake.

## Verification

Run both suites before claiming work complete:

```sh
node test/smoke.js
node test/browser_boot.js
```

- `test/smoke.js` runs the headless simulation, with no browser.
- `test/browser_boot.js` runs the whole game in a real Chrome or Edge, driven by
  `test/chrome.js`. When no such browser is installed it says SKIPPED. A skip is not
  a pass.

If `node` is not on PATH on Windows, use the full path:
`& 'C:\Program Files\nodejs\node.exe' 'test\smoke.js'`.

Helpers in `test/`:

- `test/load.js` loads the simulation in a bare context with only `console`. Its
  `load` uses the fixed list `SIM`. Its `manifest` reads the full script order from
  `index.html`.
- `test/content.js` holds the smoke checks that read the game instead of playing it:
  source rules, the script manifest, and every table and template.
- `test/chrome.js` finds an installed Chromium-family browser and drives it over the
  DevTools protocol. It needs Node 22 or later. `CHROME_PATH` chooses the browser.
- `test/bot.js` is a rule-based player that uses only `Game.act.*`. Run it with
  `node test/bot.js [seeds] [strand|all] [pressure]`.

There is an optional type check:

```sh
npx -y -p typescript@5 tsc -p jsconfig.json
```

It is for development only. It installs nothing in the repository, emits nothing,
and the game never needs it.

Changes to layout, canvas, input, timing or accessibility also need a person, or an
interactive browser session, to look at them. Add tests with new behaviour.

## Runtime manifest

`index.html` loads the scripts in this order:

```text
 1 util.js       9 fleet.js     17 store.js
 2 data.js      10 npc.js       18 sound.js
 3 atlas.js     11 battle.js    19 art.js
 4 stories.js   12 jobs.js      20 chart.js
 5 gen.js       13 world.js     21 dom.js
 6 news.js      14 fray.js      22 panels.js
 7 paths.js     15 story.js     23 scenes.js
 8 eco.js       16 game.js      24 main.js
```

Scripts 1 to 16 are the headless simulation. Functions may call modules that load
later, but top-level code may only use modules that are already loaded.

When adding a script:

- add it to `index.html` at the right place;
- if it is headless, load it before `game.js` and add it to `SIM` and `NAMES` in
  `test/load.js`;
- put its shared types in `js/types.d.ts`;
- update the manifest and the table below.

## File ownership

### Rules and words

| File | Module | Owns |
|---|---|---|
| `js/util.js` | `U` | seeded randomness, maths, formatting, path search |
| `js/data.js` | `D` | every rule table and tuning number, `D.TUNE`, the save version `D.VERSION` |
| `js/atlas.js` | `Atlas` | history, story fragments, cast, real stars, traits, sites, names, creature parts |
| `js/stories.js` | `Stories` | world events, vignettes, letters, spoken lines, endings, news, tutorial voice |
| `js/types.d.ts` | none | shared type declarations |

### Headless simulation

| File | Module | Owns |
|---|---|---|
| `js/gen.js` | `Gen` | builds the galaxy from a seed: shape, lanes, sectors, worlds, ports, owners |
| `js/news.js` | `News` | the news feed that the interface calls the Relay |
| `js/paths.js` | `Paths` | the modifier pipeline, strand ranks, Astrolabe, charters, tapestry |
| `js/eco.js` | `Eco` | markets, prices, survey data sales, port mood, Works |
| `js/fleet.js` | `Fleet` | ships, travel, interception, surveying, landing, standing orders, weaving, loss |
| `js/npc.js` | `Npc` | traffic, pirates, patrols, whales, people, bonds, talk |
| `js/battle.js` | `Battle` | fights: intents, orders, forecast, results |
| `js/jobs.js` | `Jobs` | contracts: offers, pledges, delivery, breaking |
| `js/world.js` | `World` | world events, vignettes, and `World.apply`, which turns an effect into changes |
| `js/fray.js` | `Fray` | the adversary: waking, growth, spread, nests |
| `js/story.js` | `Story` | the Wake, acts, knots, Lattice, storm, endings, score |
| `js/game.js` | `Game` | new runs, the tick, the action doorway, recording, replay, validation |

### Browser presentation

| File | Module | Owns |
|---|---|---|
| `js/store.js` | `Store` | the saved run, run files, the Chronicle, settings, share codes |
| `js/sound.js` | `Sound` | all music and effects, synthesised, and their captions; no audio files |
| `js/art.js` | `Art` | all pictures, drawn in Canvas 2D; no image files |
| `js/chart.js` | `Chart` | the map at three depths: drawing, camera, hit testing |
| `js/dom.js` | `Dom` | escaping, `Dom.morph`, canvas painters, toasts, captions |
| `js/panels.js` | `Panels` | HUD, inspector, contracts, Astrolabe, codex, fleet, as HTML strings |
| `js/scenes.js` | `Scenes` | title, setup, encounters, fights, charters, endings, menus, as HTML strings |
| `js/main.js` | `Main` | the only listener: clock, view, interface state, verbs, keys, saving |

### Shell and verification

| File | Owns |
|---|---|
| `index.html` | the page shell and the script order |
| `style.css` | all layout and styles |
| `jsconfig.json` | options for the type check |
| `test/` | the two suites and their helpers |
| `wrangler.jsonc` | Cloudflare Worker static-asset configuration |

## Tick pipeline

`Game.tick(s)` returns false, and nothing moves, if the run is over or anything is
in `s.pending`. Otherwise it runs in this order:

```text
increment s.t
Eco.tick
Fleet.tick
Npc.tick
stop if the run is over
Fray.tick
stop if the run is over
World.tick
Jobs.tick
Story.tick
```

`Game.tick` has no catch. The frame loop in `main.js` catches a failure, stops the
clock, shows a message, and refuses every save until another run starts, so a broken
state never replaces a good one. Tests should see the raw error.

Keep the order unless you mean to change it. A different order changes every seeded
run.

One tick is `D.TICK_MS` milliseconds at speed 1. `D.SPEEDS` holds the multipliers
and `D.TICKS_PER_DAY` turns ticks into days.

## State, actions and signals

- `Game.newGame(launch)` builds a `State`. Its shape is in `js/types.d.ts`.
- `s.pending` is a queue of things that need an answer: `vignette`, `battle`,
  `charter`, `act`, `ending` and `over`. The clock never runs while one waits.
- `Game.act.<name>(s, ...args)` is the only way the player changes a run. It returns
  `{ok: true, msg?, say?}` or `{ok: false, msg}`. `msg` is a sentence for the player.
  `say` is something a person said, with their id.
- While something is pending, only the names in `ANSWERS` in `game.js` are accepted.
  After the run ends, only `carryOn` is.
- `Game.record(true)` keeps a tape of actions and `Game.replay` plays one back.
  `Game.hash(s)` is a fingerprint of the whole state.
- `Game.signal({cue, toast, tone, at})` is how the simulation speaks to the
  interface. `main.js` listens with `Game.on`. Under Node nobody listens.
- `Game.validate(s)` lists broken invariants. It never repairs anything and never
  runs inside a tick. `Store.loadRun` refuses a save that fails it and
  puts it aside under its own key, so the next save cannot write over it.
- Run files come from strangers. `Store.unpack` trusts one only if `Game.validate`
  passes, and that includes `markup` (no `<`, and no quote mark followed by an equals
  sign, in any string) and `strangers` (every id is in its table). A new kind of id in
  `State` needs a line in `strangers`.
- One tab owns the saved run: the last to open it (`Store.claim`, `Store.mine`). Any
  other tab stops its clock and refuses to save. Read the run from storage at the
  moment of use, never from a copy made earlier.
- Every modifier goes through `Paths.mod(s, key)`. Archetype, pressure, conditions,
  Astrolabe nodes and charters are all sources of the same keys. Code that changes
  one of those sources calls `Paths.touch`.
- A body id is its system id times 16 plus its index, so `id >> 4` is the system.
- New tuning values belong in `D.TUNE` unless they are local to one function.
- Changing the shape of `State` so that old saves cannot load means raising
  `D.VERSION`. There is no migration code: `Store.loadRun` ignores other versions.

## Interface architecture

- `Panels` and `Scenes` are pure functions. They take state and interface state and
  return an HTML string. They change nothing and attach no listeners.
- Escape every value that did not come from source with `Dom.esc`.
- `Dom.morph(el, html)` turns the page into that string while keeping focus, scroll
  and typed text. Give repeated items a `data-key`.
- `Scenes` frames carry `data-label`. `render` puts it on the dialog element, which is
  what a screen reader announces.
- A control carries `data-do="verb:arg:arg"`. `main.js` is the only file that
  listens, and its `verbs` table is the full list. `act:<name>:...` calls
  `Game.act.<name>`.
- `data-pref` binds a setting, `data-set` a field of the new run, `data-loop` a field
  of the trade-loop editor, and `data-edit` a field of the ship's name and paint.
- A disabled control uses `aria-disabled="true"` and `data-why`, so that pressing it
  explains itself. `data-tip` adds a tooltip on hover and on keyboard focus.
- Small pictures are `<canvas data-art="kind:args">`, with `data-live` if they move.
  The kinds are registered on `Dom.painters` in `main.js`.
- `Chart` reads state and never changes it. `Chart.pick` answers from the last frame
  it drew.
- Breakpoints are `@container` rules in `em`, so they follow the text size. `ui.narrow`
  in `main.js` draws the same line. Do not add pixel media queries.
- Every cue that carries news has a caption in `HEARD` in `sound.js`.
- Toasts wait while a scene is open, unless they are refusals or direct answers.
- Interface state (`ui`) and the view (`v`) belong to `main.js` and are never saved
  with a run.
- Every new control needs a keyboard path and a text label or `aria-label`.

## Feature workflow

1. Read the matching part of `SPEC.md`. Settle unclear product behaviour there first.
2. Read the owning data, simulation, interface and test files.
3. Add data and tuning first.
4. Write the behaviour headlessly, with seeded decisions.
5. Expose it through `Game.act.*` if the player triggers it.
6. Add words to `stories.js` or `atlas.js`. Effects go through `World.apply`. The
   header of `stories.js` holds the house rules for events and vignettes.
7. Add the smallest interface that explains it.
8. Add tests, and look at the result in a browser when the interface changed.
9. Run both suites.
10. Update `SPEC.md` in the same change if a number or a rule moved.

Prefer small explicit functions in the existing modules over classes or new layers.

## Worktree and Git safety

- Inspect `git status --short` before and after work.
- Existing changes belong to the user unless this task created them. Do not discard,
  rewrite, stage, or commit unrelated work.
- Stage explicit paths; do not use `git add -A` in a mixed worktree.
- Do not use destructive reset/checkout commands.
- Do not commit, push, merge, deploy, or open a PR unless the user authorizes that
  operation. Authorization to edit does not imply authorization to publish.
- Keep commits scoped and explain migrations or intentional retirements in the body.
- Preserve research and retired design through Git history before deleting the live
  copies.

## Deployment operations

Recorded production is [star.subsurfaces.net](https://star.subsurfaces.net), hosted
on Cloudflare as a Worker with static assets. The service name is `starweft`; it is
not a classic Pages project. The Git remote is `sub-surface/starweft`, and `main` is
configured as the production auto-deploy branch.

The `digital-garden-v2` Worker serving the broader `subsurfaces.net` garden is a
separate service. Never change, deploy, or reconfigure it while working on
STARWEFT.

`wrangler.jsonc` sets the asset directory to the repository root and there is no
`.assetsignore`. Assume every committed file is public on the live site.

Before an authorized production push:

1. run both mandatory suites;
2. inspect and stage only intended paths;
3. commit on the intended branch and review the diff;
4. use a Cloudflare branch preview when the change benefits from visual review;
5. push `main` only with explicit publishing authority;
6. wait for the Git-connected deployment and verify the changed asset plus the live
   page rather than assuming the push shipped.

Wrangler is recorded at
`C:\Users\Leon\AppData\Roaming\npm\wrangler.cmd`. Authentication uses a scoped
Cloudflare token. Confirm account and service before any mutation. Read-only
diagnostics include `wrangler whoami`, `wrangler deployments list`, and
`wrangler tail starweft`; exact CLI syntax may change, so consult current official
Cloudflare documentation before operational use.

Rollback is either promoting a known-good `starweft` deployment in Cloudflare or an
authorized `git revert` followed by the normal production push. Never "fix" a
STARWEFT rollback by touching `digital-garden-v2`.

## Current work

What is missing or unfinished is listed at the end of `SPEC.md`, under "Known gaps
and not done". Do not keep a second list here.
