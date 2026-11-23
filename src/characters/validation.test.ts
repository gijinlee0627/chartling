import defaultCharacterJson from "../../public/characters/default/character.json";
import { describe, expect, it } from "vitest";
import { loadCharacterPack } from "./loader";
import { parseCharacterDefinition, validateCharacterDefinition } from "./validation";

describe("character pack validation", () => {
  it("accepts the bundled schema-v2 character", () => {
    const result = validateCharacterDefinition(defaultCharacterJson);
    expect(result.ok).toBe(true);
    expect(parseCharacterDefinition(defaultCharacterJson).sprite.frameWidth).toBe(96);
  });

  it("reports precise paths for unsafe cells and anchors", () => {
    const invalid = structuredClone(defaultCharacterJson);
    invalid.animations.long.frames[4].sprite.column = 8;
    invalid.animations.short.frames[4].anchors.shortContact.x = 97;

    const result = validateCharacterDefinition(invalid);
    expect(result.ok).toBe(false);
    if (result.ok) return;

    expect(result.issues.map((entry) => entry.path)).toEqual(
      expect.arrayContaining([
        "animations.long.frames[4].sprite.column",
        "animations.short.frames[4].anchors.shortContact",
      ]),
    );
  });

  it("allows geometric edge anchors and rejects points beyond the frame", () => {
    const edge = structuredClone(defaultCharacterJson);
    edge.animations.long.frames[4].anchors.longContact.x = 96;
    expect(validateCharacterDefinition(edge).ok).toBe(true);

    const invalid = structuredClone(defaultCharacterJson);
    invalid.animations.long.frames[4].anchors.longContact.x = 97;

    const result = validateCharacterDefinition(invalid);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.issues.map((entry) => entry.path)).toContain(
      "animations.long.frames[4].anchors.longContact",
    );
  });

  it("loads relative packs through an extension URL and resolves the sprite beside JSON", async () => {
    const calls: string[] = [];
    const pack = await loadCharacterPack("characters/default", {
      runtime: {
        getURL: (path) => `chrome-extension://test-id/${path}`,
      },
      fetcher: async (input) => {
        calls.push(String(input));
        return new Response(JSON.stringify(defaultCharacterJson), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    expect(calls).toEqual([
      "chrome-extension://test-id/characters/default/character.json",
    ]);
    expect(pack.spriteUrl).toBe(
      "chrome-extension://test-id/characters/default/sprite.png",
    );
  });
});
