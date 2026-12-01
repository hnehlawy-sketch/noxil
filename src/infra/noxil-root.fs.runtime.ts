// Noxil root resolution imports fs through this facade so tests can replace
// filesystem behavior without mocking node:fs globally.
export { default as noxilRootFsSync } from "node:fs"; // Sanctioned domain alias.
export { default as noxilRootFs } from "node:fs/promises"; // Sanctioned domain alias.
