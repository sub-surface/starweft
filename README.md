# STARWEFT

*The worlds drifted apart. You are the thread.*

[Play in your browser](https://star.subsurfaces.net)

The lanes between the stars came apart four centuries ago. People are still at both
ends. You have one small ship, an unfinished delivery round, and a galaxy that is
different every time.

There are three ways to play, and you can lean on any of them:

- **Trade.** Buy where the shelf is full and sell where it is bare. Keep contracts.
  Set loops that fly themselves, and pay for buildings that stay.
- **Explore.** Fly past the edge of the chart, survey worlds, land where there is
  something to find, and sell what you learned.
- **Combat.** Every foe shows what it will do next. Answer it. Clear the lanes.

Something called the Fray spreads along the same lanes, and each way of playing can
push it back. A campaign has a tutorial, four acts and three endings. There is also
free play in a galaxy you set up yourself, and a daily galaxy that is the same for
everyone.

## Play

Open the link above, or clone this repository and open `index.html`. There is
nothing to install and no account. The run saves itself in your browser, and the menu
can save a copy to a file.

| Control | What it does |
|---|---|
| Click, double-click | look at something, open it |
| Right-click | send the chosen ship there |
| Wheel, drag | zoom from galaxy to world, move the map |
| `Space` | pause or play |
| `1` `2` `3` | speed |
| `Enter`, `Esc` | main button, step back |
| Arrows, `+` `-` | move and zoom the map |
| `M` `J` `K` `C` | map, contracts, Astrolabe, Codex |
| `N`, `F` | next idle ship, find the chosen ship |
| `/`, `L` | find a place, map layers |
| `H`, `P` | honk, pet the creature |

On a touch screen, tap, drag and pinch.

Settings has text size, stronger contrast, captions for sounds, moving scenery on or
off, separate music and sound volume, and a pause when a ship arrives.

## Develop

Plain HTML, CSS and JavaScript, with no packages and no build step. The simulation
runs without a browser and is seeded, so a run can be replayed.

```sh
node test/smoke.js
node test/browser_boot.js
```

The second one drives an installed Chrome or Edge, and says SKIPPED if there is none.

- [CLAUDE.md](CLAUDE.md): architecture, tests, workflow and deployment
- [SPEC.md](SPEC.md): what the game is, its rules and world, and what is not done
