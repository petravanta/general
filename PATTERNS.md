# Optional patterns

Ways of solving a problem that one app worked out and other apps can use when they meet the same problem. Unlike [STANDARDS.md](STANDARDS.md), nothing here is required, and none of it has a row in [CHECKLIST.md](CHECKLIST.md). An app that uses a pattern says so in its `AGENTS.md`. A pattern that most apps end up following can be promoted to a standard.

## Splitting a large app without a build

*Worked out for Wardrobe.* Most apps are one `index.html`. Once that page passes about **100 KB** it gets hard to read and to edit, and an app may split it:

```
index.html            the page: markup, the head snippets and the script tags
css/app.css           the app's own styles
js/*.js               the app's own code, in a few files by area
```

- **No build step.** The files are loaded with plain `<link rel="stylesheet">` and `<script src="js/….js" defer>` tags (or `type="module"`), so what's in the repo is what's served, and GitHub Pages deploys it as before.
- **Shared code is linked, not copied.** Like every app, a split app loads `theme.css`, `app.js` and the shared libraries by URL (STANDARDS.md, *Shared code*); it keeps no copies in `js/shared/` or `css/shared/`.
- **Offline still works.** The app's `sw.js` lists the new files in `APP_SHELL`; the shared worker already fetches the app's own files network-first with the cache as fallback.
- **The rest is unchanged.** The version footer script, the theme head snippet, the manifest and icons stay in `index.html` and the root as before.
- **A build step stays allowed, as the exception.** VoiceTrainer's pattern (sources in `src/`, a `build.js` that writes one page, files in `pwa/`) suits an app that needs one, for example to inline large data. Prefer the plain split first.

## On-device machine learning

*First used by Wardrobe* (cutting clothes out of photos, recognising similar items). For an app that runs a model in the browser, so images never leave the device:

- **The model runs in a module worker** (`new Worker('x-worker.js', { type: 'module' })`), so the page stays responsive while it loads and runs.
- **The library is vendored, pinned and unchanged.** Keep the library's published dist file in `vendor/<library>-<version>/`, exactly as released, and import it from there. Don't edit it; to upgrade, add the new version's folder and switch the import.
- **The service worker caches the model.** Model weights and `.wasm` files usually come from a CDN and are large. The app's `sw.js` caches those URLs **cache-first** under a versioned cache name (such as `models-v2`), and deletes older versions of that cache on `activate`. This is a documented exception to the shared worker, which otherwise leaves other sites' files to the network: add it in the app's own `sw.js`, after `importScripts` of the shared one.
- **Licences go in `THIRD_PARTY_NOTICES.md`:** the library and each model, with where they live and their licence (STANDARDS.md, *License*). Check model licences as carefully as code ones.
- **Tests don't download models.** A stand-in worker with the same messages returns fixed results, so headless tests (`tools/screenshot.mjs`, say) run fast and offline. The app picks it with a URL flag or a test-only setting.
- **Same quantisation everywhere.** When vectors (embeddings) are saved and compared across devices, every device must load the same model at the same quantisation (all `q8`, say), or vectors from a phone and a computer won't match. Record the model and quantisation next to the saved vectors so a later change can tell old ones apart.

## Health tracking: intake flags, supplements and medications

*Worked out for Nutrition Helper* (Nutrients and Stack pages). For an app that judges whether someone gets too little or too much of something, or keeps their supplements and medications:

- **Flag only on enough, trustworthy data.** Need a minimum number of logged days in the window (Nutrition Helper: 7 of the last 14), leave out days marked as missing data and the day in progress, and call something low only when it's been low for a sustained stretch (under 70% of target in each of the last two weeks), not on one bad day.
- **Unknown is not zero.** When records can lack a value, measure coverage (the share of what was logged that reports it, weighted by calories) and say *patchy data* or *no data* instead of *low* below a threshold. Otherwise missing database fields read as deficiencies.
- **Know what a limit counts.** Upper limits can apply to supplements only (magnesium, niacin, folic acid, vitamin E) or to one form (retinol for vitamin A). Keep that scope with the limit in the data, and check excess with supplements included even when the view shows food only.
- **Track doses as one record per item and day** (`{id: "<item>|<date>", n}`), set to 0 rather than deleted when unticked, so merging copies never blocks ticking the same day again. Streaks count scheduled days only, and today joins once done without breaking it before.
- **Knowledge as data, explanations next to the flag.** What each measure does, sources, signs of too little or too much and interaction notes live in `data/*.json` (STANDARDS.md, *Data, not code*), shown as a tap-to-open tip on the card and in full in a detail view. Match medications by lowercase generic and brand names, and keep the notes general and well established.
- **Say what it is.** A short, visible line: general education, not medical advice; flags suggest, tests confirm; ask a doctor or pharmacist before changing medication or high-dose supplements.
- **It's health data.** Supplements, medications and doses are user data like any other (STANDARDS.md, *User data*): browser and their own Drive only, never in a repo or test fixture; tests use `zz-` items.
