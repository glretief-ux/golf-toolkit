# Contributing

Thanks for helping. The project has no build step for the app itself, so changes are quick to try.

```bash
npm test                  # runs every test in test/
python3 -m http.server    # open http://localhost:8000 in a browser
```

## Ground rules

- **Pure logic goes in `src/`** with a test in `test/`. UI code only wires it to the page.
- **No new runtime dependencies** unless there is no sensible alternative. The app is static files.
- **Be honest in the UI.** If a number is an estimate, say so. Do not present model output as a measurement.
- **Keep text large and readable** on a phone. Check the light and dark themes.
- Edited `src/fx.js`? Run `npm install && npm run build:fx` and commit `fx.bundle.js`.
- Bump the cache name in `sw.js` when you add or rename files in the app shell.

## Ideas that would help

- Real-range tuning data for the ball tracker (video plus a launch monitor reading).
- More OpenStreetMap course data (edit at openstreetmap.org and it appears here).
- Translations.
