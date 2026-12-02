import { For, Show, createSignal } from "solid-js";
import { Icon } from "../../components/solid/icon.tsx";
import { ProviderBrandIcon } from "../../components/solid/provider-icon.tsx";
import { registerMeteringEnglish } from "../../i18n/locales/en-metering.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { AI_PROVIDERS } from "../connectors/catalog.ts";
import "./metering.css";

registerEnglishCatalog(registerMeteringEnglish);

type Counter = {
  providerId: string;
  model: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
  pricedRequests: number;
  unpricedRequests: number;
};
type ModelPrice = { providerId: string; modelPrefix: string; inputPer1M: number; outputPer1M: number };
type Totals = { requests: number; inputTokens: number; outputTokens: number; costUsd: number | null };

const LOCAL = new Set(AI_PROVIDERS.filter((p) => p.kind === "local").map((p) => p.id));

const compact = (n: number) =>
  new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);

// No false precision: tiny costs read "< $0.01", the rest round to cents.
const money = (usd: number) =>
  usd > 0 && usd < 0.01
    ? "< $0.01"
    : new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(usd);

export function MeteringPage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);

  const [rows, setRows] = createSignal<Counter[]>([]);
  const [totals, setTotals] = createSignal<Totals | null>(null);
  const [tableDate, setTableDate] = createSignal("");
  const [prices, setPrices] = createSignal<ModelPrice[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [editing, setEditing] = createSignal<string | null>(null);
  const [priceIn, setPriceIn] = createSignal("");
  const [priceOut, setPriceOut] = createSignal("");
  let loaded = false;

  const request = async <T,>(method: string, params: Record<string, unknown> = {}) => {
    const client = snapshot().client;
    if (!client) throw new Error("offline");
    return (await client.request(method, params)) as T;
  };

  const load = async () => {
    if (!connected()) return;
    setLoading(true);
    try {
      const [c, p] = await Promise.all([
        request<{ counters?: Counter[] | Record<string, Counter>; totals?: Totals } | null>("noxil.usage.counters"),
        request<{ tableDate?: string; defaults?: ModelPrice[]; overrides?: ModelPrice[] } | null>("noxil.usage.prices"),
      ]);
      const list = Array.isArray(c?.counters) ? c.counters : Object.values(c?.counters ?? {});
      setRows(list);
      setTotals(c?.totals ?? null);
      setTableDate(p?.tableDate ?? "");
      setPrices([...(p?.defaults ?? []), ...(p?.overrides ?? [])]);
      setError("");
    } catch (e) {
      setError(t("metering.error", { error: formatUiError(e) }));
    } finally {
      setLoading(false);
    }
  };

  const ref = (_el: HTMLElement) => {
    if (!loaded) {
      loaded = true;
      void load();
    }
  };

  const rowKey = (r: Counter) => `${r.providerId}:${r.model}`;
  const label = (id: string) => AI_PROVIDERS.find((p) => p.id === id)?.label ?? id;

  const costCell = (r: Counter) => {
    if (LOCAL.has(r.providerId)) return t("metering.free");
    if (r.costUsd === null || r.pricedRequests === 0) return t("metering.noPrice");
    return money(r.costUsd);
  };

  const openEdit = (r: Counter) => {
    // Overrides come last and win; among matches the longest model prefix wins.
    const hit = prices()
      .filter((x) => x.providerId === r.providerId && r.model.startsWith(x.modelPrefix))
      .reduce<ModelPrice | null>((best, x) => (!best || x.modelPrefix.length >= best.modelPrefix.length ? x : best), null);
    setPriceIn(hit ? String(hit.inputPer1M) : "");
    setPriceOut(hit ? String(hit.outputPer1M) : "");
    setEditing(editing() === rowKey(r) ? null : rowKey(r));
  };

  const savePrice = async (r: Counter) => {
    const inp = Number(priceIn());
    const out = Number(priceOut());
    if (!Number.isFinite(inp) || !Number.isFinite(out) || inp < 0 || out < 0 || priceIn() === "" || priceOut() === "") return;
    try {
      await request("noxil.usage.setPrice", { providerId: r.providerId, modelPrefix: r.model, inputPer1M: inp, outputPer1M: out });
      setEditing(null);
      setNotice(t("metering.priceSaved"));
      setError("");
    } catch (e) {
      setError(t("metering.error", { error: formatUiError(e) }));
    }
  };

  const reset = async () => {
    if (!window.confirm(t("metering.resetConfirm"))) return;
    try {
      await request("noxil.usage.reset");
      setNotice(t("metering.resetDone"));
      await load();
    } catch (e) {
      setError(t("metering.error", { error: formatUiError(e) }));
    }
  };

  const maxCost = () => Math.max(0.0001, ...rows().map((r) => r.costUsd ?? 0));
  const unpriced = () => rows().reduce((n, r) => n + (LOCAL.has(r.providerId) ? 0 : r.unpricedRequests), 0);

  return (
    <noxil-metering-page ref={ref}>
      <div class="mt-wrap">
        <header class="mt-head">
          <div>
            <h1>{t("metering.title")}</h1>
            <p>{t("metering.intro")}</p>
          </div>
          <div class="mt-actions">
            <button class="mt-btn" onClick={() => void load()} disabled={loading()}>
              <Icon name="refresh" />
              {t("metering.refresh")}
            </button>
            <button class="mt-btn mt-btn--danger" onClick={() => void reset()} disabled={rows().length === 0}>
              <Icon name="trash" />
              {t("metering.reset")}
            </button>
          </div>
        </header>
        <Show when={!connected()}>
          <p class="mt-note">{t("metering.offline")}</p>
        </Show>
        <Show when={error()}>
          <p class="mt-error" role="alert">{error()}</p>
        </Show>
        <Show when={notice()}>
          <p class="mt-ok" role="status">{notice()}</p>
        </Show>

        <Show when={totals()}>
          {(tt) => (
            <section class="mt-stats">
              <div class="mt-stat"><span>{t("metering.requests")}</span><b>{compact(tt().requests)}</b></div>
              <div class="mt-stat"><span>{t("metering.inputTokens")}</span><b>{compact(tt().inputTokens)}</b></div>
              <div class="mt-stat"><span>{t("metering.outputTokens")}</span><b>{compact(tt().outputTokens)}</b></div>
              <div class="mt-stat mt-stat--cost">
                <span>{t("metering.cost")} <i class="mt-approx">{t("metering.approx")}</i></span>
                <b>{tt().costUsd === null ? t("metering.noPrice") : tt().costUsd === 0 ? t("metering.free") : `≈ ${money(tt().costUsd as number)}`}</b>
                <Show when={unpriced() > 0}>
                  <small>{t("metering.partlyPriced", { count: String(unpriced()) })}</small>
                </Show>
              </div>
            </section>
          )}
        </Show>

        <Show when={rows().length === 0 && connected() && !loading()}>
          <p class="mt-empty">{t("metering.empty")}</p>
        </Show>

        <Show when={rows().length > 0}>
          <section class="mt-table" role="table">
            <div class="mt-row mt-row--head" role="row">
              <span>{t("metering.provider")}</span>
              <span>{t("metering.model")}</span>
              <span class="mt-num">{t("metering.requests")}</span>
              <span class="mt-num">{t("metering.inputTokens")}</span>
              <span class="mt-num">{t("metering.outputTokens")}</span>
              <span class="mt-num">{t("metering.cost")}</span>
              <span />
            </div>
            <For each={rows()}>
              {(r) => (
                <>
                  <div class="mt-row" role="row">
                    <span class="mt-prov">
                      <span class="mt-logo"><ProviderBrandIcon provider={r.providerId} /></span>
                      {label(r.providerId)}
                    </span>
                    <span class="mt-model">{r.model}</span>
                    <span class="mt-num">{compact(r.requests)}</span>
                    <span class="mt-num">{compact(r.inputTokens)}</span>
                    <span class="mt-num">{compact(r.outputTokens)}</span>
                    <span class="mt-num mt-costcell">
                      <span>{costCell(r)}</span>
                      <i class="mt-bar" style={{ "--w": `${Math.round(((r.costUsd ?? 0) / maxCost()) * 100)}%` }} />
                    </span>
                    <span class="mt-edit">
                      <Show when={!LOCAL.has(r.providerId)}>
                        <button class="mt-link" onClick={() => openEdit(r)} aria-expanded={editing() === rowKey(r) ? "true" : "false"}>
                          {t("metering.editPrice")}
                        </button>
                      </Show>
                    </span>
                  </div>
                  <Show when={editing() === rowKey(r)}>
                    <form
                      class="mt-price"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void savePrice(r);
                      }}
                    >
                      <b>{t("metering.priceTitle")}</b>
                      <label>
                        {t("metering.priceIn")}
                        <input type="number" min="0" step="any" inputmode="decimal" value={priceIn()} onInput={(e) => setPriceIn(e.currentTarget.value)} />
                      </label>
                      <label>
                        {t("metering.priceOut")}
                        <input type="number" min="0" step="any" inputmode="decimal" value={priceOut()} onInput={(e) => setPriceOut(e.currentTarget.value)} />
                      </label>
                      <button class="mt-btn mt-btn--primary" type="submit" disabled={priceIn() === "" || priceOut() === ""}>{t("metering.savePrice")}</button>
                      <button class="mt-btn" type="button" onClick={() => setEditing(null)}>{t("metering.cancel")}</button>
                    </form>
                  </Show>
                </>
              )}
            </For>
          </section>
        </Show>

        <p class="mt-note">{t("metering.note")}</p>
        <Show when={tableDate()}>
          <p class="mt-note">{t("metering.pricesDate", { date: tableDate() })}</p>
        </Show>
      </div>
    </noxil-metering-page>
  );
}
