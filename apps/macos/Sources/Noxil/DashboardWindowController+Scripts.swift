import Foundation
import NoxilKit
import WebKit

extension DashboardWindowController {
    static func installNativeChromeScript(into userContentController: WKUserContentController, url: URL) {
        // Deliberately no native fallback for pages that ignore this flag
        // (older gateway bundles, failure pages): they keep their own in-page
        // toggles plus back/forward gestures and the Cmd-[/] menu items.
        let capabilityScript = """
        window.__NOXIL_NATIVE_WEB_CHROME__ = true;
        window.__NOXIL_NATIVE_BROWSER_CUTOUTS__ = true;
        window.addEventListener('noxil:native-commands-state', () => {
          window.webkit.messageHandlers.noxilCommands.postMessage({type: 'commands-state'});
        });
        """
        userContentController.addUserScript(
            WKUserScript(
                source: ControlUIDocumentHost.scopedDashboardScript(capabilityScript, url: url),
                injectionTime: .atDocumentStart,
                forMainFrameOnly: true))
        // Narrow widths need no rules here: the Control UI's own
        // `html.noxil-native-macos` styles fold the titlebar clearance into
        // the drawer topbar row (layout.mobile.css); their body-qualified
        // !important selectors also outrank the rules older app builds inject.
        let css = """
        \(DashboardDeviceSymbolStyle.css())
        html.noxil-native-macos.noxil-native-web-chrome {
          --noxil-native-titlebar-height: \(DashboardWindowLayout.titlebarHeight)px;
        }
        @media (min-width: 700px) {
          /* Both desktop navigation surfaces must clear AppKit's window controls
             and drag regions or their first interactive row becomes unreachable. */
          html.noxil-native-macos .sidebar-shell,
          html.noxil-native-macos .settings-sidebar__header {
            padding-top: max(14px, var(--noxil-native-titlebar-height)) !important;
          }
        }
        """
        let script = """
        (() => {
          try {
            if (document.getElementById("noxil-native-macos-chrome")) return;
            const style = document.createElement("style");
            style.id = "noxil-native-macos-chrome";
            style.textContent = \(WebViewJavaScriptSupport.jsValue(css));
            document.documentElement.classList.add("noxil-native-macos", "noxil-native-web-chrome");
            document.head.appendChild(style);
            const root = document.documentElement;
            const publishBrowserColorScheme = () => {
              const colorScheme = root.dataset.themeMode;
              if (colorScheme === 'light' || colorScheme === 'dark') {
                window.webkit.messageHandlers.noxilBrowser
                  .postMessage({type: 'set-color-scheme', colorScheme}).catch(() => {});
              }
            };
            new MutationObserver(publishBrowserColorScheme)
              .observe(root, {attributes: true, attributeFilter: ['data-theme-mode']});
            publishBrowserColorScheme();
          } catch {}
        })();
        """
        userContentController.addUserScript(
            WKUserScript(
                source: ControlUIDocumentHost.scopedDashboardScript(script, url: url),
                injectionTime: .atDocumentEnd,
                forMainFrameOnly: true))
    }
}
