"use client";

import { useSyncExternalStore } from "react";
import { FiSun, FiMoon, FiMonitor, FiSettings } from "react-icons/fi";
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
    <label className="ksi-appearance-control">
        <Icon aria-hidden="true" />
        <span>Appearance</span>
        <select aria-label="Appearance" value={preference} onChange={(event) => choose(normalizeAppearance(event.target.value))}>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
          <option value="system">System</option>
        </select>
    </label>
  );
}

// A compact secondary menu in parent and learner portals; closed by default.
export function KsiAppearanceAccountSettings() {
  return (
    <details className="ksi-appearance-account">
      <summary><FiSettings aria-hidden="true" /> Settings</summary>
      <div className="ksi-appearance-account-panel"><KsiAppearance /></div>
    </details>
  );
}

// Rare routes without their own navigation or public footer still have access
// to the setting, without adding a band above content.
export function KsiAppearanceFallback() {
  return <footer className="ksi-appearance-fallback"><KsiAppearance /></footer>;
}
