import { webKitHostWindow, type WebKitHostMessages } from "./native-webkit-bridge.ts";

export type NativeNavState = Omit<WebKitHostMessages["noxilNav"], "type">;

export function postNativeNavState(state: NativeNavState): void {
  webKitHostWindow()?.webkit?.messageHandlers?.noxilNav?.postMessage({
    type: "nav-state",
    ...state,
  });
}
