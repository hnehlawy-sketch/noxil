const NOXIL_NATIVE_PLUGIN_PACKAGES = new Set([
  "@noxil/acpx",
  "@noxil/cloudflare",
  "@noxil/diffs",
  "@noxil/feishu",
]);

/**
 * @param {string} packageName
 * @returns {"" | "code-plugin"}
 */
export function resolveNoxilNoxHubPackageFamily(packageName) {
  return NOXIL_NATIVE_PLUGIN_PACKAGES.has(packageName) ? "code-plugin" : "";
}
