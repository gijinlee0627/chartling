# Live canvas regression fixtures

These are cropped RGBA pixels from logged-out public chart canvases, not screenshots of the pet overlay. `rgbaDeflateBase64` is zlib-compressed row-major RGBA, decoded by `liveCanvasRegression.test.ts`. No account information or credentials are included.

| Fixture | Source and mode | Captured | Crop in original bitmap | Expected latest body in crop |
| --- | --- | --- | --- | --- |
| binance-breakout | Binance BTC/USDT, TradingView 1D | 2026-09-14 | 164,0,494,249 | 429,63,5,8 |
| upbit-chartiq | Upbit BTC/KRW, Basic 30m | 2026-09-14 | 247,4,743,389 | 655,35,5,42 |
| binance-original-breakout | Binance BTC/USDT, Original 1D | 2026-09-15 | 196,4,588,421 | 436,64,5,13 |
| toss-compact | Toss Samsung A005930, 1D, 1280×720 viewport | 2026-09-15 | 94,0,284,45 | 241,26,5,1 |
| bithumb-price-baseline | Bithumb BTC/KRW, 30m | 2026-09-15 | 214,0,642,258 | 577,177,5,5 |
| upbit-neutral-doji | Upbit BTC/KRW, Basic 1m, neutral doji | 2026-09-15 | 247,4,743,389 | 655,78,5,1 |
| upbit-one-sided-breakout | Upbit BTC/KRW, Basic 1m, one-sided wicks | 2026-09-16 | 247,4,743,389 | 655,35,5,1 |
| upbit-wickless-predecessor | Upbit BTC/KRW, Basic 1m, consecutive dojis | 2026-09-16 | 247,4,743,389 | 655,58,5,1 |
| bithumb-short-breakout | Bithumb BTC/KRW, 1m, short bodies after breakout | 2026-09-16 | 214,0,642,258 | 577,29,5,3 |

Rectangles are `x,y,width,height`, in physical pixels (DPR 1). The provider's rightmost-75% crop is retained so replay matches production input. Live prices can change after capture; these fixtures verify the captured shapes only.
