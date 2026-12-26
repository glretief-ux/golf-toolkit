<div align="center">

# Golf Toolkit

**Golf GPS, scoring, handicap, putt reads, ball-flight tracking and swing analysis. Free, private, runs in your phone's browser.**

[![CI](https://github.com/glretief-ux/golf-toolkit/actions/workflows/ci.yml/badge.svg)](https://github.com/glretief-ux/golf-toolkit/actions/workflows/ci.yml)
![License](https://img.shields.io/badge/licence-MIT-1f8a4c)
![No tracking](https://img.shields.io/badge/data-stays%20on%20your%20phone-0e3b2a)

[**Open the app**](https://glretief-ux.github.io/golf-toolkit/) · [Install](#install-on-iphone) · [Features](#features) · [MCP server](#use-the-mcp-server) · [Limits](#honest-limits)

<img src="docs/overview.png" alt="Golf Toolkit on iPhone: Index with performance stats, Bag dispersion, Putt read, Driving range shot result" width="860">

</div>

Paid golf apps and data services (Arccos, 18Birdies, Golfshot, GolfKit and others) charge a yearly subscription or bill per call. Golf Toolkit covers the parts that can be built honestly from free data and your phone's own sensors: no account, no key, no server.

- **A home-screen web app** for iPhone with seven tabs.
- **A dependency-free JavaScript library** (`src/core.js`, `src/flight.js`, `src/swing.js`) you can reuse.
- **An MCP server** (`mcp/server.js`) so Claude and other agents can call the same maths.

Course maps come from OpenStreetMap. Aerial photos (South Africa only) are loaded from aerial.openstreetmap.org.za while you look at a hole; choose Drawing to switch them off. Rounds and shots stay on the phone. The exceptions are optional: the device link sends shot numbers to your own second device, and the Apple Watch feature sends your position to your own server when you press.

## Install on iPhone

1. Open **https://glretief-ux.github.io/golf-toolkit/** in Safari.
2. Tap Share, then **Add to Home Screen**.
3. Open it from the home screen and allow location when asked.

It works offline after the first load. Course search and elevation need a connection. The app follows your phone's light or dark setting.

## Features

| Area | What you get |
|---|---|
| **Play** | All South African courses on OpenStreetMap built in (search, near me, by province), worldwide course search, a tap-a-dot map of South Africa, an aerial photo or drawing of every mapped hole with its greens and bunkers outlined (tap it to plan a shot), front, centre and back distances from the tee or live by GPS, hazard carries, auto hole switching, mark-a-pin for unmapped courses, plays-like distance (slope, temperature, wind, altitude), club suggestion, GPS shot measuring, 12-minute warm-up checklist |
| **Score** | 18-hole scorecard with strokes received, net score, Stableford, optional putts, fairways and greens per hole |
| **Index** | WHS-style handicap index, round history, performance card (scoring average, putts, fairways, greens, up and down), differential trend, plain-language focus areas taken from your own numbers |
| **Putt** | Simulated putt read from length, stimp and slope, with slope measured by the phone's motion sensors |
| **Bag** | Average and spread by club, shot dispersion chart, club for a distance |
| **Driving range** | Camera ball tracking with a physics fit (speed, launch, start line, curve, carry, apex), and camera swing analysis (tempo, turn, sway, posture, score, tips) |
| **Monitor** | Launch-monitor style readout: carry and total, launch direction, swing and ball speed, smash factor, launch angle, apex, spin. Fed by the Driving range camera or typed in from a radar unit, with a session list, averages and a dispersion plot. Unmeasured values are marked EST |
| **Backup** | Save all rounds and shots to a file and restore them on another device |
| **MCP** | 13 tools for agents |

### How it compares

| | Golf Toolkit | Typical paid app or API |
|---|---|---|
| Cost | Free, MIT licence | Yearly subscription (listed from about 30 to 200 USD a year) or per-call billing |
| Account and tracking | None, data stays on the device | Account required |
| Course maps | OpenStreetMap, community-mapped | Proprietary mapping of tens of thousands of courses |
| Automatic shot tracking | No (use Measure or the range camera) | Sensors or watch in some apps |
| Strokes gained vs tour benchmarks | No, you get your own trends | Yes in the premium tiers |
| Tee times, live leaderboards, 3D green scans | No | Yes in some |

### Driving range tab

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

Project layout: `app.js` and `index.html` are the UI, `src/` holds the pure logic (golf maths, ball flight, pose scoring, OpenStreetMap parsing, camera tracker), `vendor/mediapipe/` holds the pose runtime, `mcp/` the agent server, `test/` the tests. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Honest limits

- **Not an official handicap.** The index follows the WHS averaging table but ignores soft and hard cap, PCC and exceptional scoring. Only your club issues an official index.
- **Course data depends on volunteers.** If a course has no hole map on OpenStreetMap, use **Mark pin here**. You can improve the map at openstreetmap.org and it shows up here.
- **Plays-like is a rule of thumb**, not a ball-flight simulation. About 1 m extra per metre of climb, 0.12% longer per degree C below 20, 1% longer per mph of headwind, 0.5% shorter per mph of tailwind, 1.2% shorter per 300 m of altitude. Exact factors are in `playsLike` in `src/core.js`.
- **Phone GPS is about 3 to 5 m accurate** in open sky.
- **The putt read is a model.** It assumes the ball arrives at the hole slowly and treats the green as a flat slope. Use it to calibrate your eye.

- Driving range numbers come from one phone camera and a model fit. Expect rough speed within about 10 per cent and carry within 10 to 15 per cent when the setup is right, worse when it is not. A 30 fps camera sees few frames of a fast shot; 60 fps is much better. The ball is only trackable while it is large enough on screen, so the first second or two of flight carries the fit.
- Swing angles are estimates from a flat image, not a launch monitor or a coach.

Course data © OpenStreetMap contributors (ODbL). Elevation from Open-Meteo. Pose model and runtime from Google MediaPipe (Apache 2.0). Golf Toolkit is MIT licensed and not affiliated with any app named above.

### Linking two devices
In the Monitor tab, tap **Show a code** on one device and **Enter a code** on the other. Shots from either device appear on both. Use **Big screen** on the iPad to show the readout full screen. Pairing uses the free public PeerJS broker; after that the devices talk directly. Only shot numbers are sent, never video. If the connection drops, both sides reconnect and missed shots are sent. The first device to join owns the code; others are refused.

The Monitor readout uses the DSEG7 seven-segment font (SIL Open Font License, see `vendor/dseg/LICENSE.txt`). A "How to use" guide is built into the Monitor tab.

## South African courses

`data/za` holds every golf course in South Africa that is on OpenStreetMap, rebuilt on the 1st of each month by a GitHub job. Names are checked against the [list of affiliated clubs published by SA Top 100 Courses](https://satop100courses.com/?p=9178). Courses that are not drawn hole by hole still get 9 or 18 holes: stand in the middle of a green, tap **Mark pin here**, and it is remembered. Better still, draw the course on [openstreetmap.org](https://www.openstreetmap.org) and it appears here for everyone after the next rebuild. Data © OpenStreetMap contributors, ODbL.

## Apple Watch

`watch/` is a small server for a free Cloudflare account. Three shortcuts on the watch send your position and get a sentence back:

| Shortcut | Answer |
|---|---|
| **Golf** | "Hole 4, par 4. Front 132, centre 145, back 158. 7 iron." |
| **Golf Shot** | "195 metres with Driver. 125 to go. 7 iron." |
| **Golf Score** | "Hole 4: 5, bogey. Total 21, 3 over after 4." |

Set it up from **Play, Apple Watch** in the app. The server stores your scores, shot lengths, marked greens and the position of your last ball under a random private key; anyone with your link could read them, so do not share it. It accepts at most 8 players.

## Development

```
npm test           # unit tests
npm run smoke      # opens every tab in a real browser (needs playwright)
npm run build:fx && npm run build:link
npm run release    # raises the version everywhere, so phones never mix old and new files
```

Run `npm run release` before every push that changes the app. A test fails if the version numbers do not match.
