import { For, Show, createSignal } from "solid-js";
import { inferControlUiPublicAssetPath } from "../../app/public-assets.ts";
import { Icon } from "../../components/solid/icon.tsx";
import { ProviderBrandIcon } from "../../components/solid/provider-icon.tsx";
import { registerConnectorsEnglish } from "../../i18n/locales/en-connectors.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { AI_PROVIDERS, CONNECTORS, type ConnectorEntry, type ProviderEntry } from "./catalog.ts";
import "./connectors.css";

registerEnglishCatalog(registerConnectorsEnglish);

type KeyRow = { provider: string; hint: string };
type Detected = "ready" | "needs-setup" | "unknown";

export function ConnectorsPage(props: { mode?: "providers" | "connectors" }) {
  const mode = () => props.mode ?? "connectors";
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);

  const [keys, setKeys] = createSignal<KeyRow[]>([]);
  const [detected, setDetected] = createSignal<Record<string, Detected>>({});
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [openProvider, setOpenProvider] = createSignal<string | null>(null);
  const [openConnector, setOpenConnector] = createSignal<string | null>(null);
  const [secret, setSecret] = createSignal("");
  const [busy, setBusy] = createSignal("");
  const [results, setResults] = createSignal<Record<string, string>>({});
  let loaded = false;

  const request = async <T,>(method: string, params: Record<string, unknown> = {}) => {
    const client = snapshot().client;
    if (!client) throw new Error("offline");
    return (await client.request(method, params)) as T;
  };

  const load = async () => {
    if (!connected()) return;
    setLoading(true);
    setError("");
    try {
      const [c, k] = await Promise.all([
        request<{ connectors?: { id: string; detected?: Detected }[] } | null>("noxil.connectors.list").catch(() => null),
        request<{ keys?: KeyRow[] } | KeyRow[] | null>("noxil.keys.list"),
      ]);
      const map: Record<string, Detected> = {};
      for (const row of c?.connectors ?? []) map[row.id] = row.detected ?? "unknown";
      setDetected(map);
      setKeys(Array.isArray(k) ? k : (k?.keys ?? []));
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

  const keyFor = (id: string) => keys().find((k) => k.provider === id);

  const save = async (id: string) => {
    if (!secret()) return;
    setBusy(`save:${id}`);
    try {
      await request("noxil.keys.save", { provider: id, secret: secret() });
      setSecret("");
      setError("");
      setNotice(t("connectors.saved"));
      await load();
    } catch (e) {
      setError(t("connectors.error", { error: formatUiError(e) }));
    } finally {
      setBusy("");
    }
  };

  const test = async (id: string) => {
    setBusy(`test:${id}`);
    try {
      const res = await request<{ ok?: boolean; error?: string } | null>("noxil.keys.test", { provider: id });
      setResults({ ...results(), [id]: res?.ok ? t("connectors.testOk") : t("connectors.testFailed", { error: res?.error ?? "unknown" }) });
    } catch (e) {
      setResults({ ...results(), [id]: t("connectors.testFailed", { error: formatUiError(e) }) });
    } finally {
      setBusy("");
    }
  };

  const remove = async (id: string, label: string) => {
    if (!window.confirm(t("connectors.removeConfirm", { provider: label }))) return;
    try {
      await request("noxil.keys.remove", { provider: id });
      await load();
    } catch (e) {
      setError(t("connectors.error", { error: formatUiError(e) }));
    }
  };

  const status = (c: ConnectorEntry): { label: string; tone: "ok" | "warn" | "off" } => {
    if (keyFor(c.id) || detected()[c.id] === "ready") return { label: t("connectors.connected"), tone: "ok" };
    if (detected()[c.id] === "needs-setup") return { label: t("connectors.needsSetup"), tone: "warn" };
    return { label: t("connectors.notConnected"), tone: "off" };
  };

  const KeyForm = (props: { id: string; label: string; url?: string }) => (
    <div class="cn-panel">
      <Show when={keyFor(props.id)}>
        {(k) => (
          <div class="cn-saved">
            <Icon name="shieldCheck" />
            <span>{t("connectors.keySaved")}</span>
            <code>{k().hint}</code>
            <span class="cn-result">{results()[props.id] ?? ""}</span>
            <button class="cn-btn" onClick={() => void test(props.id)} disabled={busy() === `test:${props.id}`}>
              {busy() === `test:${props.id}` ? t("connectors.testing") : t("connectors.test")}
            </button>
            <button class="cn-btn cn-btn--danger" onClick={() => void remove(props.id, props.label)}>
              {t("connectors.remove")}
            </button>
          </div>
        )}
      </Show>
      <form
        class="cn-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save(props.id);
        }}
      >
        <input
          class="cn-input"
          type="password"
          autocomplete="off"
          placeholder={t("connectors.pasteKey", { name: props.label })}
          aria-label={t("connectors.pasteKey", { name: props.label })}
          value={secret()}
          onInput={(e) => setSecret(e.currentTarget.value)}
        />
        <button class="cn-btn cn-btn--primary" type="submit" disabled={!secret() || busy() === `save:${props.id}`}>
          {busy() === `save:${props.id}` ? t("connectors.saving") : keyFor(props.id) ? t("connectors.replaceKey") : t("connectors.save")}
        </button>
      </form>
      <Show when={props.url}>
        <a class="cn-link" href={props.url} target="_blank" rel="noopener noreferrer">
          {t("connectors.getKey", { name: props.label })}
        </a>
      </Show>
    </div>
  );

  const toggleProvider = (p: ProviderEntry) => {
    setSecret("");
    setOpenProvider(openProvider() === p.id ? null : p.id);
  };
  const toggleConnector = (c: ConnectorEntry) => {
    setSecret("");
    setOpenConnector(openConnector() === c.id ? null : c.id);
  };

  return (
    <noxil-connectors-page ref={ref}>
      <div class="cn-wrap">
        <header class="cn-head">
          <div>
            <h1>{mode() === "providers" ? t("connectors.providersTitle") : t("connectors.title")}</h1>
            <p>{mode() === "providers" ? t("connectors.providersIntro") : t("connectors.connectorsIntro")}</p>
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
        <Show when={notice()}>
          <p class="cn-ok" role="status">{notice()}</p>
        </Show>

        <Show when={mode() === "providers"}>
        <section class="cn-section">
          <div class="cn-tiles">
            <For each={AI_PROVIDERS}>
              {(p) => (
                <button
                  class={{ "cn-tile": true, "cn-tile--open": openProvider() === p.id }}
                  aria-expanded={openProvider() === p.id}
                  onClick={() => toggleProvider(p)}
                >
                  <span class="cn-logo">
                    {p.letter ? <b class="cn-letter">{p.label.slice(0, 1)}</b> : <ProviderBrandIcon provider={p.id} />}
                  </span>
                  <b>{p.label}</b>
                  <span class="cn-sub">
                    {p.kind === "local" ? t("connectors.local") : keyFor(p.id) ? t("connectors.keySaved") : t("connectors.noKey")}
                  </span>
                  <Show when={keyFor(p.id)}>
                    <i class="cn-dot" />
                  </Show>
                </button>
              )}
            </For>
          </div>
          <For each={AI_PROVIDERS.filter((p) => p.id === openProvider())}>
            {(p) =>
              p.kind === "cloud" ? (
                <KeyForm id={p.id} label={p.label} url={p.keyUrl} />
              ) : (
                <div class="cn-panel">
                  <p class="cn-setup"><b>{p.label}:</b> {t("connectors.noKeyNeeded")} {t(`connectors.cat_${p.id}_setup`)}</p>
                </div>
              )
            }
          </For>
          <p class="cn-note">{t("connectors.billing")}</p>
        </section>


        </Show>
        <Show when={mode() === "connectors"}>
        <section class="cn-section">
          <div class="cn-grid">
            <For each={CONNECTORS}>
              {(c) => {
                const s = () => status(c);
                return (
                  <article class="cn-card">
                    <div class="cn-card__top">
                      <span
                        class={c.icon ? "cn-logo cn-logo--brand" : "cn-logo cn-logo--brand cn-logo--letter"}
                        data-letter={c.label.slice(0, 1)}
                        style={{
                          "--cn-color": c.color,
                          "--cn-mask": `url("${inferControlUiPublicAssetPath(`connector-icons/${c.icon}.svg`)}")`,
                        }}
                        aria-hidden="true"
                      />
                      <div class="cn-card__title">
                        <b>{c.label}</b>
                        <Show when={c.experimental}>
                          <span class="cn-exp">{t("connectors.experimental")}</span>
                        </Show>
                      </div>
                      <span class={`cn-chip cn-chip--${s().tone}`}>
                        <i />
                        {s().label}
                      </span>
                    </div>
                    <p class="cn-setup">{t(`connectors.cat_${c.id}_what`)}</p>
                    <button
                      class={{ "cn-btn": true, "cn-btn--primary": s().tone !== "ok" }}
                      aria-expanded={openConnector() === c.id}
                      onClick={() => toggleConnector(c)}
                    >
                      {s().tone === "ok" ? t("connectors.manage") : t("connectors.connect")}
                    </button>
                    <Show when={openConnector() === c.id}>
                      <div class="cn-flow">
                        <ol class="cn-steps">
                          <For each={c.steps}>{(_step, n) => <li>{t(`connectors.cat_${c.id}_s${n()}`)}</li>}</For>
                        </ol>
                        <Show when={c.auth !== "oauth"}>
                          <KeyForm id={c.id} label={c.label} url={c.tokenUrl} />
                        </Show>
                        <Show when={c.auth === "oauth"}>
                          <p class="cn-needs">{t("connectors.needsBackend")}</p>
                        </Show>
                      </div>
                    </Show>
                  </article>
                );
              }}
            </For>
          </div>
        </section>
        </Show>
      </div>
    </noxil-connectors-page>
  );
}
