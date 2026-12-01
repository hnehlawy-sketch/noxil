import type { Page } from "playwright";

export async function installNativeEmbed(
  page: Page,
  host: { platform: "ios" | "macos" | "android"; formFactor: "phone" | "pad" | "desktop" },
): Promise<void> {
  await page.addInitScript((embed) => {
    Object.assign(window, { __NOXIL_NATIVE_EMBED__: embed });
  }, host);
}

// Mirror the native app's document-start flags and document-end chrome styling.
export async function installNativeWebChrome(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const nativeWindow = window as Window & {
      __NOXIL_NATIVE_WEB_CHROME__?: boolean;
      __NOXIL_NATIVE_HISTORY__?: { canGoBack: boolean; canGoForward: boolean };
    };
    nativeWindow["__NOXIL_NATIVE_WEB_CHROME__"] = true;
    nativeWindow["__NOXIL_NATIVE_HISTORY__"] = {
      canGoBack: false,
      canGoForward: false,
    };
    const stamp = () => {
      document.documentElement.classList.add("noxil-native-macos", "noxil-native-web-chrome");
      document.documentElement.style.setProperty("--noxil-native-titlebar-height", "40px");
      // The app also pads both desktop navigation surfaces past AppKit's
      // window controls (DashboardWindowController.installNativeChromeScript).
      const style = document.createElement("style");
      style.id = "noxil-native-macos-chrome";
      style.textContent = `@media (min-width: 700px) {
        html.noxil-native-macos .sidebar-shell,
        html.noxil-native-macos .settings-sidebar__header {
          padding-top: max(14px, var(--noxil-native-titlebar-height)) !important;
        }
      }`;
      (document.head ?? document.documentElement).appendChild(style);
    };
    if (document.documentElement) {
      stamp();
    } else {
      document.addEventListener("DOMContentLoaded", stamp);
    }
  });
}
