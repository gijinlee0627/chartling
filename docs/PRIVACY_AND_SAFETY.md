# Privacy and financial-safety boundary

## Product boundary

Chartling is a visual entertainment companion. LONG and SHORT are animation labels selected by the user, not instructions, predictions, or detected trading signals.

The MVP must not:

- place, modify, or cancel an order;
- connect to a brokerage or exchange account;
- request credentials, balances, holdings, or financial identifiers;
- claim that an asset will rise or fall;
- present `BUY NOW`, `SELL NOW`, or equivalent recommendations;
- transmit chart pixels, browsing history, or trading behavior;
- load remote JavaScript, execute character-pack code, use `eval`, or bypass Manifest V3 policy.

Automatic placement analyzes local pixel shape and color only. Bull/bear color classification may label the detected body in debug UI, but it does not choose LONG or SHORT and is not a recommendation.

## Data handled by the MVP

All detection, animation, and rendering run locally in the tab. Under `chrome.storage.local` key `chartling.settings.v3`, the extension stores only:

- the selected bundled character ID;
- the selected animation mode;
- free character and controller positions;
- character scale and animation speed;
- debug, visibility, Auto Follow, and collapse settings.

To locate a latest-looking visible candle body, the content script temporarily reads pixel buffers from eligible top-level canvases or injected chart frames. On Toss Securities' SVG card chart, it instead reads only the red/blue body fill, matching wick stroke, visibility, and transformed rectangle of candle elements. It derives a body rectangle, color-based direction estimate, and confidence score in memory. For candidate ranking it also reads nearby element identifiers, class names, ARIA labels, `data-name`, and roles; those strings are neither retained in a snapshot nor stored or transmitted. Canvas pixels, SVG geometry, screenshots, body coordinates, prices, symbols, URLs, DOM snapshots, orders, and financial records are not written to storage and are not transmitted. Turning Auto Follow off stops scanning and clears transient target geometry and the scratch pixel buffer.

Settings v1 and v2 are accepted only for preference migration. The old v1 manual target geometry and candle height are ignored, and missing or unknown character IDs are normalized to the default bundled pack rather than converted into asset paths.

No backend, analytics endpoint, advertisement SDK, cloud sync, or remote asset host is required. If telemetry is ever added, it needs a separate, explicit privacy decision and user disclosure.

## Why page access is requested

A Chrome content script needs page matching to inject the transparent companion and inspect a chart canvas in the current tab. The MVP uses that access only to:

- create and remove its own isolated overlay;
- read eligible top-level or injected-frame canvas pixel buffers for local body-shape detection;
- read matching Toss SVG candle body/wick attributes and rectangles for local placement;
- receive pointer coordinates while the user drags the character or controller;
- respond to viewport, visibility, and lifecycle events needed for placement;
- read and write the extension's own local preferences.

It does not scrape page text, inspect forms, identify account values, modify chart data, record unrelated clicks, capture the tab as an image, or send page information anywhere. Unreadable or tainted canvases are skipped; WebGL/worker-rendered output is not guaranteed. An injected chart frame sends only transient body geometry and confidence to its top-level extension companion; raw pixels stay inside that frame. Frames that Chrome cannot inject, closed Shadow DOM, and SVG renderers other than the scoped Toss candle structure remain unsupported.

Chrome blocks content scripts on privileged browser pages. Users can further limit site access through Chrome's extension settings; doing so prevents the companion from appearing or tracking there.

## Permission discipline

- Keep `storage` because local preferences are a stated requirement.
- Keep content-script match patterns no broader than supported pages require.
- The current `<all_urls>` web-accessible-resource match exposes only declarative `characters/*` JSON/images, never host-page content. Narrow it before distribution if Chrome loading behavior permits.
- Do not add `tabs`, `history`, `cookies`, `webRequest`, clipboard, downloads, identity, native messaging, tab-capture, or remote-host permissions for this MVP.
- Keep all executable code in the reviewed extension bundle.
- Treat character packs as declarative data and local images only. Never execute pack-provided HTML or JavaScript.

Review `public/manifest.json` and built `dist/manifest.json` before every release. Any new permission or external endpoint needs a documented feature justification, data-flow review, and user-visible disclosure.

## Future integrations

A cooperative Lightweight Charts host, or an integration that owns an Advanced Charts datafeed, can deliberately expose enough data for more accurate body geometry. An arbitrary third-party chart does not expose that state to an isolated content script automatically. Market data, accounts, cloud character libraries, social sharing, and AI creation would expand the data boundary. Add them independently and only with:

1. explicit opt-in and least privilege;
2. a written inventory of data collected, processed, transmitted, retained, and deleted;
3. clear revocation and deletion controls;
4. vendor and licensing review for market data;
5. legal/compliance review before anything resembles personalized financial guidance;
6. strict separation between a visual market reaction and an investment recommendation.

The default direction remains a local visual companion, not a trading advisor.
