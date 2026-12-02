import { For, Show, createSignal } from "solid-js";
import { Icon } from "../../components/solid/icon.tsx";
import { registerModelStoreEnglish } from "../../i18n/locales/en-model-store.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import "./model-store.css";

registerEnglishCatalog(registerModelStoreEnglish);

type Verdict = "runs-well" | "runs-tight" | "too-big" | "unknown-hardware";
type Entry = {
  id: string;
  name: string;
  capability: string;
  format: string;
  engine: string;
  params?: string;
  quantization?: string;
  sizeBytes: number;
  curated?: boolean;
  installed?: boolean;
  fit: { verdict: Verdict; score: number; reason: string };
};
type Hardware = { cpu?: { model?: string; cores?: number }; ramBytes?: number; gpus?: { name: string; vramBytes?: number; driver?: string }[]; backends?: string[] };
type Engine = { running?: boolean; healthy?: boolean; modelPath?: string };

const FILTERS = ["all", "text", "image", "video", "audio"] as const;

const gb = (n?: number) => {
  if (!n) return "0 GB";
  const v = n / 1024 ** 3;
  return `${v >= 10 ? Math.round(v) : v.toFixed(1)} GB`;
};

export function ModelStorePage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);

  const [filter, setFilter] = createSignal<(typeof FILTERS)[number]>("all");
  const [models, setModels] = createSignal<Entry[]>([]);
  const [hw, setHw] = createSignal<Hardware | null>(null);
  const [engine, setEngine] = createSignal<Engine | null>(null);
  const [busy, setBusy] = createSignal("");
  const [error, setError] = createSignal("");
  const [loading, setLoading] = createSignal(false);
  let loaded = false;

  const request = async <T,>(method: string, params: Record<string, unknown> = {}, options?: { timeoutMs: number | null }) => {
    const client = snapshot().client;
    if (!client) throw new Error("offline");
    return (await client.request(method, params, options)) as T;
  };

  const load = async () => {
    if (!connected()) return;
    setLoading(true);
    try {
      const [c, e] = await Promise.all([
        request<{ models?: Entry[]; hardware?: Hardware } | null>("noxil.models.catalog"),
        request<{ llamacpp?: Engine } | null>("noxil.engines.status").catch(() => null),
      ]);
      setModels(c?.models ?? []);
      setHw(c?.hardware ?? null);
      setEngine(e?.llamacpp ?? null);
      setError("");
    } catch (err) {
      setError(t("modelStore.error", { error: formatUiError(err) }));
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

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    try {
      await fn();
      setError("");
      await load();
    } catch (err) {
      setError(t("modelStore.error", { error: formatUiError(err) }));
    } finally {
      setBusy("");
    }
  };

  const shown = () => models().filter((m) => filter() === "all" || m.capability === filter());
  const fitLabel = (v: Verdict) =>
    v === "runs-well" ? t("modelStore.fitRunsWell") : v === "runs-tight" ? t("modelStore.fitRunsTight") : v === "too-big" ? t("modelStore.fitTooBig") : t("modelStore.fitUnknown");
  const canRun = (m: Entry) => m.engine === "llamacpp" && m.installed;

  return (
    <noxil-model-store-page ref={ref}>
      <div class="ms-wrap">
        <header class="ms-head">
          <div>
            <h1>{t("modelStore.title")}</h1>
            <p>{t("modelStore.intro")}</p>
          </div>
          <button class="ms-btn" onClick={() => void load()} disabled={loading()}>
            <Icon name="refresh" />
            {t("modelStore.refresh")}
          </button>
        </header>
        <Show when={!connected()}>
          <p class="ms-note">{t("modelStore.offline")}</p>
        </Show>
        <Show when={error()}>
          <p class="ms-error" role="alert">{error()}</p>
        </Show>

        <Show when={hw()}>
          {(h) => (
            <section class="ms-hw" aria-label={t("modelStore.hardware")}>
              <b>{t("modelStore.hardware")}</b>
              <span>{t("modelStore.cores", { count: String(h().cpu?.cores ?? 0) })}</span>
              <span>{t("modelStore.ram", { size: gb(h().ramBytes) })}</span>
              <span>
                {h().gpus?.length
                  ? h().gpus!.map((g) => t("modelStore.gpu", { name: g.name, vram: gb(g.vramBytes) })).join(", ")
                  : t("modelStore.noGpu")}
              </span>
              <span>{t("modelStore.backend", { list: (h().backends ?? []).join(", ") })}</span>
            </section>
          )}
        </Show>

        <div class="ms-tabs" role="tablist">
          <For each={FILTERS}>
            {(f) => (
              <button role="tab" aria-selected={filter() === f ? "true" : "false"} class={{ "ms-tab": true, "ms-tab--on": filter() === f }} onClick={() => setFilter(f)}>
                {t(`modelStore.${f}`)}
              </button>
            )}
          </For>
        </div>

        <Show when={shown().length === 0 && connected() && !loading()}>
          <p class="ms-empty">{t("modelStore.empty")}</p>
        </Show>
        <div class="ms-grid">
          <For each={shown()}>
            {(m) => (
              <article class="ms-card">
                <div class="ms-card__top">
                  <b>{m.name}</b>
                  <span class={`ms-fit ms-fit--${m.fit.verdict}`}>
                    <i />
                    {fitLabel(m.fit.verdict)}
                  </span>
                </div>
                <div class="ms-tags">
                  <span>{t(`modelStore.${m.capability}`)}</span>
                  <Show when={m.params}><span>{m.params}</span></Show>
                  <Show when={m.quantization}><span>{m.quantization}</span></Show>
                  <span>{m.format.toUpperCase()}</span>
                  <span>{gb(m.sizeBytes)}</span>
                </div>
                <p class="ms-reason">{m.fit.reason}</p>
                <div class="ms-actions">
                  <Show
                    when={m.installed}
                    fallback={
                      <button class="ms-btn ms-btn--primary" disabled={busy() !== "" || m.fit.verdict === "too-big"} onClick={() => void act(`i:${m.id}`, () => request("noxil.models.install", { id: m.id }, { timeoutMs: null }))}>
                        {busy() === `i:${m.id}` ? t("modelStore.installing") : t("modelStore.install")}
                      </button>
                    }
                  >
                    <span class="ms-installed"><Icon name="shieldCheck" />{t("modelStore.installed")}</span>
                    <Show when={canRun(m)}>
                      <button class="ms-btn ms-btn--primary" disabled={busy() !== ""} onClick={() => void act(`r:${m.id}`, () => request("noxil.engines.start", { modelId: m.id }, { timeoutMs: null }))}>
                        {busy() === `r:${m.id}` ? t("modelStore.starting") : t("modelStore.run")}
                      </button>
                    </Show>
                    <button class="ms-btn ms-btn--danger" disabled={busy() !== ""} onClick={() => { if (window.confirm(t("modelStore.removeConfirm", { name: m.name }))) void act(`d:${m.id}`, () => request("noxil.models.remove", { id: m.id })); }}>
                      {t("modelStore.remove")}
                    </button>
                  </Show>
                </div>
              </article>
            )}
          </For>
        </div>
        <Show when={engine()?.running}>
          <section class="ms-engine">
            <span class="ms-dot" />
            <b>{t("modelStore.running")}</b>
            <code>{engine()?.modelPath}</code>
            <button class="ms-btn" onClick={() => void act("stop", () => request("noxil.engines.stop"))}>{t("modelStore.stop")}</button>
          </section>
        </Show>
      </div>
    </noxil-model-store-page>
  );
}
