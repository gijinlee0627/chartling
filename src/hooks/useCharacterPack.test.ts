import defaultCharacterJson from "../../public/characters/default/character.json";
import { describe, expect, it } from "vitest";
import { parseCharacterDefinition, type CharacterId } from "../characters";
import type { LoadedCharacterAssets } from "./useCharacterPack";
import {
  LatestCharacterLoadGuard,
  resolveCharacterPackSelection
} from "./useCharacterPack";

const definition = parseCharacterDefinition(defaultCharacterJson);

function fakeAssets(id: CharacterId): LoadedCharacterAssets {
  return {
    pack: {
      definition: { ...definition, id, name: id },
      definitionUrl: `chrome-extension://test/characters/${id}/character.json`,
      spriteUrl: `chrome-extension://test/characters/${id}/sprite.png`
    },
    spriteImage: {
      width: definition.sprite.imageWidth,
      height: definition.sprite.imageHeight,
      close: () => undefined
    } as ImageBitmap
  };
}

describe("character pack selection", () => {
  it.each([
    "HTTP 404",
    "invalid character definition",
    "PNG decode failed",
    "sprite dimension mismatch"
  ])("falls back to default after %s", async (failure) => {
    const calls: CharacterId[] = [];
    const controller = new AbortController();
    const result = await resolveCharacterPackSelection(
      "cat",
      controller.signal,
      async (id) => {
        calls.push(id);
        if (id === "cat") throw new Error(failure);
        return fakeAssets(id);
      }
    );

    expect(calls).toEqual(["cat", "default"]);
    expect(result.loadedCharacterId).toBe("default");
    expect(result.fallbackError).toContain("Showing Pip instead");
    expect(result.fallbackError).toContain(failure);
  });

  it("reports failure when both the selected and default packs fail", async () => {
    const controller = new AbortController();
    await expect(resolveCharacterPackSelection(
      "dog",
      controller.signal,
      async (id) => {
        throw new Error(`${id} unavailable`);
      }
    )).rejects.toThrow("Dog and the Pip fallback could not be loaded");
  });

  it("allows only the newest rapid selection to commit", async () => {
    const guard = new LatestCharacterLoadGuard();
    const committed: CharacterId[] = [];
    const pending = new Map<CharacterId, () => void>();

    const select = (id: CharacterId) => {
      const request = guard.begin();
      return new Promise<void>((resolve) => pending.set(id, resolve)).then(() => {
        if (guard.isLatest(request)) committed.push(id);
      });
    };

    const first = select("cat");
    const second = select("guinea-pig");
    const third = select("dog");
    pending.get("guinea-pig")?.();
    pending.get("cat")?.();
    await Promise.all([first, second]);
    expect(committed).toEqual([]);

    pending.get("dog")?.();
    await third;
    expect(committed).toEqual(["dog"]);
  });
});
