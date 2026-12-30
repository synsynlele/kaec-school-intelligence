import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { appearanceBootstrap, appearanceStorageKey, normalizeAppearance } from "../lib/appearance";

let chosen: string | null = null;
let shouldThrow = false;
let dark = true;
const events: Record<string, (e: { key: string | null }) => void> = {};
let onMedia: () => void;
const dataset: Record<string, string> = {};
vm.runInNewContext(appearanceBootstrap, {
  matchMedia: () => ({ get matches() { return dark; }, addEventListener: (_: string, fn: () => void) => { onMedia = fn; } }),
  document: { documentElement: { dataset } },
  window: { dispatchEvent() {}, addEventListener(name: string, fn: (e: {key: string | null}) => void) { events[name] = fn; } },
  Event: class {},
  localStorage: { getItem(key: string) { assert.equal(key, appearanceStorageKey); if (shouldThrow) throw Error("blocked"); return chosen; } },
});
assert.equal(dataset.ksiTheme, "light", "Preserve default even where OS is dark");
function storage(value: string | null) { chosen = value; events.storage({ key: appearanceStorageKey }); }
storage("dark"); assert.equal(dataset.ksiTheme, "dark");
dark = false; onMedia!(); assert.equal(dataset.ksiTheme, "dark", "Manual preference overrides OS");
storage("system"); assert.equal(dataset.ksiTheme, "light");
dark = true; onMedia!(); assert.equal(dataset.ksiTheme, "dark");
storage("light"); assert.equal(dataset.ksiTheme, "light");
storage("unknown"); assert.equal(dataset.ksiTheme, "light");
shouldThrow = true; storage("dark"); assert.equal(dataset.ksiTheme, "light");
assert.equal(normalizeAppearance("system"), "system");
assert.equal(normalizeAppearance("dark"), "dark");
assert.equal(normalizeAppearance(null), "light");
const css = readFileSync("app/appearance.css", "utf8");
assert.ok(css.includes("@media screen"));
assert.ok(css.includes("@media print { .ksi-appearance-control"));
assert.ok(css.includes("body:has(.ksi-desktop-nav, .ksi-appearance-account, .ksi-appearance-public) > .ksi-appearance-fallback"));
const layout = readFileSync("app/layout.tsx", "utf8");
assert.ok(!layout.includes("<KsiAppearance />"), "No global top bar");
assert.ok(layout.indexOf("<KsiAppearanceFallback />") > layout.indexOf("<KsiSchoolShell>{children}</KsiSchoolShell>"));
const nav = readFileSync("components/navigation/ksi-app-nav.tsx", "utf8");
assert.ok(nav.includes("ksi-appearance-menu-desktop") && nav.includes("ksi-appearance-menu-mobile"));
assert.ok(readFileSync("components/student/learning-portal-header.tsx", "utf8").includes("<KsiAppearanceAccountSettings />"));
assert.ok(css.includes(".ksi-portal-school-logo { background: #fff; }"));
console.log("Appearance boot, persistence restore, system preference, invalid values, print and school logo contracts passed.");
