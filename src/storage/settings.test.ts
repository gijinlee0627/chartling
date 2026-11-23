import { afterEach, describe, expect, it, vi } from "vitest";
import { getCharacterPackEntry, isCharacterId } from "../characters";
import {
  CHARACTER_SCALE_MAX,
  CHARACTER_SCALE_MIN,
  defaultSettings,
  loadSettings,
  sanitizeSettings,
  saveSettings
} from "./settings";

function createMemoryStorage(initial: Record<string, string> = {}): Storage {
  const values = new Map(Object.entries(initial));
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value))
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("character settings", () => {
  it("accepts only catalog IDs and never derives a path from an unknown string", () => {
    expect(isCharacterId("default")).toBe(true);
    expect(isCharacterId("cat")).toBe(true);
    expect(isCharacterId("guinea-pig")).toBe(true);
    expect(isCharacterId("dog")).toBe(true);
    expect(isCharacterId("../remote-pack")).toBe(false);
    expect(getCharacterPackEntry("guinea-pig").path).toBe("characters/guinea-pig");
  });

  it("sanitizes an unknown stored character ID to default", () => {
    const settings = sanitizeSettings({
      ...defaultSettings(),
      characterId: "../../outside"
    });

    expect(settings.characterId).toBe("default");
  });

  it("accepts the 0.5× character scale and clamps values outside the supported range", () => {
    expect(sanitizeSettings({
      ...defaultSettings(),
      scale: CHARACTER_SCALE_MIN
    }).scale).toBe(0.5);
    expect(sanitizeSettings({
      ...defaultSettings(),
      scale: 0.25
    }).scale).toBe(CHARACTER_SCALE_MIN);
    expect(sanitizeSettings({
      ...defaultSettings(),
      scale: 4
    }).scale).toBe(CHARACTER_SCALE_MAX);
  });

  it("preserves v2 settings while adding the default character during migration", async () => {
    const previous = {
      ...defaultSettings(),
      characterId: undefined,
      mode: "short",
      freePosition: { x: 412, y: 287 },
      controllerPosition: { x: 33, y: 44 },
      scale: 2.25,
      speed: 1.4,
      attached: false
    };
    const storage = createMemoryStorage({
      "chartling.settings.v2": JSON.stringify(previous)
    });
    vi.stubGlobal("localStorage", storage);

    const migrated = await loadSettings();

    expect(migrated).toMatchObject({
      characterId: "default",
      mode: "short",
      freePosition: { x: 412, y: 287 },
      controllerPosition: { x: 33, y: 44 },
      scale: 2.25,
      speed: 1.4,
      attached: false
    });

    await saveSettings({ ...migrated, characterId: "dog" });
    expect(JSON.parse(storage.getItem("chartling.settings.v3") ?? "null")).toMatchObject({
      characterId: "dog",
      mode: "short",
      freePosition: { x: 412, y: 287 }
    });
  });

  it("migrates legacy v1 mode and positions safely", async () => {
    const storage = createMemoryStorage({
      "chartling.settings.v1": JSON.stringify({
        mode: "long",
        freePosition: { x: 150, y: 275 },
        controllerPosition: { x: 9, y: 12 },
        scale: 1.75,
        speed: 0.8
      })
    });
    vi.stubGlobal("localStorage", storage);

    await expect(loadSettings()).resolves.toMatchObject({
      characterId: "default",
      mode: "long",
      freePosition: { x: 150, y: 275 },
      controllerPosition: { x: 9, y: 12 },
      scale: 1.75,
      speed: 0.8,
      attached: true
    });
  });
});

describe("first-run defaults", () => {
  it("starts the pet at the smallest size", () => {
    expect(defaultSettings().scale).toBe(CHARACTER_SCALE_MIN);
  });
});
