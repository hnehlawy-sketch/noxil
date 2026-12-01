import rules from "./dock-panel.css?inline";

export const nativeDockPanelCss = `:is(noxil-terminal-panel, noxil-browser-panel, noxil-desktop-panel, noxil-link-reader-panel) {
${rules
  .replace(/:host(?:\(([^)]+)\))?/gu, "&$1")
  // Another panel can inject these shared rules after embedded-position overrides.
  .replace(/:is\(\.bp,\s*\.tp\)/gu, ":where(.bp, .tp)")}
}`;
