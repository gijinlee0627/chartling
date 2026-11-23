# Mobile roadmap

Chartling's target and animation engine can be reused on mobile, but the current Chromium Manifest V3 shell cannot simply be installed in Chrome on Android or iOS. Mobile delivery is therefore split by platform rather than implemented as a cross-app overlay.

## Supported product path

1. Stabilize the desktop adapters for Toss Securities, Binance, Bithumb, and Upbit.
2. Package the same web target/overlay code as an iOS Safari Web Extension.
3. Provide an Android Firefox build with its own tested manifest and permission set.
4. Add a first-party mobile web app or native shell whose chart is driven by official candle data. That renderer should convert OHLC open/close values directly into the existing `CandleTarget` body rectangle instead of estimating pixels.

The reusable boundary is already `CandleTargetProvider`: animation, attachment anchors, sprites, and placement consume page-space body geometry without knowing whether it came from canvas pixels, Toss SVG DOM, a browser frame, or an OHLC series adapter.

## Platform constraints

- [Chrome on Android/iOS](https://support.google.com/chrome/answer/2664769) does not run this unpacked extension locally. Google's mobile “Add to Desktop” flow adds an extension to desktop Chrome, not mobile Chrome.
- Safari Web Extensions are supported on iOS 15 and later and are distributed inside an iOS app.
- Firefox for Android supports add-ons, but mobile extension compatibility and manifest differences require a separate release build and device testing.
- A general overlay above the native Toss/Binance/Bithumb/Upbit apps is not the main architecture. iOS has no general cross-app overlay API. Android overlay and screen-capture permissions are intrusive, and financial apps may deliberately block either surface.

## Measured narrow-web limits (2026-09-03/04)

These are desktop-browser viewport simulations, not device certification:

- Binance Original kept its five-layer chart at 390px and 320px viewport widths. TradingView's price plot was 194px wide at 320px, but only 154px at 280px; the latter is below the current 160px visible-canvas minimum.
- Toss's expanded chart retained an 879px iframe at 320px/390px widths. The current candle remained at the far right of that iframe, outside the parent viewport until horizontal scrolling. The parent bridge currently projects that offscreen target without a separate `offscreen` status.
- Bithumb retained an approximately 1480px page and a 998px chart iframe at 390px width. Its layout required horizontal scrolling rather than becoming a mobile chart.
- A 0.5× pet can be larger than the available space below a candle in Toss's 45px price pane or a compressed Bithumb price pane. The current policy preserves visible size and exact contact, allowing overflow; it is not unconditional RSI/axis avoidance.
- A mobile release needs an explicit offscreen-target policy, compact controller/character treatment, fixed-bar avoidance, and a real-device extension or first-party renderer test. These are not solved by changing the viewport size alone.

## Data-driven target adapter

A future `SeriesCandleTargetProvider` should accept a normalized candle such as:

```ts
interface Candle {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}
```

Given a chart's time and price coordinate functions, its filled body is `x ± bodyWidth / 2` and the vertical interval between `priceToY(open)` and `priceToY(close)`. This produces the same page-space `bodyRect` used by the current companion while eliminating color/theme and canvas-read ambiguity.

Official integration references:

- [Toss Securities market-data API](https://developers.tossinvest.com/docs/market-data)
- [Binance Spot WebSocket kline streams](https://developers.binance.com/docs/binance-spot-api-docs/web-socket-streams)
- [Upbit WebSocket candle API](https://global-docs.upbit.com/reference/websocket-candle)
- [Bithumb candlestick REST API](https://apidocs.bithumb.com/v1.2.0/reference/candlestick-rest-api)
- [Apple Safari Web Extensions](https://developer.apple.com/documentation/safariservices/safari-web-extensions)
- [Mozilla Firefox for Android extension guide](https://extensionworkshop.com/documentation/develop/developing-extensions-for-firefox-for-android/)
