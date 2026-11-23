# Chartling Extension MVP

Chartling is a local Chrome Manifest V3 extension that places a small, front-facing pixel-art companion over a webpage. Choose **LONG** to lift a candle, **SHORT** to strike it downward, or **IDLE** to let the character rest. Local canvas and supported-site SVG detectors follow the rightmost visible filled candle body, while data-driven contact anchors make the character appear physically attached to it.

This MVP is entertainment software. It does not read positions, connect to a broker, place orders, predict prices, or give investment advice.

## What is included

- A transparent, high-layer overlay that does not resize the host page
- IDLE, LONG, and SHORT sprite loops with crisp nearest-neighbor rendering
- Character dragging and a compact controller
- Automatic latest-visible-candle body detection with price-series, volume, indicator, and grid filtering
- Verified renderer paths for Toss Securities, Binance, Bithumb, and Upbit web charts
- Data-driven, per-frame contact anchors and frame timing
- Debug markers for the character, target, anchors, state, and frame
- Local persistence through Chrome extension storage
- Four original bundled skins—Pip, a tabby cat, a guinea pig, and a floppy-eared dog—loaded through the same versioned pack format

## Prerequisites

Install these before starting:

- [Node.js](https://nodejs.org/) `20.19+` or `22.12+` (current LTS recommended; it includes `npm`)
- Google Chrome or another Chromium browser that can load unpacked extensions

No server, API key, trading account, or backend is required.

## Install and build

Open PowerShell, Terminal, or the terminal in your editor and change into this project directory:

```powershell
cd "C:\Users\pc1\Documents\Codex\2026-08-20\files-pasted-by-the-user-role\outputs\chartling-extension"
```

Install dependencies and make a production build:

```text
npm install
npm run build
```

The build creates a loadable extension in:

```text
chartling-extension/dist
```

Do not select the project root in Chrome. Select the generated `dist` directory.

## Load the unpacked extension in Chrome

1. Enter `chrome://extensions` in Chrome's address bar.
2. Turn on **Developer mode** in the upper-right corner.
3. Click **Load unpacked**.
4. Select this exact generated directory:

   ```text
   C:\Users\pc1\Documents\Codex\2026-08-20\files-pasted-by-the-user-role\outputs\chartling-extension\dist
   ```

5. Open or reload a normal `http://` or `https://` page. The companion and controller should appear over the page.

Chrome does not allow content scripts on internal pages such as `chrome://extensions` or on the Chrome Web Store, so test on an ordinary webpage.

## Use the companion

- **IDLE**, **LONG**, and **SHORT** switch animation immediately; there is no fade or crossfade.
- Choose **PIP**, **CAT**, **GUINEA**, or **DOG** in the skin row. The selected skin changes immediately and is restored after reload without changing the current mode, scale, position, or candle attachment.
- Drag the character to set its free position. Dragging is intentionally limited to the character so the rest of the page remains interactive.
- Leave **Auto Follow** on to scan visible chart surfaces and follow the newest candle body. No candle click is required. The detector is generic: it reads only pixels and needs no site profile. It finds filled bodies, measures their vertical wicks, and infers the candle width and pitch. It then links the bodies into a grid-aligned series and picks the rightmost member. Volume and MACD histograms, price badges, dashed price lines, moving-average fragments, axis labels and in-bitmap price axes are rejected structurally. The scan does not depend on the timeframe, so minute, hour and daily candles are handled the same way.
- A one-pixel doji stays part of the series. A freshly opened doji that merges into a same-colored current-price line is recovered exactly one pitch to the right of the series, but only when it carries a vertical wick, so dashes of the line never qualify.
- TradingView price panes are recognized from their localized chart accessibility label, including the Korean labels used by Bithumb, Upbit and Toss. Toss's compact 45-pixel price pane is allowed while its shorter volume pane is rejected. Overlay, axis, crosshair and hit layers, as well as explicitly labelled indicator panes, are never sampled. Binance Original reads its `scene` layer. Its in-canvas price axis is found the same way as Upbit's: from the shared right end of its gridlines.
- Toss Securities' home-card chart is SVG rather than canvas. Its site-scoped adapter requires at least three red/blue body groups with a matching wick, then follows the rightmost visible body from its transformed DOM rectangle. It is used only after a direct canvas or embedded order chart has failed, so decorative SVGs cannot displace a real trading chart.
- The detected body rectangle is the single source for the target center and height. Its exact horizontal center is preserved through crop/downsample, DPR, scrolling, iframe scale/borders, and fractional CSS placement. The selected base price surface is projected through the same path; if the requested pet size would cross an edge into a native price label or lower indicator pane, only the attached runtime display scale is reduced toward a 4-pixel gap. It never collapses below the visible 0.5× UI minimum when RSI or another indicator resizes the price pane. The saved scale is unchanged and returns in free mode or when space permits. LONG aligns with the body bottom; SHORT keeps the hammer socket 6 CSS pixels above the body top. The narrow high/low wick and body-center y are never attachment sockets. Attached IDLE uses the LONG/bottom placement as a stable parking position.
- The former blinking `↑↑` / `↓↓` direction pips beside LONG and SHORT contact poses have been removed. The authored character action and small contact burst remain.
- Tracking follows the chart in real time: the tracked canvas is rescanned every 250 ms and immediately after pan/zoom gestures. The same candle and the series advancing to the right are followed at once. A move to the left, a far jump or a canvas switch must repeat on two consecutive scans, which filters single-frame glitches without ever locking onto a wrong target. Embedded chart frames run the same stabilizer; the parent follows the active frame and lets another frame take over only after 2 s of silence.
- Turn **Auto Follow** off—or drag the character—to return to free positioning. OFF stops chart scanning and discards transient detection data; turning it back on scans again and reattaches as soon as a confident body is available.
- **HIDE PET / SHOW PET** toggles only the character; the controller remains available.
- Turn on **Debug** to inspect the current frame, bounds, origin, character contact anchors, candle anchors, and the diagnostic target crosshair. The crosshair/body outline are hidden during normal use.
- Drag the **CHARTLING** title bar to move the controller, use `−`/`+` to collapse or expand it, and use the sliders to adjust character scale from **0.5× to 3×** (in 0.25× steps) and animation speed. Auto Follow can temporarily render a smaller attached size on compact charts so the pet does not cover the chart's price-label area.

The extension uses one extension-wide local settings record. Selected skin, mode, free character position, controller position, scale, speed, auto-follow state, debug, visibility, and collapse state are global. Detected candle pixels and coordinates are transient: they are recalculated locally and are not written to Chrome storage.

## Development workflow

Start the development/watch build with:

```text
npm run dev
```

The extension is still loaded from `dist`; Vite's normal browser dev-server page is not the extension. After a source change is rebuilt:

1. Return to `chrome://extensions`.
2. Click the reload button on the Chartling extension card.
3. Reload the webpage being tested.

The watch command does not run the deterministic asset generator. After changing `scripts/generate-assets.mjs` or canonical bundled-character data, stop the watcher, run `npm run assets`, and start it again (or run `npm run build`).

Before handing off a change, run:

```text
npm run check
```

`npm run check` runs TypeScript, ESLint, unit tests, asset generation, and the production build. For a quicker production-only rebuild, use `npm run build`; it regenerates assets, checks TypeScript, and writes `dist`.

## Permissions

The source manifest declares one Chrome permission and two narrowly purposed injection/resource rules:

| Capability | Why it exists |
| --- | --- |
| `storage` | Saves mode, positions, speed, scale, debug state, visibility, and attachment preferences locally. |
| Content-script matches: `http://*/*`, `https://*/*`, all frames including `about:blank` | Places the companion over a page, locally reads eligible visible 2D-canvas pixels in the top document or an injected chart frame, and reads the body/wick geometry of Toss' site-scoped SVG candles. A frame reports only transient body geometry to its top-level companion; pixels and SVG geometry are not stored or transmitted. |
| Web-accessible `characters/*` and `characters/**/*`, matched to `<all_urls>` | Lets the content script load its packaged JSON and PNG from the extension origin. Only bundled character files are exposed; no host-page data is exposed. |

The exact source of truth is `public/manifest.json`. The extension bundles its JavaScript and character assets locally: it does not use remote code, `eval`, a backend, or a broker API. See [Privacy and safety](docs/PRIVACY_AND_SAFETY.md) for the boundary this MVP is expected to preserve.

## Character assets

The four bundled character packs live at:

```text
public/characters/
  default/       # Pip
  cat/           # Marmalade
  guinea-pig/    # Biscuit
  dog/           # Waffles
  <each folder contains character.json and sprite.png>
```

Each sprite sheet is `768 × 288` pixels: eight columns by three rows of `96 × 96` transparent frames. Rows are organized as IDLE, LONG, and SHORT. Every animation supplies its own ordered frame list, duration, sprite cell, pose offset, and any applicable per-frame contact anchor; the engine does not depend on the row convention alone.

The JSON uses `schemaVersion: 2` and declares `minimumEngineVersion: "0.1.0"`. LONG and SHORT each identify zero-based `attachmentFrame: 4`, the intended physical contact pose. Full field definitions, attachment math, replacement rules, and a walkthrough for adding a character are in [Character packs](docs/CHARACTER_PACKS.md).

To validate and regenerate all bundled sprites and extension icons, use:

```text
npm run assets
```

`npm run build` calls this asset task automatically. The generator deliberately overwrites the four bundled JSON/PNG packs and the four extension icons, so directly replacing those generated files will not survive the next production build. Make canonical art changes in `scripts/generate-assets.mjs` and its matching pack data, or deliberately change the build asset pipeline. Generated assets remain nearest-neighbor pixel art; do not resample production replacements with smoothing.

## Architecture at a glance

The code keeps the reusable animation/anchor/target concepts separate from React controls and Chrome-specific storage. Character packs are declarative. The settings/UI resolves only a fixed allow-list of bundled pack IDs, and the asynchronous loader prevents an older request from replacing a newer selection while retaining a verified fallback. Automatic targeting combines a generic 2D-canvas pixel adapter with a site-scoped Toss SVG adapter behind the same target snapshot; a page-owned Lightweight Charts API adapter or official market-data adapter can later replace either without embedding chart logic in the animation engine.

See [Architecture and coordinates](docs/ARCHITECTURE.md) for coordinate-space definitions, placement equations, system boundaries, and recommendations for the next platform stages.

## Known MVP limitations

- Surface fitting is conditional: if a candle is too close to an edge for even the 0.5× minimum sprite, the pet stays visible at 0.5× and may extend into an adjacent indicator or axis area. Exact candle contact, a minimum visible size, and complete pane containment cannot all be guaranteed on a 45px price pane. Binance Original additionally reports the whole mixed price/volume/RSI canvas as its placement surface, not a separately measured price-panel boundary.
- Narrow browser testing is not native-mobile support. Toss and Bithumb can keep a desktop-width chart inside a narrow viewport, leaving the newest candle and attached pet offscreen. Chart canvases narrower than 120 CSS pixels are not scanned. See the measured limits in the mobile roadmap.
- Automatic detection supports readable canvas bitmaps in the top-level document, open page Shadow DOM roots, and frames where Chrome allows the content script to inject. Toss' current red/blue SVG card chart is also supported. WebGL/worker-rendered output is not guaranteed; tainted canvases, hollow/monochrome styles, one-pixel-wide unestablished bodies, blocked/data-only frames, closed Shadow DOM, and unrecognized SVG-only charts remain unsupported.
- The generic adapter chooses the rightmost confident body in the sampled right-side portion of one selected canvas. It cannot prove that this is the feed's true newest bar, and partially offscreen or multi-chart layouts can be ambiguous.
- Custom indicators or drawings that closely resemble a complete, wick-bearing candle sequence remain inherently ambiguous. The tracker holds the last target for two missed scans, then reports `not-found`. While attached, the character is hidden instead of appearing at stale coordinates.
- A price gap larger than about a third of the pane height (for example a stock-market opening gap) breaks the series. The pre-gap candle can then be reported until two or more candles exist after the gap. That limit is deliberate: allowing larger jumps would let a price series step down into a volume pane drawn directly below it.
- A freshly opened doji with no wick that is completely covered by a same-colored dashed price line is not visible in the pixels. In that case the previous candle (one slot to the left) is reported until the new candle grows a body or wick. Toggling Auto Follow resets tracking immediately.
- On the synthetic chart corpus, about 94% of charts are detected exactly. About 5% are off by one slot, usually because of the doji case above. Roughly 1% miss by more than 1.5 pitches. All nine real captures (Upbit, Binance Original and TradingView, Bithumb, Toss) are detected exactly, at DPR 1 and DPR 2, with or without site options.
- Canvas pixels do not generate DOM mutations, so the provider checks a bounded right-side portion (up to about 1.08 million sampled pixels) at a throttled interval while Auto Follow is on. New bars and body changes are followed quickly, but not synchronously with the chart's internal data callback.
- The bundled art is original deterministic pixel art intended to validate timing and anchors; further production polish remains subjective.
- Four bundled characters are available, but only one companion instance can be active. External pack installation and pack-migration tooling are future work.
- Persisted free/controller positions are extension-wide and are not currently re-clamped merely because a later viewport is much smaller; drag them back into place if the available screen area changes substantially.
- Site-specific stacking contexts, aggressive page CSS, closed overlays, or pointer handlers may still cause visual or interaction conflicts.
- Chrome blocks extensions on privileged pages, and enterprise/browser policy can restrict content-script access.
- Rebuilding does not hot-reload an already injected content script; reload the extension and test page.
- The MVP has no accounts, cloud sync, marketplace, market-data subscription, official broker/chart API integration, audio, configurable/pack-driven effects system, native mobile shell, or trade execution. Its small built-in contact burst is presentation-only. See [Mobile roadmap](docs/MOBILE_ROADMAP.md) for the supported path; cross-app overlays over native financial apps are intentionally not the product architecture.

## Recommended next milestone

The next milestone is **site-specific chart adapter accuracy plus animation polish**, not accounts or backend work. A cooperative Lightweight Charts host can expose chart/series objects so an adapter derives body edges from open/close values and subscribes to updates; an integration that owns an Advanced Charts datafeed can expose equivalent data. An arbitrary third-party chart page does not provide those objects to an isolated content script automatically, so a reviewed page-world bridge/site adapter is required. Keep generic pixel detection as fallback.

Use [MVP acceptance tests](docs/ACCEPTANCE_TESTS.md) as the exit checklist. The product roadmap intentionally prioritizes animation feel, then attachment accuracy, then character variety and creation tools.

## Further documentation

- [Live-site verification and remaining limits](docs/LIVE_SITE_TESTS.md)
- [MVP acceptance tests](docs/ACCEPTANCE_TESTS.md)
- [Architecture and coordinates](docs/ARCHITECTURE.md)
- [Character pack specification](docs/CHARACTER_PACKS.md)
- [Privacy and financial-safety boundary](docs/PRIVACY_AND_SAFETY.md)
