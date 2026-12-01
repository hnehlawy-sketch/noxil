import rules from "./panel-tab-strip.css?inline";

const animation = `@keyframes tabstrip-pulse {
  50% {
    opacity: 0.35;
  }
}`;

export const nativePanelTabStripCss = `:is(noxil-terminal-panel, noxil-browser-panel, noxil-desktop-panel, noxil-link-reader-panel) {
${rules}
}\n${animation}`;
