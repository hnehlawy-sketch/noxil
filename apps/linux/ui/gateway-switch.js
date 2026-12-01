(config) => {
  if (window !== window.top || location.origin !== config.origin) return;
  const base = config.base?.replace(/\/$/, "") ?? "";
  if (base && location.pathname !== base && !location.pathname.startsWith(base + "/")) return;

  const invoke = window.__TAURI_INTERNALS__.invoke.bind(window.__TAURI_INTERNALS__);
  let token;
  let noticeVersion = 0;
  window.addEventListener("noxil:gateway-notice", () => { noticeVersion += 1; });
  const queued = [];
  const showError = (error) => {
    window.dispatchEvent(new CustomEvent("noxil:gateway-notice", {
      detail: { message: `Gateway action failed: ${String(error)}` },
    }));
  };
  const post = async (message) => {
    if (!token) {
      queued.push(message);
      return;
    }
    const requestToken = token;
    const requestNoticeVersion = noticeVersion;
    try {
      await invoke("gateway_request", { message, token: requestToken });
      // A successful native action may still report a credential-storage warning.
      if (requestToken === token && requestNoticeVersion === noticeVersion) {
        window.dispatchEvent(new Event("noxil:gateway-notice-clear"));
      }
    } catch (error) {
      if (requestToken === token) showError(error);
    }
  };
  window.__NOXIL_NATIVE_GATEWAYS__ = config.snapshot;
  window.addEventListener("noxil:native-gateways-changed", (event) => {
    window.__NOXIL_NATIVE_GATEWAYS__ = event.detail;
  });
  window.addEventListener("noxil:gateway-ready", (event) => {
    token = event.detail.token;
    window.__NOXIL_NATIVE_GATEWAYS__ = event.detail.snapshot;
    window.dispatchEvent(new CustomEvent("noxil:native-gateways-changed", {
      detail: event.detail.snapshot,
    }));
    for (const message of queued.splice(0)) void post(message);
  });
  window.webkit ??= {};
  window.webkit.messageHandlers ??= {};
  const handlers = window.webkit.messageHandlers;
  // Retain WebKit's weakly cached registry so our JavaScript adapter survives GC.
  Object.defineProperty(window, "__NOXIL_GATEWAY_HANDLERS__", { value: handlers, configurable: true });
  Object.defineProperty(handlers, "noxilGateways", {
    value: { postMessage: post }, configurable: true,
  });
}
