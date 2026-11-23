# Architecture and coordinate model

## Design objective

Chartling is an animation attachment engine whose first host is a Chrome extension. The reusable idea is:

```text
Candle target -> semantic contact socket -> animation frame -> character pack
```

LONG always means an upward interaction at the candle bottom; SHORT always means a downward interaction at the candle top. Individual art, timing, platforms, and chart integrations should remain replaceable around those semantics.

## Recommended boundaries

| Boundary | Owns | Must not own |
| --- | --- | --- |
| Character data | Sprite metadata, frame order/timing, pose offsets, per-frame anchors, contact frame | React state, DOM queries, Chrome APIs |
| Animation engine | State (`idle`, `long`, `short`), elapsed-time/frame selection, looping | Chart-site rules, persistent storage |
| Attachment engine | Mapping a semantic character anchor to a target anchor | Sprite loading, controls, automatic chart detection |
| Target provider | A normalized candle target in page coordinates | Animation timing or character-specific rules |
| Renderer | Crisp sprite-cell selection and debug visualization | Mode policy, chart knowledge |
| Overlay/UI | Shadow-root isolation, controls, dragging, selective pointer capture | Pack-specific hardcoded animation data |
| Platform adapters | Chrome storage, content-script lifecycle, visibility events | Reusable animation and anchor math |

This division keeps the engine suitable for a later desktop canvas/window or mobile in-app renderer. Platform-neutral modules should depend on plain TypeScript data, not `window`, React, or `chrome.*`.

## Runtime flow

```text
catalog ID -> fixed local character.json + sprite.png
          |
          v
 guarded character loader/validator
          |
          v
 visible 2D canvases ----> bitmap body detector
          |                        |
 Toss SVG candle DOM ----> site SVG detector
          |                        |
          |                        v
          |               automatic target selection
          |                        |
 embedded chart frame ----> frame reporter --postMessage--> top-level bridge
                                                          |
          v                        v
 state + animation clock ----> attachment resolver
          |                        |
          v                        v
 current frame          viewport placement + sprite
                                   |
                                   v
                          isolated overlay renderer
```

Mode changes reset the new animation deterministically and take effect without opacity transitions. The sprite pose changes only through frame selection, timing, offsets, and discrete pixel-art artwork.

The UI and persisted settings store only one of the fixed catalog IDs (`default`, `cat`, `guinea-pig`, or `dog`). The catalog maps that ID to a bundled relative path; no stored or page-provided string is interpolated into a URL. Pack changes keep the last verified image visible while JSON and PNG validation completes. An abort signal plus a monotonically increasing request token prevents stale rapid-selection results from committing. A failed selected pack falls back to Pip with an accessible alert; if that fallback also fails, the last verified pack remains visible.

Settings schema v3 adds the selected character ID. Hydration migrates v1/v2 preferences while preserving mode, positions, scale, speed, attachment, visibility, debug, and controller state; absent or unknown character IDs become `default`.

## Coordinate spaces

All axes use the browser convention: `+x` points right and `+y` points down.

### 1. Sprite Local Space

- Unit: unscaled source pixels in one `96 × 96` frame.
- Origin: the frame cell's top-left corner `(0, 0)`.
- Contains: contact anchors and frame pose offsets from `character.json`.
- Values should normally be integers so scaled art remains crisp.

### 2. Character Overlay Space

- Unit: CSS pixels inside the extension overlay.
- Origin: the overlay's top-left corner.
- Contains: the character base/origin, scaled frame offsets, bounds, and controller placement.
- Conversion from sprite local space multiplies by the user-selected scale.
- The supported character scale is `0.5×` through `3×` in `0.25×` UI steps. Storage hydration clamps older or malformed values to that same range, and 0.5× renders a 96-pixel source frame as a 48-CSS-pixel canvas.

### 3. Viewport Space

- Unit: CSS pixels in the visible browser viewport.
- Origin: the viewport top-left corner.
- Pointer `clientX`/`clientY`, canvas client rectangles, and a fixed full-viewport overlay naturally use this space.
- Each canvas bitmap has an independent bitmap-to-CSS scale: `cssX = bitmapX * clientWidth / canvas.width` and likewise for `y`.

### 4. Candle Target Space

- The provider keeps the filled candle-body rectangle authoritative in page coordinates, then derives its transient center and height from that same rectangle. The center and edge sockets therefore cannot disagree.
- It derives page-space `candleTopAnchor` and `candleBottomAnchor`, then subtracts the current scroll offset to normalize them into viewport coordinates for attachment.
- The exact detected body rectangle and, when known, the selected base price-surface rectangle are retained transiently. The body drives contact geometry; the surface bounds only responsive runtime fitting. Neither is persisted.
- The interface is independent of acquisition: the current generic pixel adapter can later coexist with an official chart-API or site-specific adapter.

For the fixed overlay used by the MVP, Character Overlay Space and Viewport Space are numerically aligned. Page/Candle Target Space is not: `viewportPoint = pagePoint - (scrollX, scrollY)`. Keep all spaces named separately because a future desktop window, canvas, iframe, or transformed host can require another conversion.

## Automatic candle-body detection

The generic adapter searches readable, visible HTML canvases in its document and in open Shadow DOM roots. Chart iframes run their own reporter and post geometry to the top-level companion (see the frame bridge below). The detector works on pixels only, with no site-specific tuning. It relies on the structure every candlestick chart shares.

1. **Ink.** The dominant background color (or transparency) is estimated. Pixels that clearly differ from it are ink. A lenient second mask also keeps faint gridlines for structure analysis.
2. **Runs and bars.** Each row is split into runs of similarly colored ink. Runs with the same color and x-extent on consecutive rows stack into filled bars. Short interruptions are bridged, and so are longer ones whose gap rows are covered by other ink (a crossing MA line). Staircases of short, diagonally touching, same-colored bars are sloped lines and are removed.
3. **Plot structure.** When several horizontal gridlines stop at one shared x well before the bitmap edge, everything to the right is an in-bitmap price axis (labels, badges) and is excluded. Thin neutral columns inked over most of the height are vertical gridlines.
4. **Wicks.** A wick is a thin, perfectly vertical stroke of any color, centered on a bar and clearly narrower than it. Gridline columns and strokes that run to the plot edge never count. A sloped line drifts sideways and fails the test.
5. **Rejections.** The following never become candles:
   - Bars bordered above and below by wider same-colored rows. These are fragments of a filled price badge split by its text.
   - Short wickless segments repeating at a fixed period along their row. These are dashes of a current-price line.
   - Groups of five or more wickless, regularly spaced bars of varied height that share one baseline. These are volume or MACD histograms. In a pronounced histogram (a volume pane), bars stay excluded even when a volume MA lends them a stroke on the far side. Antialiased rows split off a bar, and slivers touching it, go with the bar.
   - Chains whose recent members share one bottom (or top) edge with nothing beyond it while their heights vary. This catches a histogram the per-bar test missed.
6. **Series.** The dominant body width comes from well-evidenced bars. The pitch is the largest spacing that explains nearly all gaps (which rejects harmonics) and is capped at about four body widths, since chart libraries scale bodies with bar spacing. A dynamic-programming pass links every width-matching bar into grid-aligned, vertically continuous chains. A link may jump at most 35% of the pane height, which keeps a price chain from stepping down into a volume pane. Wickless "weak" bars (fresh dojis) may extend a chain by at most two slots. Mostly gray chains need eight or more strong members, which rejects axis text.
7. **Newest candle.** Time slots are walked from the right. The first slot holding an eligible chain end wins, and inside that slot the best-supported bar wins. The final link may skip at most three slots. Exactly one pitch further right, the detector probes for a freshly opened one-row doji hidden inside a same-colored price line. It is accepted only when it carries a vertical wick, so dashes never qualify.
8. **Projection.** The bitmap rectangle is restored through crop/downsample and the canvas client rectangle into page-space CSS pixels. Sampling never drops below one sample pixel per CSS pixel, so one-pixel wicks survive.

The body, not the connected component, is authoritative. LONG targets `bodyBottom` and SHORT derives its clearance socket from `bodyTop`. Neither ever targets a wick tip.

### Real-time tracking

The provider scans the tracked canvas every 250 ms. It rescans immediately after wheel or pointer gestures that pan or zoom the chart, after canvas mutations and after resizes, and reprojects on scroll within an animation frame. All candidate canvases are compared only on discovery scans (every 3 s) or while nothing is tracked.

`CandleTrackStabilizer` decides when a detection replaces the tracked candle:

- The same slot, at any height, is accepted immediately, and so is the series advancing up to 2.5 pitches to the right. Bitmap resizes are normalized first.
- Any other change must be observed on two consecutive scans: a move to the left, a far jump, or another canvas. A single-frame glitch is ignored.
- A stable answer always wins. Unlike the previous design, there is no permanent continuity lock that could pin a wrongly acquired target.
- Two misses are bridged. On the third the target is dropped and the companion hides.

The top-level frame bridge trusts every update from the active chart frame, including a reported loss, because that frame runs its own stabilizer. A different frame may take over only after the active one has been silent for 2 s.

### Verification corpus

- `liveCanvasRegression.test.ts` replays nine real captures from Upbit, Binance (Original and TradingView), Bithumb and Toss. Each is checked with and without site options, at DPR 1 and DPR 2, and (except the compact Toss pane) by cutting away the newest candles one at a time.
- `canvasCandleDetector.test.ts` renders a deterministic corpus of randomized synthetic charts using `syntheticChart.ts`. The corpus varies themes, palettes, widths, pitches, MA overlays, volume panes, in-bitmap axes, price badges, dashed price lines and dojis. It asserts minimum exact-hit rates and maximum gross-miss rates.

The adapter can only identify the rightmost body in the visible part of a canvas. If the user pans to history, pixels alone cannot prove which bar is the newest in the dataset. A cooperative chart-API adapter should take precedence wherever a host exposes its data and coordinate transforms.

## Per-frame anchor and `attachmentFrame` math

An anchor belongs to a pose, not the overall sprite rectangle. Let:

- `B = (bx, by)` be the automatically detected body top for SHORT or body bottom for LONG, in viewport CSS pixels.
- `T = (tx, ty)` be the policy-adjusted target socket. LONG uses `T = B`; SHORT uses `T = (bx, by - 6)` to leave a fixed CSS-pixel gap above the filled body without targeting the wick high.
- `s` be the character scale.
- `k` be the animation's zero-based `attachmentFrame`.
- `Ak = (akx, aky)` be the relevant contact anchor in frame `k`, in sprite-local pixels.
- `Ok = (okx, oky)` be frame `k`'s sprite-local pose offset.
- `C = (cx, cy)` be the unoffset character origin in overlay/viewport CSS pixels.

The attachment resolver places the character so the contact frame is exact:

```text
C = T - s * (Ak + Ok)

cx = tx - s * (akx + okx)
cy = ty - s * (aky + oky)
```

For any displayed frame `i`, with anchor `Ai` and offset `Oi`, its visible contact point is:

```text
contact(i) = C + s * (Ai + Oi)
```

At `i = k`, `contact(k) = T`. Other frames are allowed to move away from the candle: that movement is the anticipation, raise, strike, push, and recoil trajectory. Re-solving `C` from every current frame would pin the tool to the candle throughout the loop and erase that motion.

LONG uses `longContact` at `candleBottomAnchor`. SHORT uses `shortContact` at a clearance socket 6 CSS pixels above `candleTopAnchor`; the source anchor is still the detected filled-body top, never the wick tip. The clearance is a runtime placement policy rather than character-pack data, so every pack retains a truthful physical tool anchor and the visual gap stays constant across character scales. IDLE has no `attachmentFrame`; the current UI deliberately parks attached IDLE at the LONG/bottom resolved origin so switching back into an action remains predictable. Detached IDLE uses the free position.

If an implementation instead chooses a deliberately magnetized-every-frame animation, make it a named attachment policy rather than silently changing this contact-frame contract.

## Sprite offsets versus anchors

`offset` moves the entire pose within the character coordinate system. An anchor locates a physical point inside that pose. They are separate because:

- changing `offset` should move all pixels and the contact point together;
- changing an anchor should correct the socket without repainting the sprite;
- the same placement formula can support squash, recoil, and asymmetric frames.

Both values are specified in unscaled sprite-local pixels and are scaled exactly once by the renderer/resolver.

## Free drag and attached placement

- **Detached:** pointer movement updates the stored free character origin. Only the character captures drag events; the full-screen transparent host remains click-through.
- **Attached:** the normalized target and attachment-frame metadata determine the rendered origin. The saved free origin should be retained so detach can return there.
- **Drag while attached:** the UI should either detach explicitly or clearly update the target. It must not mix a drag delta into magnetic placement without exposing that behavior.
- **Compact price surfaces:** resolve the attachment socket first, then compute the worst left/right/top/bottom reach across every frame in the rendered animation. If the requested scale would cross the selected base price surface, cap only the runtime scale toward a 4-CSS-pixel edge gap. This keeps LONG/IDLE above a newly inserted RSI pane while preserving the authored candle contact. Never go below the visible 0.5× UI minimum: an epsilon-scale fallback would make a correctly tracked pet appear to vanish on a compact Toss pane or during a Bithumb pane resize. Use the same effective scale for origin, sprite, effects, contact/debug markers, and attached IDLE's LONG parking socket; do not mutate the persisted user scale.

Store free character and controller positions as viewport-relative values. Do not store detected canvas pixels, body geometry, or target coordinates; the provider reconstructs them on every page. Clamp restored controls/character positions when the viewport becomes smaller so the UI cannot become permanently unreachable.

## Timing and performance recommendations

- Use one `requestAnimationFrame` render clock and advance discrete sprite frames from accumulated elapsed time and `durationMs`.
- Carry excess elapsed time into the next frame; do not create one timer per frame or accumulate drift.
- Avoid React state updates on every display frame. Keep hot animation/drag values in refs or the renderer and publish only low-frequency UI state.
- Pause or greatly reduce work while `document.hidden` and resume from a bounded delta.
- Listen to viewport resize and page lifecycle changes; keep listeners and observers finite and remove them on teardown.
- Preserve integer source rectangles and nearest-neighbor display. Fractional scales or CSS transforms can still produce uneven pixel widths, so integer scales are best for visual QA.

## Shadow DOM and pointer-event policy

The content script mounts one namespaced host and an isolated shadow root. The viewport-sized host is transparent and `pointer-events: none`; only the controller and draggable character opt into pointer input. Automatic canvas scanning does not install a page-wide click layer.

Use a high z-index inside the extension root without rewriting host-page layout or global styles. All event listeners and injected nodes need deterministic cleanup to tolerate extension reloads and single-page navigation.

## Evolution recommendations

1. Keep a pure, versioned Character Pack parser and add JSON Schema validation before accepting external packs.
2. Introduce explicit schema migrations keyed by `schemaVersion`; reject a pack whose `minimumEngineVersion` is newer than the running engine.
3. Preserve the small `CandleTargetProvider` boundary. Prefer an official chart/series API adapter when the host exposes one, then a supported-site adapter, with generic pixel detection as fallback.
4. Treat effects and audio as separate layers driven by named frame events; do not bake them into character sprites or contact math.
5. Add an automated contact-frame sandbox that tests multiple scales, viewport sizes, candle heights, and moving targets.
6. Keep storage behind an adapter so desktop/mobile hosts can reuse the engine with different persistence.
7. Sign or otherwise establish provenance for community packs before marketplace distribution; never execute scripts shipped inside a pack.

The next engineering milestone should be supported-site/API adapter accuracy plus animation feel. Accounts, cloud services, and a marketplace remain out of scope until that loop is compelling.
