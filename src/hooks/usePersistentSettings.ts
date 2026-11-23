import { useCallback, useEffect, useRef, useState } from "react";
import {
  defaultSettings,
  loadSettings,
  saveSettings,
  type CompanionSettings
} from "../storage/settings";

export type SettingsPatch = Partial<CompanionSettings> | ((current: CompanionSettings) => CompanionSettings);

export interface PersistentSettingsState {
  settings: CompanionSettings;
  hydrated: boolean;
  updateSettings: (patch: SettingsPatch) => void;
}

export function usePersistentSettings(): PersistentSettingsState {
  const [settings, setSettings] = useState<CompanionSettings>(defaultSettings);
  const [hydrated, setHydrated] = useState(false);
  const latest = useRef(settings);

  useEffect(() => {
    let cancelled = false;

    void loadSettings().then((stored) => {
      if (cancelled) return;
      latest.current = stored;
      setSettings(stored);
      setHydrated(true);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    latest.current = settings;
    if (!hydrated) return;

    const timeout = window.setTimeout(() => {
      void saveSettings(latest.current);
    }, 140);

    return () => window.clearTimeout(timeout);
  }, [hydrated, settings]);

  useEffect(() => {
    const flush = () => {
      if (hydrated) void saveSettings(latest.current);
    };

    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [hydrated]);

  const updateSettings = useCallback((patch: SettingsPatch) => {
    setSettings((current) => {
      const next = typeof patch === "function" ? patch(current) : { ...current, ...patch };
      latest.current = next;
      return next;
    });
  }, []);

  return { settings, hydrated, updateSettings };
}
