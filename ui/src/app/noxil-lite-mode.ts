// Weak-device switch for the Noxil motion layer. A user override in localStorage
// ("noxil.lite" = "1" or "0") wins; otherwise low core count or memory enables it.
export function applyNoxilLiteMode(): void {
  try {
    const stored = localStorage.getItem("noxil.lite");
    const nav = navigator as Navigator & { deviceMemory?: number };
    const weak =
      (nav.hardwareConcurrency ?? 8) <= 2 || (nav.deviceMemory !== undefined && nav.deviceMemory <= 2);
    const lite = stored === "1" || (stored !== "0" && weak);
    document.documentElement.toggleAttribute("data-noxil-lite", lite);
  } catch {
    // Storage can be blocked; keep the default (full motion).
  }
}
