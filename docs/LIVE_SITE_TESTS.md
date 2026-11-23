# Live-site verification — 2026-09-03–05

This records observed results, not a claim of universal site or mobile support.
Only public, logged-out charts were used. No orders were placed and no account
settings were changed.

## Build verification

On 2026-09-05, `npm run check` passed TypeScript, ESLint, 266 tests across 9 files,
asset generation, and the production build. The tested `dist/content.js` SHA-256
is `2B68FAC114AE2D166C1A9E6B800C5F1E6EA90C2BE0AF4BA5909D5B19DFE82A32`.

## What was actually tested

| Site / mode | Direct observations | Scope and remaining checks |
| --- | --- | --- |
| Binance Original, BTC/USDT | Ran the packaged content bundle on the public page. An apparent 90% tracking lock was actually on an old candle. The unobscured raw `scene` bitmap reproduced that exact error. After correction, a fresh page locked the actual newest body. | Both raw replay and fresh desktop execution passed this observed pattern. It is not a guarantee for every zoom, theme, indicator, or market move. |
| Binance TradingView | Inspected live price, volume, RSI, axis, and overlay canvases; added RSI and resized its divider. Only the price-pane top overlay carried the chart label. | DOM/layer discovery was checked directly. It is not a completed extension end-to-end test for every mode, indicator combination, or theme. |
| Toss Securities, Samsung Electronics | Ran the content bundle on the public order page. A longer run first exposed a tracking drop after the price pane compressed; the corrected build then retained the latest body for more than 18 seconds. | This observed compressed-pane pattern passes. It is not broad certification for every symbol, interval, or theme. |
| Bithumb, BTC/KRW | Inspected the live TradingView layout with one and two RSI panes. Main price-pane height changed from 186px to 145px; indicator panes had no price-chart label. | The separate extension-enabled Edge test repeatedly failed to load the site with `ERR_HTTP2_PROTOCOL_ERROR`. Actual pet visibility with RSI is therefore **not signed off**. |
| Upbit | Not directly rerun in this verification round. | No new live compatibility claim. |

## Binance stale-candle failure and correction

On the captured September 4 page, the canvas was 600×442 CSS/bitmap pixels at
viewport (328, 210). The provider's actual read crop was (150, 4, 450, 421), with
an 88px right-axis exclusion.

- Before: the body guide stayed at `(664, 434, 5, 5)`, about 120px left of the
  newest candle, despite reporting tracking.
- Raw replay after correction: `(784, 245, 5, 6)`, the actual latest red body,
  with confidence approximately 93.4%.
- Root cause: sparse two-sided-wick anchors suggested a 20px interval while the
  true interval was approximately 6.67px. A tall breakout then failed the fixed
  vertical-band and cadence checks. Separately, dense adjacent same-color
  candles could resemble a broad price-label envelope.
- Correction: require actual continuous wide ink for the badge envelope;
  continue a proven cadence through connected bodies; refine harmonic spacing
  only for sufficiently tall bodies and check the nearest predecessor first.
- Safety: retain body-gap, width, histogram, badge, and label checks. New tests
  cover rising/falling runs, DPR 1/2, missing doji slots, and eight short
  half/third-slot numeric-fragment cases that must not redefine the cadence.

Fresh desktop execution at 12:52 KST on September 4 confirmed a body guide at
`(784, 245, 5, 5)`, matching the latest candle's slightly changed live height.
Six samples over approximately 10 seconds retained that target at 94%
confidence, and the screenshot showed the pet under that same newest candle.
The requested 1.5× sprite fitted to approximately 1.03× near the right plot
edge. The browser content viewport measured 1256×808; the outer screenshot was
1280×900. Those dimensions must not be conflated.

On September 5 a changed live chart exposed a second form: the older low-price
series retained a coarse 30px pitch, while the actual recent candles used about
6.75px. The build initially chose the old body near `(644, 437)`. A local
three-body cadence immediately before the connected breakout now refines that
pitch without relaxing the indicator, label, histogram, or body-contact guards.
Raw replay selected the actual latest sample body `(306, 48, 5, 2)`, and the
fresh extension screenshot placed the body guide at the visible latest candle
near viewport x787.

Raw replay and live placement are different checks: the former isolates the
detector, while the latter also exercises discovery, crop, tracking, and overlay
projection. A screenshot with debug text over the candles is insufficient for
raw-pixel diagnosis.

## Toss tracking loss after pane compression

A fresh-page sequence kept the top document and chart frame visible throughout.
The price bitmap changed from 463×154 to 441×99 while the containing iframe
remained 515×182. The last good child-frame message arrived at approximately
3.29 seconds, followed by `not-found` at 4.10 seconds and every 900ms thereafter.
The parent correctly kept the last good target briefly and hid the pet when
the two-second lease expired. This was not a z-index or heartbeat outage.

The compressed chart contains many 1–3px-high candle bodies. Raw replay showed
the compact numeric-label guard rejecting real bodies and returning an older
candidate instead. The recency lock correctly refused that backward move.
Extending the parent lease or clearing the lock would mask the detector failure
and risk attachment to stale candles; those guards were not relaxed.

For a structurally isolated TradingView price layer only, one-sided wick anchors
of sufficient body height may now establish the compact chart's real cadence.
The same raw bitmap then selected source body `(392, 58, 5, 2)` rather than an
older moving-average fragment. A fresh page retained the projected latest body
`(412, 324, 5, 4)` for every sample through 18.84 seconds at 70% confidence.

## RSI and narrow-screen limits

The pet is rendered in the top document, while the child price frame reports
geometry. The normal separate-pane path therefore avoids clipping the entire
pet inside the RSI/price iframe. This does not guarantee that every sprite fits
inside the price pane: the 0.5× visibility floor can leave part of it over an
indicator or axis when there is insufficient room. Binance Original also
reports a mixed price/volume/indicator canvas as its placement surface.

Actual narrow viewport inspection found desktop-width chart iframes on Toss
(879px at 320px/390px viewport width) and Bithumb (998px chart inside an
approximately 1480px page at 390px). Their newest candle can remain offscreen.
Binance TradingView's plot was 194px wide at 320px and 154px at 280px; the latter
falls below the current 160px discovery minimum. These are desktop viewport
simulations, not phone-device or native-app tests.

The separate extension-enabled Edge narrow-window attempt reported 476px of
content width despite requesting a smaller outer window and did not yield a
valid 390px end-to-end result. It is excluded from mobile sign-off; the 320px
and 390px measurements above came from explicitly controlled browser viewports.

See [Mobile roadmap](MOBILE_ROADMAP.md) for the unresolved mobile delivery and
offscreen-target policy.

## Diagnostic isolation

The local verification harness lived outside the extension project. It used a
separate browser profile and sent public chart bitmaps to a loopback-only
receiver for diagnosis. Its capture scripts, background worker, and localhost
permission are **not** in `public/manifest.json` or `dist/manifest.json`. The
distributed extension still requests only `storage` and has no capture-upload
backend. Test evidence must not be confused with runtime data collection.

## Retesting a rebuilt extension

Load the project's `dist` folder as an unpacked extension. After rebuilding,
reload the extension in the browser's extensions page and refresh the chart
page; already-injected content scripts do not hot-reload. Compare the DEBUG body
outline against the rightmost actual filled candle, then turn DEBUG off to
inspect unobstructed pet placement.
