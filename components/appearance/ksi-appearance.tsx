"use client";

import { useSyncExternalStore } from "react";
import { FiSun, FiMoon, FiMonitor } from "react-icons/fi";
import { appearanceEvent, appearanceStorageKey, normalizeAppearance, type Appearance } from "@/lib/appearance";

function snapshot(): Appearance {
  return normalizeAppearance(document.documentElement.dataset.ksiAppearance);
}
function subscribe(fn: () => void) {
  window.addEventListener(appearanceEvent, fn);
  return () => window.removeEventListener(appearanceEvent, fn);
}
function choose(value: Appearance) {
  try { localStorage.setItem(appearanceStorageKey, value); } catch { /* works for this page even if storage is unavailable */ }
  document.documentElement.dataset.ksiAppearance = value;
  document.documentElement.dataset.ksiTheme = value === "system" ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : value;
  window.dispatchEvent(new Event(appearanceEvent));
}

export function KsiAppearance() {
  const preference = useSyncExternalStore(subscribe, snapshot, () => "light" as Appearance);
  const Icon = preference === "dark" ? FiMoon : preference === "system" ? FiMonitor : FiSun;
  return (
    <div className="ksi-appearance-bar">
      <label className="ksi-appearance-control">
        <Icon aria-hidden="true" />
        <span>Appearance</span>
        <select aria-label="Appearance" value={preference} onChange={(event) => choose(normalizeAppearance(event.target.value))}>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="system">System</option>
        </select>
      </label>
    </div>
  );
}
