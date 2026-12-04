import { Show, createSignal } from "solid-js";
import { Icon } from "../../components/solid/icon.tsx";
import { registerOverviewEnglish } from "../../i18n/locales/en-overview.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { NoticesBanner } from "../notices/notices-banner.tsx";
import { PaymentApprovals } from "../payments/payment-approvals.tsx";
import "./overview.css";

registerEnglishCatalog(registerOverviewEnglish);

type Totals = { requests?: number; inputTokens?: number; outputTokens?: number; costUsd?: number | null; providers?: number };
type SystemInfo = {
  nodeVersion?: string;
  uptimeMs?: number;
  memoryTotalBytes?: number;
  memoryFreeBytes?: number;
  diskTotalBytes?: number;
  diskAvailableBytes?: number;
};
type Phase = "loading" | "ready" | "down";

const num = (n: number) => new Intl.NumberFormat().format(n);
const bytes = (n?: number) => {
  if (typeof n !== "number") return "";
  const gb = n / 1024 ** 3;
  return gb >= 100 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`;
};
const uptime = (ms?: number) => {
  if (typeof ms !== "number") return "";
  const m = Math.floor(ms / 60000);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h` : `${Math.floor(h / 24)} d`;
};

export function OverviewPage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);

  const [phase, setPhase] = createSignal<Phase>("loading");
  const [totals, setTotals] = createSignal<Totals | null>(null);
  const [sys, setSys] = createSignal<SystemInfo | null>(null);
  const [error, setError] = createSignal("");
  let loaded = false;

  const request = async <T,>(method: string, params: Record<string, unknown> = {}) => {
    const client = snapshot().client;
    if (!client) throw new Error("offline");
    return (await client.request(method, params)) as T;
  };

  const load = async () => {
    if (!connected()) {
      setPhase("down");
      return;
    }
    setPhase((p) => (p === "ready" ? p : "loading"));
    try {
      // Gateway health decides up/down. Each KPI source is optional: a failed one shows "-" rather than a made-up value.
      await request("health");
      const [c, s] = await Promise.all([
        request<{ totals?: Totals } | null>("noxil.usage.counters").catch(() => null),
        request<SystemInfo | null>("system.info").catch(() => null),
      ]);
      setTotals(c?.totals ?? null);
      setSys(s);
      setError("");
      setPhase("ready");
    } catch (err) {
      setError(t("overviewPage.error", { error: formatUiError(err) }));
      setPhase("down");
    }
  };
  const ref = (_el: HTMLElement) => {
    if (!loaded) {
      loaded = true;
      queueMicrotask(() => void load());
    }
  };

  const tokens = () => (totals() ? (totals()!.inputTokens ?? 0) + (totals()!.outputTokens ?? 0) : null);
  const costText = () => {
    const c = totals()?.costUsd;
    if (c === null || c === undefined) return totals() ? t("overviewPage.costNone") : "-";
    return c === 0 ? t("overviewPage.free") : `$${c.toFixed(c < 1 ? 4 : 2)}`;
  };
  const down = () => phase() === "down";
  const loading = () => phase() === "loading";

  const kpi = (label: string, value: () => string, sub?: () => string) => (
    <div class={{ "ov-card": true, "ov-dim": down() }}>
      <h2>{label}</h2>
      <Show when={!loading()} fallback={<div class="ov-skel" aria-hidden="true" />}>
        <div class="ov-num">{down() ? "-" : value()}</div>
        <Show when={sub && !down() && sub()}>
          <div class="ov-sub">{sub!()}</div>
        </Show>
      </Show>
    </div>
  );

  return (
    <noxil-overview-page ref={ref}>
      <div class="ov-wrap">
        <header class="ov-head">
          <div>
            <h1>{t("overviewPage.title")}</h1>
            <p>{t("overviewPage.intro")}</p>
          </div>
          <button class="ov-btn" type="button" onClick={() => void load()} disabled={loading()}>
            <Icon name="refresh" />
            {t("overviewPage.refresh")}
          </button>
        </header>
        <NoticesBanner />
        <PaymentApprovals />
        <Show when={down()}>
          <div class="ov-banner" role="alert">
            <span>
              {t("overviewPage.gatewayDownBody")}
              <Show when={error()}> {error()}</Show>
            </span>
            <button class="ov-btn" type="button" onClick={() => void load()}>
              {t("overviewPage.retry")}
            </button>
          </div>
        </Show>
        <div class="ov-kpis">
          <div class={{ "ov-card": true, "ov-card--ok": phase() === "ready", "ov-card--danger": down() }}>
            <h2>{t("overviewPage.gateway")}</h2>
            <Show when={!loading()} fallback={<div class="ov-skel" aria-hidden="true" />}>
              <div class="ov-num">{down() ? t("overviewPage.gatewayDown") : t("overviewPage.gatewayUp")}</div>
              <Show when={!down() && sys()?.uptimeMs !== undefined}>
                <div class="ov-sub">{t("overviewPage.uptime", { value: uptime(sys()?.uptimeMs) })}</div>
              </Show>
            </Show>
          </div>
          {kpi(t("overviewPage.requests"), () => (totals() ? num(totals()!.requests ?? 0) : "-"), () =>
            typeof totals()?.providers === "number" ? t("overviewPage.providers", { count: String(totals()!.providers!) }) : "",
          )}
          {kpi(t("overviewPage.tokens"), () => (tokens() === null ? "-" : num(tokens()!)))}
          {kpi(t("overviewPage.cost"), costText)}
        </div>
        <div class="ov-two">
          <section class={{ "ov-card": true, "ov-dim": down() }}>
            <h2>{t("overviewPage.activity")}</h2>
            <Show
              when={!loading()}
              fallback={<div class="ov-skel" aria-hidden="true" />}
            >
              <Show
                when={!down() && (totals()?.requests ?? 0) > 0}
                fallback={
                  <div class="ov-empty">
                    <b>{t("overviewPage.activityEmpty")}</b>
                    <span class="ov-sub">{t("overviewPage.activityEmptyHint")}</span>
                  </div>
                }
              >
                <p class="ov-sub">{t("overviewPage.activityTotals", { requests: num(totals()?.requests ?? 0), tokens: num(tokens() ?? 0) })}</p>
              </Show>
            </Show>
          </section>
          <section class={{ "ov-card": true, "ov-dim": down() }}>
            <h2>{t("overviewPage.system")}</h2>
            <Show when={!loading()} fallback={<div class="ov-skel" aria-hidden="true" />}>
              <Show when={!down() && sys()}>
                <Show when={sys()?.nodeVersion}><div class="ov-sub">{t("overviewPage.version", { version: sys()!.nodeVersion! })}</div></Show>
                <Show when={sys()?.memoryTotalBytes}><div class="ov-sub">{t("overviewPage.memory", { free: bytes(sys()?.memoryFreeBytes), total: bytes(sys()?.memoryTotalBytes) })}</div></Show>
                <Show when={sys()?.diskTotalBytes}><div class="ov-sub">{t("overviewPage.disk", { free: bytes(sys()?.diskAvailableBytes), total: bytes(sys()?.diskTotalBytes) })}</div></Show>
              </Show>
            </Show>
          </section>
        </div>
      </div>
    </noxil-overview-page>
  );
}
