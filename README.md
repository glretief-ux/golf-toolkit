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
| Swing and shot analysis | Shot distance measured by GPS, dispersion, bag averages, club suggestion. **Driving range tab:** camera ball tracking (speed, launch, start line, curve, carry, apex) and camera swing analysis (tempo, turn, sway, posture, score, tips) |
| MCP server | `mcp/server.js`, 13 tools |
| Tee times, game data, 3D green scans | Not included. These need proprietary data. |


## Driving range tab

**Ball flight.** Put the iPhone on a tripod in landscape, about 4 to 6 m behind the ball, looking along the target line with the ball low in the picture. Open the camera, tap the ball, press Arm and hit. The app detects the ball leaving, follows it frame by frame and fits a physics model (drag, lift, spin) to the path. It reports ball speed, launch angle, start line, curve, carry, apex and a confidence rating, draws side and top views, and can save the shot to your Bag.

**Swing.** Record a swing in the app, or pick a video filmed with the Camera app. A pose model (MediaPipe, runs on the phone) finds your joints; the app finds address, top, impact and finish and reports tempo, shoulder and hip turn, sway, weight shift, head movement, lead arm, spine angle and knee flex, with a score, three tips and a skeleton replay. Face-on gives the most reliable turn numbers.

The pose model file (about 6 MB) downloads from Google the first time and is cached. To work offline from the start, put `pose_landmarker_lite.task` in `vendor/mediapipe/`.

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

- Driving range numbers come from one phone camera and a model fit. Expect rough speed within about 10 per cent and carry within 10 to 15 per cent when the setup is right, worse when it is not. A 30 fps camera sees few frames of a fast shot; 60 fps is much better. The ball is only trackable while it is large enough on screen, so the first second or two of flight carries the fit.
- Swing angles are estimates from a flat image, not a launch monitor or a coach.
