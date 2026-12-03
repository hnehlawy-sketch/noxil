import { Show, createSignal } from "solid-js";
import { registerBrowserAgentEnglish } from "../../i18n/locales/en-browser-agent.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { PaymentApprovals } from "../payments/payment-approvals.tsx";
import "./browser-agent.css";

registerEnglishCatalog(registerBrowserAgentEnglish);

type ComputerStatus = {
  configured?: boolean;
  available?: boolean;
  error?: string;
  computerUse?: { provider?: { id?: string; label?: string; generation?: string } };
};
type Snapshot = { format: "png" | "jpeg"; base64: string; capturedAtMs?: number };
type Phase = "checking" | "ready" | "not-configured" | "unavailable";

const newKey = () => `snap-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

function parseSnapshot(payload: unknown): Snapshot | null {
  let value = payload;
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  const o = value as Partial<Snapshot> | null;
  return o && typeof o.base64 === "string" && (o.format === "png" || o.format === "jpeg") ? (o as Snapshot) : null;
}

export function BrowserAgentPage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);

  const [phase, setPhase] = createSignal<Phase>("checking");
  const [status, setStatus] = createSignal<ComputerStatus | null>(null);
  const [shot, setShot] = createSignal<Snapshot | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [stale, setStale] = createSignal(false);
  let loaded = false;

  const request = async <T,>(method: string, params: Record<string, unknown> = {}, options?: { timeoutMs: number | null }) => {
    const client = snapshot().client;
    if (!client) throw new Error("offline");
    return (await client.request(method, params, options)) as T;
  };

  const check = async () => {
    setPhase("checking");
    setError("");
    setStale(false);
    if (!connected()) {
      setPhase("unavailable");
      return;
    }
    try {
      const s = await request<ComputerStatus>("computer.status", { probe: true });
      setStatus(s);
      setPhase(s.available && s.computerUse?.provider?.generation ? "ready" : s.configured ? "unavailable" : "not-configured");
    } catch (err) {
      setError(t("browserAgent.error", { error: formatUiError(err) }));
      setPhase("unavailable");
    }
  };
  const ref = (_el: HTMLElement) => {
    if (!loaded) {
      loaded = true;
      void check();
    }
  };

  const takeSnapshot = async () => {
    const generation = status()?.computerUse?.provider?.generation;
    if (!generation) return;
    setBusy(true);
    setError("");
    setStale(false);
    try {
      const res = await request<{ payload?: unknown }>(
        "computer.invoke",
        { command: "screen.snapshot", params: { format: "jpeg", maxWidth: 1280 }, generation, idempotencyKey: newKey() },
        { timeoutMs: 60_000 },
      );
      const parsed = parseSnapshot(res?.payload);
      if (!parsed) throw new Error("empty snapshot");
      setShot(parsed);
    } catch (err) {
      const text = formatUiError(err);
      if (text.includes("COMPUTER_STALE_OBSERVATION")) setStale(true);
      else setError(t("browserAgent.failed", { error: text }));
    } finally {
      setBusy(false);
    }
  };

  const stateText = () =>
    phase() === "checking"
      ? t("browserAgent.checking")
      : phase() === "ready"
        ? t("browserAgent.ready")
        : phase() === "not-configured"
          ? t("browserAgent.notConfigured")
          : t("browserAgent.unavailable");

  return (
    <noxil-browser-agent-page ref={ref}>
      <div class="ba-wrap">
        <header class="ba-head">
          <h1>{t("browserAgent.title")}</h1>
          <p>{t("browserAgent.intro")}</p>
        </header>
        <PaymentApprovals />
        <div class="ba-pay" role="note">{t("browserAgent.payNote")}</div>
        <div class="ba-grid">
          <section class="ba-card">
            <h2>{t("browserAgent.screen")}</h2>
            <div class="ba-view">
              <Show when={shot()} fallback={<span>{t("browserAgent.idle")}</span>}>
                <img alt={t("browserAgent.alt")} src={`data:image/${shot()!.format};base64,${shot()!.base64}`} />
              </Show>
            </div>
            <Show when={shot()?.capturedAtMs}>
              <p class="ba-sub">{t("browserAgent.captured", { time: new Date(shot()!.capturedAtMs!).toLocaleTimeString() })}</p>
            </Show>
            <Show when={stale()}>
              <p class="ba-error" role="alert">{t("browserAgent.stale")}</p>
            </Show>
            <Show when={error()}>
              <p class="ba-error" role="alert">{error()}</p>
            </Show>
            <button class="ba-btn ba-btn--primary" type="button" disabled={phase() !== "ready" || busy()} onClick={() => void takeSnapshot()}>
              {busy() ? t("browserAgent.snapshotting") : t("browserAgent.snapshot")}
            </button>
          </section>
          <section class="ba-card">
            <h2>{t("browserAgent.status")}</h2>
            <div class={{ "ba-state": true, "ba-state--ok": phase() === "ready", "ba-state--bad": phase() === "unavailable" }}>{stateText()}</div>
            <Show when={phase() === "not-configured"}>
              <p class="ba-sub">{t("browserAgent.notConfiguredBody")}</p>
            </Show>
            <Show when={status()?.computerUse?.provider?.label}>
              <p class="ba-sub">{t("browserAgent.provider", { name: status()!.computerUse!.provider!.label! })}</p>
            </Show>
            <button class="ba-btn" type="button" disabled={phase() === "checking"} onClick={() => void check()}>
              {t("browserAgent.recheck")}
            </button>
          </section>
        </div>
      </div>
    </noxil-browser-agent-page>
  );
}
