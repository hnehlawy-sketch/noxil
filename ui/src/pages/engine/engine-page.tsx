import { For, Show, createSignal } from "solid-js";
import { Icon } from "../../components/solid/icon.tsx";
import { registerEngineEnglish } from "../../i18n/locales/en-engine.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { FIELDS, GROUPS, type Field } from "./engine-schema.ts";
import "./engine.css";

registerEnglishCatalog(registerEngineEnglish);

type Installed = { id: string; name: string; engine: string; installed?: boolean };
type Value = number | string | boolean;

export function EnginePage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);

  const [models, setModels] = createSignal<Installed[]>([]);
  const [modelId, setModelId] = createSignal("");
  const [running, setRunning] = createSignal(false);
  // Only keys the user changed are sent; everything else keeps the engine default.
  const [values, setValues] = createSignal<Record<string, Value>>({});
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  const [defaults, setDefaults] = createSignal<Record<string, Value>>({});
  let loaded = false;

  const request = async <T,>(method: string, params: Record<string, unknown> = {}, options?: { timeoutMs: number | null }) => {
    const client = snapshot().client;
    if (!client) throw new Error("offline");
    return (await client.request(method, params, options)) as T;
  };

  const load = async () => {
    if (!connected()) return;
    try {
      const [c, e] = await Promise.all([
        request<{ models?: Installed[] } | null>("noxil.models.catalog", { capability: "text" }),
        request<{ llamacpp?: { running?: boolean; settings?: Record<string, Value>; defaults?: Record<string, Value> } } | null>("noxil.engines.status").catch(() => null),
      ]);
      const list = (c?.models ?? []).filter((m) => m.installed && m.engine === "llamacpp");
      setModels(list);
      if (!modelId() && list[0]) setModelId(list[0].id);
      setRunning(Boolean(e?.llamacpp?.running));
      setDefaults(e?.llamacpp?.defaults ?? {});
      if (e?.llamacpp?.settings) setValues({ ...e.llamacpp.settings });
      setError("");
    } catch (err) {
      setError(t("engine.error", { error: formatUiError(err) }));
    }
  };
  const ref = (_el: HTMLElement) => {
    if (!loaded) {
      loaded = true;
      void load();
    }
  };

  // Noxil defines defaults for only 3 keys (engines.status.defaults). For every other key
  // the engine's own default is unknown, so "changed" means the user touched the field.
  const get = (f: Field): Value => values()[f.key] ?? defaults()[f.key] ?? f.def;
  const changed = (f: Field) => {
    const v = values()[f.key];
    if (v === undefined) return false;
    return f.key in defaults() ? v !== defaults()[f.key] : true;
  };
  const set = (f: Field, v: Value) => setValues({ ...values(), [f.key]: v });
  const clear = (f: Field) => {
    const next = { ...values() };
    delete next[f.key];
    setValues(next);
  };
  const count = () => FIELDS.filter(changed).length;

  const apply = async () => {
    if (!modelId()) return;
    setBusy(true);
    try {
      const settings = Object.fromEntries(FIELDS.filter(changed).map((f) => [f.key, values()[f.key]]));
      await request("noxil.engines.start", { modelId: modelId(), settings }, { timeoutMs: null });
      setError("");
      await load();
    } catch (err) {
      setError(t("engine.error", { error: formatUiError(err) }));
    } finally {
      setBusy(false);
    }
  };
  const stop = async () => {
    setBusy(true);
    try {
      await request("noxil.engines.stop");
      await load();
    } catch (err) {
      setError(t("engine.error", { error: formatUiError(err) }));
    } finally {
      setBusy(false);
    }
  };

  const optLabel = (f: Extract<Field, { kind: "select" }>, v: string | number) => {
    const o = f.options.find((x) => String(x[0]) === String(v));
    const text = o?.[1] ?? String(v);
    return text === "unlimited" ? t("engine.unlimited") : text === "random" ? t("engine.random") : text === "off" ? t("engine.off") : text;
  };

  const Control = (props: { f: Field }) => {
    const f = props.f;
    return (
      <div class={{ "en-field": true, "en-field--changed": changed(f) }}>
        <div class="en-field__top">
          <label for={`en-${f.key}`}>{t(`engine.f_${f.key}`)}</label>
          <Show when={f.kind === "slider"}>
            <output>{String(get(f))}</output>
          </Show>
          <Show when={changed(f)}>
            <button class="en-link" onClick={() => clear(f)}>{t("engine.resetOne")}</button>
          </Show>
        </div>
        {f.kind === "slider" ? (
          <input id={`en-${f.key}`} type="range" min={f.min} max={f.max} step={f.step} value={Number(get(f))} onInput={(e) => set(f, f.int === false ? Math.round(Number(e.currentTarget.value)) : Number(e.currentTarget.value))} />
        ) : f.kind === "select" ? (
          <select id={`en-${f.key}`} value={String(get(f))} onChange={(e) => set(f, typeof f.def === "number" ? Number(e.currentTarget.value) : e.currentTarget.value)}>
            <For each={f.options}>{(o) => <option value={String(o[0])}>{optLabel(f, o[0])}</option>}</For>
          </select>
        ) : (
          <label class="en-switch">
            <input id={`en-${f.key}`} type="checkbox" role="switch" checked={Boolean(get(f))} onChange={(e) => set(f, e.currentTarget.checked)} />
            <i />
            <span>{get(f) ? t("engine.on") : t("engine.off")}</span>
          </label>
        )}
      </div>
    );
  };

  return (
    <noxil-engine-page ref={ref}>
      <div class="en-wrap">
        <header class="en-head">
          <div>
            <h1>{t("engine.title")}</h1>
            <p>{t("engine.intro")}</p>
          </div>
          <span class={{ "en-state": true, "en-state--on": running() }}><i />{running() ? t("engine.running") : t("engine.stopped")}</span>
        </header>
        <Show when={!connected()}><p class="en-note">{t("engine.offline")}</p></Show>
        <Show when={error()}><p class="en-error" role="alert">{error()}</p></Show>

        <section class="en-bar">
          <label for="en-model">{t("engine.model")}</label>
          <select id="en-model" value={modelId()} onChange={(e) => setModelId(e.currentTarget.value)} disabled={models().length === 0}>
            <For each={models()}>{(m) => <option value={m.id}>{m.name}</option>}</For>
          </select>
          <Show when={models().length === 0}><span class="en-note">{t("engine.noModels")}</span></Show>
          <span class="en-spacer" />
          <Show when={count() > 0}><span class="en-note">{t("engine.changed", { count: String(count()) })}</span></Show>
          <button class="en-btn" onClick={() => setValues({})} disabled={count() === 0}>{t("engine.reset")}</button>
          <Show when={running()}><button class="en-btn en-btn--danger" onClick={() => void stop()} disabled={busy()}>{t("engine.stop")}</button></Show>
          <button class="en-btn en-btn--primary" onClick={() => void apply()} disabled={busy() || !modelId()}>
            <Icon name="refresh" />
            {busy() ? t("engine.applying") : running() ? t("engine.apply") : t("engine.start")}
          </button>
        </section>

        <For each={GROUPS}>
          {(g) => (
            <section class="en-group">
              <h2>{t(`engine.g_${g}`)}</h2>
              <div class="en-fields">
                <For each={FIELDS.filter((f) => f.group === g)}>{(f) => <Control f={f} />}</For>
              </div>
            </section>
          )}
        </For>
      </div>
    </noxil-engine-page>
  );
}
