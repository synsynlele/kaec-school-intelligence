export type Appearance = "light" | "dark" | "system";
export const appearanceStorageKey = "ksi-appearance-v1";
export const appearanceEvent = "ksi:appearance-change";
export const normalizeAppearance = (value: unknown): Appearance =>
  value === "dark" || value === "system" ? value : "light";

// Executed before the app body renders, so the persisted theme applies before hydration.
// No school or account information is read or stored. Light remains the historic default.
export const appearanceBootstrap = `
(() => {
  const key = ${JSON.stringify(appearanceStorageKey)};
  const eventName = ${JSON.stringify(appearanceEvent)};
  const media = matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  const read = () => {
    try { return localStorage.getItem(key); } catch { return null; }
  };
  const update = (raw) => {
    const value = raw === "dark" || raw === "system" ? raw : "light";
    root.dataset.ksiAppearance = value;
    root.dataset.ksiTheme = value === "system" ? (media.matches ? "dark" : "light") : value;
    window.dispatchEvent(new Event(eventName));
  };
  update(read());
  const schemeChanged = () => { if (root.dataset.ksiAppearance === "system") update("system"); };
  if (media.addEventListener) media.addEventListener("change", schemeChanged);
  else if (media.addListener) media.addListener(schemeChanged);
  window.addEventListener("storage", (event) => {
    if (event.key === key || event.key === null) update(read());
  });
})();
`;
