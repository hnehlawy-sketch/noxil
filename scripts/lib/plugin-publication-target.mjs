/** The source manifest owns publication eligibility, including bundled-only deferral. */
export function isPluginPublicationEnabled(packageJson, target) {
  return (
    packageJson.noxil?.build?.bundledDist !== true &&
    (target === "npm"
      ? packageJson.noxil?.release?.publishToNpm === true
      : packageJson.noxil?.release?.publishToNoxHub === true)
  );
}
