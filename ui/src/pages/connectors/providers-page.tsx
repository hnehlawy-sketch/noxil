import { For, Show, createSignal } from "solid-js";
import { Icon } from "../../components/solid/icon.tsx";
import { ProviderBrandIcon } from "../../components/solid/provider-icon.tsx";
import { registerConnectorsEnglish } from "../../i18n/locales/en-connectors.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { AI_PROVIDERS } from "./catalog.ts";
import "./connectors.css";

registerEnglishCatalog(registerConnectorsEnglish);

type Preset = { id: string; label: string; driver?: string; keyProvider?: string; capabilities: string[]; local?: boolean; note?: string };
type KeyRow = { provider: string; hint: string };
type ModelState = { models: string[]; enabled: Record<string, string[]> };

const CUSTOM = "__custom";
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

// The backend lists model ids flat. A model's capability is inferred from its id,
// limited to what the provider can serve.
const capabilityOf = (id: string, caps: string[]): string => {
  const guess = /embed/i.test(id)
    ? "embed"
    : /whisper|tts|audio|speech|voice/i.test(id)
      ? "audio"
      : /image|dall-e|imagen|flux|sdxl|diffusion/i.test(id)
        ? "image"
        : /video|sora|veo/i.test(id)
          ? "video"
          : "text";
  return caps.includes(guess) ? guess : (caps[0] ?? "text");
};

export function ProvidersPage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);

  const [presets, setPresets] = createSignal<Preset[]>([]);
  const [registered, setRegistered] = createSignal<Set<string>>(new Set());
  const [keys, setKeys] = createSignal<KeyRow[]>([]);
  const [found, setFound] = createSignal<Set<string>>(new Set());
  const [open, setOpen] = createSignal<string | null>(null);
  const [secret, setSecret] = createSignal("");
  const [busy, setBusy] = createSignal("");
  const [error, setError] = createSignal("");
  const [msg, setMsg] = createSignal<Record<string, string>>({});
  const [models, setModels] = createSignal<Record<string, ModelState>>({});
  const [cName, setCName] = createSignal("");
  const [cUrl, setCUrl] = createSignal("");
  const [cModel, setCModel] = createSignal("");
  const [loading, setLoading] = createSignal(false);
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
      const [pr, list, k, d] = await Promise.all([
        request<{ presets?: Preset[] } | null>("noxil.providers.presets").catch(() => null),
        request<{ providers?: { id: string }[] } | null>("noxil.providers.list").catch(() => null),
        request<{ keys?: KeyRow[] } | KeyRow[] | null>("noxil.keys.list").catch(() => null),
        request<{ found?: { driver: string }[] } | null>("noxil.providers.detect").catch(() => null),
      ]);
      setPresets(
        pr?.presets?.length
          ? pr.presets.map((p) => ({ ...p, capabilities: p.capabilities ?? ["text"] }))
          : AI_PROVIDERS.map((p) => ({ id: p.id, label: p.label, keyProvider: p.id, capabilities: ["text"], local: p.kind === "local" })),
      );
      setRegistered(new Set((list?.providers ?? []).map((p) => p.id)));
      setKeys(Array.isArray(k) ? k : (k?.keys ?? []));
      setFound(new Set((d?.found ?? []).map((f) => f.driver)));
      setError("");
    } catch (e) {
      setError(t("connectors.error", { error: formatUiError(e) }));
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

  const keyOf = (p: Preset) => keys().find((k) => k.provider === (p.keyProvider ?? p.id));
  const isReady = (p: Preset) => registered().has(p.id) && (p.local || Boolean(keyOf(p)));
  const say = (id: string, text: string) => setMsg({ ...msg(), [id]: text });
  const fail = (id: string, e: unknown) => say(id, t("connectors.error", { error: formatUiError(e) }));

  const loadModels = async (p: Preset) => {
    try {
      const res = await request<{ models?: string[]; enabled?: Record<string, string[]> | string[] } | null>("noxil.providers.listModels", { id: p.id });
      const enabled = Array.isArray(res?.enabled) ? { text: res.enabled } : (res?.enabled ?? {});
      setModels({ ...models(), [p.id]: { models: res?.models ?? [], enabled } });
    } catch (e) {
      fail(p.id, e);
    }
  };

  const toggle = (p: Preset) => {
    setSecret("");
    const next = open() === p.id ? null : p.id;
    setOpen(next);
    if (next && registered().has(p.id) && !models()[p.id]) void loadModels(p);
  };

  const saveKey = async (p: Preset) => {
    if (!secret()) return;
    setBusy(`save:${p.id}`);
    try {
      await request("noxil.keys.save", { provider: p.keyProvider ?? p.id, secret: secret() });
      setSecret("");
      if (!registered().has(p.id)) await request("noxil.providers.addPreset", { presetId: p.id });
      say(p.id, t("connectors.saved"));
      await load();
      void loadModels(p);
    } catch (e) {
      fail(p.id, e);
    } finally {
      setBusy("");
    }
  };

  const addLocal = async (p: Preset) => {
    setBusy(`save:${p.id}`);
    try {
      await request("noxil.providers.addPreset", { presetId: p.id });
      await load();
      void loadModels(p);
    } catch (e) {
      fail(p.id, e);
    } finally {
      setBusy("");
    }
  };

  const testIt = async (p: Preset) => {
    setBusy(`test:${p.id}`);
    try {
      const res = await request<{ ok?: boolean; latencyMs?: number; error?: string } | null>("noxil.providers.test", { id: p.id });
      say(p.id, res?.ok ? `${t("connectors.testOk")} · ${res.latencyMs ?? 0} ms` : t("connectors.testFailed", { error: res?.error ?? "unknown" }));
    } catch (e) {
      say(p.id, t("connectors.testFailed", { error: formatUiError(e) }));
    } finally {
      setBusy("");
    }
  };

  const removeIt = async (p: Preset) => {
    if (!window.confirm(t("connectors.removeConfirm", { provider: p.label }))) return;
    try {
      if (registered().has(p.id)) await request("noxil.providers.remove", { id: p.id });
      if (!p.local && keyOf(p)) await request("noxil.keys.remove", { provider: p.keyProvider ?? p.id });
      setModels({ ...models(), [p.id]: undefined as unknown as ModelState });
      await load();
    } catch (e) {
      fail(p.id, e);
    }
  };

  const isOn = (p: Preset, id: string) => Object.values(models()[p.id]?.enabled ?? {}).some((l) => l.includes(id));
  const setModel = async (p: Preset, id: string, on: boolean) => {
    const st = models()[p.id];
    if (!st) return;
    const cap = capabilityOf(id, p.capabilities);
    const next: Record<string, string[]> = { ...st.enabled };
    const cur = new Set(next[cap] ?? []);
    if (on) cur.add(id);
    else cur.delete(id);
    next[cap] = [...cur];
    setModels({ ...models(), [p.id]: { ...st, enabled: next } });
    try {
      await request("noxil.providers.setEnabledModels", { id: p.id, models: next });
    } catch (e) {
      fail(p.id, e);
      await loadModels(p);
    }
  };

  const saveCustom = async () => {
    const id = slug(cName());
    if (!id || !cUrl() || !secret() || !cModel()) return;
    setBusy("save:custom");
    try {
      const keyProvider = `custom-${id}`;
      await request("noxil.keys.save", { provider: keyProvider, secret: secret() });
      await request("noxil.providers.add", {
        record: { id, label: cName().trim(), driver: "openai-compatible", baseUrl: cUrl().trim(), keyProvider, models: { text: [cModel().trim()] } },
      });
      setSecret("");
      setCName("");
      setCUrl("");
      setCModel("");
      say(CUSTOM, t("connectors.saved"));
      await load();
    } catch (e) {
      fail(CUSTOM, e);
    } finally {
      setBusy("");
    }
  };

  const chip = (p: Preset) => (p.local ? (found().has(p.driver ?? p.id) ? t("connectors.running") : t("connectors.local")) : isReady(p) ? t("connectors.ready") : keyOf(p) ? t("connectors.keySaved") : t("connectors.noKey"));

  const ModelList = (props: { p: Preset }) => (
    <Show when={models()[props.p.id]}>
      {(st) => (
        <div class="cn-models">
          <b>{t("connectors.models")}</b>
          <Show when={st().models.length === 0}>
            <p class="cn-note">{t("connectors.noModels")}</p>
          </Show>
          <div class="cn-modellist">
            <For each={st().models}>
              {(id) => (
                <label class="cn-switch">
                  <input type="checkbox" role="switch" checked={isOn(props.p, id)} onChange={(e) => void setModel(props.p, id, e.currentTarget.checked)} />
                  <i />
                  <span class="cn-mid">{id}</span>
                  <small>{t(`connectors.cap_${capabilityOf(id, props.p.capabilities)}`)}</small>
                </label>
              )}
            </For>
          </div>
        </div>
      )}
    </Show>
  );

  return (
    <noxil-connectors-page ref={ref}>
      <div class="cn-wrap">
        <header class="cn-head">
          <div>
            <h1>{t("connectors.providersTitle")}</h1>
            <p>{t("connectors.providersIntro")}</p>
          </div>
          <button class="cn-btn" onClick={() => void load()} disabled={loading()}>
            <Icon name="refresh" />
            {t("connectors.refresh")}
          </button>
        </header>
        <Show when={!connected()}>
          <p class="cn-note">{t("connectors.offline")}</p>
        </Show>
        <Show when={error()}>
          <p class="cn-error" role="alert">{error()}</p>
        </Show>
        <section class="cn-section">
          <div class="cn-tiles">
            <For each={presets()}>
              {(p) => (
                <button class={{ "cn-tile": true, "cn-tile--open": open() === p.id }} aria-expanded={open() === p.id} onClick={() => toggle(p)}>
                  <span class="cn-logo"><ProviderBrandIcon provider={p.id} /></span>
                  <b>{p.label}</b>
                  <span class="cn-sub">{chip(p)}</span>
                  <Show when={isReady(p)}><i class="cn-dot" /></Show>
                </button>
              )}
            </For>
            <button class={{ "cn-tile": true, "cn-tile--open": open() === CUSTOM }} aria-expanded={open() === CUSTOM} onClick={() => { setSecret(""); setOpen(open() === CUSTOM ? null : CUSTOM); }}>
              <span class="cn-logo"><Icon name="plus" /></span>
              <b>{t("connectors.custom")}</b>
              <span class="cn-sub">{t("connectors.customSub")}</span>
            </button>
          </div>
          <For each={presets().filter((p) => p.id === open())}>
            {(p) => (
              <div class="cn-panel">
                <Show when={p.note}><p class="cn-note">{p.note}</p></Show>
                <Show when={!p.local}>
                  <form class="cn-form" onSubmit={(e) => { e.preventDefault(); void saveKey(p); }}>
                    <input class="cn-input" type="password" autocomplete="off" placeholder={keyOf(p) ? t("connectors.replaceKey") : t("connectors.pasteKey", { name: p.label })} aria-label={t("connectors.pasteKey", { name: p.label })} value={secret()} onInput={(e) => setSecret(e.currentTarget.value)} />
                    <button class="cn-btn cn-btn--primary" type="submit" disabled={!secret() || busy() === `save:${p.id}`}>
                      {busy() === `save:${p.id}` ? t("connectors.saving") : keyOf(p) ? t("connectors.replaceKey") : t("connectors.save")}
                    </button>
                  </form>
                </Show>
                <Show when={p.local && !registered().has(p.id)}>
                  <p class="cn-setup"><b>{p.label}:</b> {t("connectors.noKeyNeeded")}</p>
                  <button class="cn-btn cn-btn--primary" onClick={() => void addLocal(p)} disabled={busy() === `save:${p.id}`}>{t("connectors.addLocal")}</button>
                </Show>
                <Show when={registered().has(p.id)}>
                  <div class="cn-actions">
                    <button class="cn-btn" onClick={() => void testIt(p)} disabled={busy() === `test:${p.id}`}>{busy() === `test:${p.id}` ? t("connectors.testing") : t("connectors.test")}</button>
                    <button class="cn-btn cn-btn--danger" onClick={() => void removeIt(p)}>{t("connectors.remove")}</button>
                  </div>
                  <ModelList p={p} />
                </Show>
                <span class="cn-result">{msg()[p.id] ?? ""}</span>
              </div>
            )}
          </For>
          <Show when={open() === CUSTOM}>
            <div class="cn-panel">
              <p class="cn-note">{t("connectors.customIntro")}</p>
              <form class="cn-form cn-form--col" onSubmit={(e) => { e.preventDefault(); void saveCustom(); }}>
                <input class="cn-input" placeholder={t("connectors.customName")} aria-label={t("connectors.customName")} value={cName()} onInput={(e) => setCName(e.currentTarget.value)} />
                <input class="cn-input" type="url" inputmode="url" placeholder={t("connectors.customUrl")} aria-label={t("connectors.customUrl")} value={cUrl()} onInput={(e) => setCUrl(e.currentTarget.value)} />
                <input class="cn-input" type="password" autocomplete="off" placeholder={t("connectors.customKey")} aria-label={t("connectors.customKey")} value={secret()} onInput={(e) => setSecret(e.currentTarget.value)} />
                <input class="cn-input" placeholder={t("connectors.customModel")} aria-label={t("connectors.customModel")} value={cModel()} onInput={(e) => setCModel(e.currentTarget.value)} />
                <div class="cn-actions">
                  <button class="cn-btn cn-btn--primary" type="submit" disabled={!slug(cName()) || !cUrl() || !secret() || !cModel() || busy() === "save:custom"}>
                    {busy() === "save:custom" ? t("connectors.saving") : t("connectors.customSave")}
                  </button>
                  <span class="cn-result">{msg()[CUSTOM] ?? ""}</span>
                </div>
              </form>
            </div>
          </Show>
          <p class="cn-note">{t("connectors.billing")}</p>
        </section>
      </div>
    </noxil-connectors-page>
  );
}
