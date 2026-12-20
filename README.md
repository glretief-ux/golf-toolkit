# Golf Toolkit

A free, open-source take on [GolfKit](https://golfkit.dev) (a paid golf data API and MCP server), built for the iPhone.

GolfKit sells 71 golf tools behind an API key, billed per call. This repo gives you the same kind of toolbox with no key, no billing and no server:

- **A home-screen web app** for iPhone (Play, Score, Index, Putt, Bag) with colourful 3D buttons: three.js spinning golf icons on the tabs, confetti on tap, and press-down 3D buttons. The "3D" chip in the header turns the effects off.
- **A dependency-free JavaScript library** (`src/core.js`) with the maths.
- **An MCP server** (`mcp/server.js`) so Claude and other agents can call the same tools.

Course maps come free from OpenStreetMap. Nothing is uploaded; your rounds and shots stay on the phone.

## Install on iPhone

1. Open **https://glretief-ux.github.io/golf-toolkit/** in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Open it from the home screen. Allow location when asked.

It works offline after the first load (course search and elevation need a connection).

## What it does

| GolfKit category | Golf Toolkit |
|---|---|
| Course search and info | Search by name on OpenStreetMap, load holes, par and stroke index where mapped |
| Hole geometry (greens, bunkers, water) | Greens, bunkers and water from OpenStreetMap |
| Per-shot GPS | Live front, centre and back to the green, hazard carries, auto-switch hole, mark-a-pin when a course is unmapped |
| Elevation and plays-like | Auto elevation (Open-Meteo), plays-like with slope, temperature, wind and altitude |
| Handicap and scoring (WHS) | Course and playing handicap, strokes per hole, net, Stableford, score differential, handicap index |
| 3D greens and putt reads | Putt read from simulated roll, plus slope measured with the iPhone's motion sensors |
| Swing and shot analysis | Shot distance measured by GPS, dispersion, bag averages, club suggestion |
| MCP server | `mcp/server.js`, 13 tools |
| Tee times, game data, 3D green scans | Not included. These need proprietary data. |

## Use the MCP server

```bash
claude mcp add golf-toolkit -- node /path/to/golf-toolkit/mcp/server.js
```

Tools: `score_differential`, `handicap_index`, `course_handicap`, `strokes_per_hole`, `score_round`, `distance_between`, `green_distances`, `plays_like`, `putt_read`, `shot_dispersion`, `recommend_club`, `search_courses`, `course_holes`. Needs Node 20 or newer.

## Develop

```bash
npm test                  # unit tests, no install needed
python3 -m http.server    # then open http://localhost:8000
npm install && npm run build:fx   # only if you edit src/fx.js
```

## Honest limits

- **Not an official handicap.** The index follows the WHS averaging table but ignores soft and hard cap, PCC and exceptional scoring. Only your club issues an official index.
- **Course data depends on volunteers.** If a course has no hole map on OpenStreetMap, use **Mark pin here**. You can improve the map at openstreetmap.org and it shows up here.
- **Plays-like is a rule of thumb**, not a ball-flight simulation. About 1 m extra per metre of climb, 0.12% longer per degree C below 20, 1% longer per mph of headwind, 0.5% shorter per mph of tailwind, 1.2% shorter per 300 m of altitude. Exact factors are in `playsLike` in `src/core.js`.
- **Phone GPS is about 3 to 5 m accurate** in open sky.
- **The putt read is a model.** It assumes the ball arrives at the hole slowly and treats the green as a flat slope. Use it to calibrate your eye.

Course data © OpenStreetMap contributors (ODbL). Elevation from Open-Meteo. MIT licence.
