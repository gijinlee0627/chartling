# Character pack specification

## MVP pack layout

The bundled packs are static, same-origin asset bundles:

```text
public/characters/
  default/       # Pip
  cat/           # Marmalade, orange/cream tabby
  guinea-pig/    # Biscuit, caramel/white guinea pig
  dog/           # Waffles, golden/brown dog
  <each folder contains character.json and sprite.png>
```

Vite copies these directories into `dist/characters/` during a build. All characters are loaded through this format; their timing and anchors are not duplicated in React components or animation code. The UI accepts only IDs in the fixed catalog and maps each ID to a known local folder, so a stored value cannot become an arbitrary URL or traversal path.

The current manifest is versioned with:

```json
{
  "schemaVersion": 2,
  "minimumEngineVersion": "0.1.0"
}
```

- `schemaVersion` identifies the JSON format and is an integer.
- `minimumEngineVersion` is the earliest compatible engine release, expressed as a semantic version.
- A future loader should reject unknown newer schemas and engines that do not meet the minimum version. It should migrate older supported schemas explicitly rather than guessing.

## Sprite sheet

Every bundled `sprite.png` is:

| Property | Value |
| --- | --- |
| Image size | `768 × 288` pixels |
| Grid | `8` columns × `3` rows |
| Frame cell | `96 × 96` pixels |
| Row 0 | IDLE source frames |
| Row 1 | LONG source frames |
| Row 2 | SHORT source frames |
| Background | Transparent |

The sheet uses a top-left origin. For a frame whose sprite cell is `{ "column": c, "row": r }`:

```text
sourceX = c * frameWidth
sourceY = r * frameHeight
```

The animation's explicit frame list is authoritative. Row names are an authoring convention, not engine logic: repeated cells, skipped cells, or a different future layout remain possible when declared in JSON.

Keep frame dimensions uniform. Export without padding added by an image optimizer, without color bleeding, and without resampling. Rendering must use nearest-neighbor behavior such as `image-rendering: pixelated`; avoid fractional display scales during pixel-perfect review.

## Schema shape

The concrete file in `public/characters/default/character.json` is the runtime source of truth. The following abridged illustration shortens the frame arrays, so it is not a valid copy-paste pack by itself:

```json
{
  "schemaVersion": 2,
  "minimumEngineVersion": "0.1.0",
  "id": "default-pip",
  "name": "Pip",
  "version": "1.0.0",
  "author": "Chartling",
  "description": "...",
  "sprite": {
    "path": "sprite.png",
    "frameWidth": 96,
    "frameHeight": 96,
    "columns": 8,
    "rows": 3,
    "imageWidth": 768,
    "imageHeight": 288
  },
  "animations": {
    "idle": {
      "loop": true,
      "frames": [
        {
          "durationMs": 180,
          "sprite": { "column": 0, "row": 0 },
          "offset": { "x": 0, "y": 0 },
          "anchors": {}
        }
      ]
    },
    "long": {
      "loop": true,
      "attachmentFrame": 4,
      "frames": [
        {
          "durationMs": 155,
          "sprite": { "column": 4, "row": 1 },
          "offset": { "x": 0, "y": -2 },
          "anchors": {
            "longContact": { "x": 48, "y": 10 }
          }
        }
      ]
    },
    "short": {
      "loop": true,
      "attachmentFrame": 4,
      "frames": [
        {
          "durationMs": 150,
          "sprite": { "column": 4, "row": 2 },
          "offset": { "x": 0, "y": -4 },
          "anchors": {
            "shortContact": { "x": 48, "y": 90 }
          }
        }
      ]
    }
  }
}
```

For brevity, each animation above shows one representative frame. The LONG and SHORT examples are the actual zero-based frame 4 contact poses. Read the bundled file for all eight frames and their exact timing.

### Required semantics

- `idle`, `long`, and `short` are the required animations.
- Each animation is an ordered, non-empty frame list and loops in this MVP.
- `version` is the character pack's semantic version, separate from the format's `schemaVersion` and engine compatibility.
- `durationMs` is a positive per-frame duration, which allows anticipation and impact poses to use different timing.
- `sprite.column` and `sprite.row` are zero-based grid coordinates inside the declared sheet.
- `offset` is an `(x, y)` pose translation in unscaled sprite-local pixels.
- `longContact` is the physical upper contact point used against the candle bottom.
- `shortContact` is the lowest hammer/tool contact point used against the runtime's body-top-derived SHORT socket.
- `attachmentFrame` is zero-based and must address a frame that supplies the relevant anchor. It identifies the moment of exact contact, not the number of frames to wait.

Per-frame anchors are important: the hammer head or lifting tool moves between poses. At frame `i`, the displayed anchor trajectory comes from that frame's anchor and offset. The character origin is resolved from the `attachmentFrame` so the designated contact pose lands exactly on the policy-adjusted target. The current runtime places the SHORT target 6 CSS pixels above the detected body top for visual clearance; do not bake that gap into a pack's physical `shortContact` anchor. See [Architecture and coordinates](ARCHITECTURE.md#per-frame-anchor-and-attachmentframe-math) for the equation.

All four bundled packs share these exact contact-frame sockets:

| Mode | Frame | Anchor | Offset | Effective local socket (`anchor + offset`) |
| --- | ---: | --- | --- | --- |
| LONG | `4` | `(48, 10)` | `(0, -2)` | `(48, 8)` |
| SHORT | `4` | `(48, 90)` | `(0, -4)` | `(48, 86)` |

The SHORT value `y: 90` is the geometric lower edge of the impact face, whose opaque source rows end at `y: 89`. Contact sockets are geometric points measured in sprite-local pixel units; they may describe the boundary between pixels rather than the center of a colored pixel.

## Create another character

1. Copy `public/characters/default/` to a new lowercase, URL-safe folder, for example `public/characters/robot/`.
2. Give the pack a unique `id`, human-readable `name`, and correct author/ownership metadata. Do not use a copyrighted character or sprite sheet without permission.
3. Replace `sprite.png` with a transparent PNG that matches the dimensions declared in `sprite`.
4. Keep every cell the same size. A production pack may use another supported grid, but all declared cells and image dimensions must agree.
5. Define non-empty `idle`, `long`, and `short` frame lists. Use shorter durations for fast motion and a slightly longer duration for readable contact/impact.
6. For every LONG pose that needs inspection, place `longContact` on the character/tool's upper contact pixel. For SHORT, place `shortContact` on the lowest hammer-head/tool contact pixel.
7. Set each action's zero-based `attachmentFrame` to its intended maximum contact/impact pose.
8. Preview with debug mode. At LONG contact, the marker must coincide with the target's bottom anchor; at SHORT impact, it must coincide with the clearance socket above the raw top anchor.
9. Test at every supported scale and after viewport resize. Confirm there is no interpolation, blur, missing frame, out-of-bounds anchor, or broken loop seam.
10. Add the new ID and fixed local path to `src/characters/catalog.ts`, then rebuild, reload the extension, and reload the test page. The selector supports one active pack at a time and intentionally does not accept arbitrary folder names from storage or page input.

To validate the canonical bundled definitions and regenerate their assets, run `npm run assets` (or `node scripts/generate-assets.mjs`). The generator deterministically creates all four sprites and the `16`, `32`, `48`, and `128` pixel extension icons using Node built-ins. It checks the `96 × 96` grid, exactly eight sequential-column frames per action, positive timing, anchors inside the frame coordinate range, and canonical contact coordinates. `npm run build` invokes it automatically and overwrites all generated bundled sprites/icons. It is not a generic importer, so directly editing a generated bundled PNG is temporary.

## Authoring LONG and SHORT

### LONG

Build a short, front-facing rhythm: anticipation, upward push, contact, bounce/recoil, reset. Keep the tool/hands near the vertical center axis. The `longContact` marker represents the physical point that meets the candle bottom. The frame named by `attachmentFrame` must be the strongest and clearest upward-contact pose.

### SHORT

Build a front-facing raise, squash/anticipation, centered downward strike, impact, recoil, reset. The `shortContact` marker belongs on the lowest point of the hammer head or equivalent tool. It must reach the body-top-derived clearance socket at `attachmentFrame`; avoid a side-view arc that makes the vertical relationship ambiguous.

Do not add fade-in, fade-out, crossfade, opacity interpolation, or a dissolve between frames. Create motion with discrete artwork, offsets, timing, squash/stretch, and follow-through.

## Validation checklist

A pack is invalid or unsafe to publish when any of these checks fail:

- JSON cannot be parsed, required metadata is missing, or the schema/engine version is unsupported.
- IDLE, LONG, or SHORT is missing or has no frames.
- A frame duration is non-positive or a sprite cell falls outside the declared grid.
- The declared image dimensions do not equal `columns × frameWidth` and `rows × frameHeight`.
- `attachmentFrame` is outside its animation or lacks the action's required contact anchor.
- An anchor is outside the inclusive geometric bounds `0 <= x <= frameWidth` / `0 <= y <= frameHeight`, or an offset/anchor is not finite. The upper bound represents the frame's far edge, not an addressable pixel index.
- The sprite is unavailable, is not a transparent local image, or its actual dimensions disagree with JSON.
- The pack contains executable code, remote URLs, path traversal, or assets the creator does not have rights to distribute.

The current runtime loader performs structural, version, path-safety, bounds, timing, and contact-frame validation, then verifies the loaded PNG's actual dimensions. Before external installation is enabled, formalize the same contract as JSON Schema and add a standalone `validate-character` command plus migration tests.
