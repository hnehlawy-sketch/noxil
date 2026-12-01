import { For, Show, createSignal } from "solid-js";
import { Icon } from "../../components/solid/icon.tsx";
import { registerConnectorsEnglish } from "../../i18n/locales/en-connectors.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import "./connectors.css";

registerEnglishCatalog(registerConnectorsEnglish);

type Connector = {
  id: string;
  title: string;
  services?: string[];
  kind?: string;
  source?: string;
  setup?: string;
  detected?: "ready" | "needs-setup" | "unknown";
};
type KeyRow = { provider: string; hint: string };

const PROVIDER_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;

export function ConnectorsPage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);

  const [connectors, setConnectors] = createSignal<Connector[]>([]);
  const [keys, setKeys] = createSignal<KeyRow[]>([]);
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  const [provider, setProvider] = createSignal("");
  const [secret, setSecret] = createSignal("");
  const [busy, setBusy] = createSignal("");
  const [results, setResults] = createSignal<Record<string, string>>({});
  const [notice, setNotice] = createSignal("");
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
        request<{ connectors?: Connector[] } | null>("noxil.connectors.list"),
        request<{ keys?: KeyRow[] } | KeyRow[] | null>("noxil.keys.list"),
      ]);
      setConnectors(c?.connectors ?? []);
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

  const save = async () => {
    const p = provider().trim();
    if (!PROVIDER_RE.test(p)) {
      setError(t("connectors.invalidProvider"));
      return;
    }
    if (!secret()) return;
    setBusy("save");
    try {
      await request("noxil.keys.save", { provider: p, secret: secret() });
      setSecret("");
      setProvider("");
      setError("");
      setNotice(t("connectors.saved"));
      await load();
    } catch (e) {
      setError(t("connectors.error", { error: formatUiError(e) }));
    } finally {
      setBusy("");
    }
  };

  const test = async (p: string) => {
    setBusy(`test:${p}`);
    try {
      const res = await request<{ ok?: boolean; error?: string } | null>("noxil.keys.test", { provider: p });
      setResults({
        ...results(),
        [p]: res?.ok ? t("connectors.testOk") : t("connectors.testFailed", { error: res?.error ?? "unknown" }),
      });
    } catch (e) {
      setResults({ ...results(), [p]: t("connectors.testFailed", { error: formatUiError(e) }) });
    } finally {
      setBusy("");
    }
  };

  const remove = async (p: string) => {
    if (!window.confirm(t("connectors.removeConfirm", { provider: p }))) return;
    try {
      await request("noxil.keys.remove", { provider: p });
      await load();
    } catch (e) {
      setError(t("connectors.error", { error: formatUiError(e) }));
    }
  };

  const statusLabel = (c: Connector) =>
    c.detected === "ready"
      ? t("connectors.ready")
      : c.detected === "needs-setup"
        ? t("connectors.needsSetup")
        : t("connectors.unknown");

  return (
    <noxil-connectors-page ref={ref}>
      <div class="cn-wrap">
        <header class="cn-head">
          <div>
            <h1>{t("connectors.title")}</h1>
            <p>{t("connectors.intro")}</p>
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

        <div class="cn-grid">
          <For each={connectors()} fallback={<p class="cn-note">{loading() ? t("connectors.loading") : t("connectors.none")}</p>}>
            {(c) => (
              <article class="cn-card">
                <div class="cn-card__top">
                  <b>{c.title}</b>
                  <span class={{ "cn-chip": true, "cn-chip--ok": c.detected === "ready", "cn-chip--warn": c.detected === "needs-setup" }}>
                    <i />
                    {statusLabel(c)}
                  </span>
                </div>
                <Show when={c.services?.length}>
                  <div class="cn-tags">
                    <For each={c.services}>{(s) => <span>{s}</span>}</For>
                  </div>
                </Show>
                <Show when={c.setup}>
                  <p class="cn-setup"><b>{t("connectors.setup")}:</b> {c.setup}</p>
                </Show>
              </article>
            )}
          </For>
        </div>

        <section class="cn-keys">
          <h2>{t("connectors.keysTitle")}</h2>
          <p class="cn-note">{t("connectors.keysIntro")}</p>
          <form
            class="cn-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <input
              class="cn-input"
              placeholder={t("connectors.providerPlaceholder")}
              aria-label={t("connectors.provider")}
              value={provider()}
              onInput={(e) => setProvider(e.currentTarget.value)}
            />
            <input
              class="cn-input"
              type="password"
              autocomplete="off"
              placeholder={t("connectors.secretPlaceholder")}
              aria-label={t("connectors.secret")}
              value={secret()}
              onInput={(e) => setSecret(e.currentTarget.value)}
            />
            <button class="cn-btn cn-btn--primary" type="submit" disabled={busy() === "save" || !secret() || !provider()}>
              {busy() === "save" ? t("connectors.saving") : t("connectors.save")}
            </button>
          </form>
          <Show when={notice()}>
            <p class="cn-ok" role="status">{notice()}</p>
          </Show>
          <ul class="cn-keylist">
            <For each={keys()} fallback={<li class="cn-note">{t("connectors.keyNone")}</li>}>
              {(k) => (
                <li class="cn-key">
                  <Icon name="shieldCheck" />
                  <b>{k.provider}</b>
                  <code>{k.hint}</code>
                  <span class="cn-result">{results()[k.provider] ?? ""}</span>
                  <button class="cn-btn" onClick={() => void test(k.provider)} disabled={busy() === `test:${k.provider}`}>
                    {busy() === `test:${k.provider}` ? t("connectors.testing") : t("connectors.test")}
                  </button>
                  <button class="cn-btn cn-btn--danger" onClick={() => void remove(k.provider)}>
                    {t("connectors.remove")}
                  </button>
                </li>
              )}
            </For>
          </ul>
        </section>
      </div>
    </noxil-connectors-page>
  );
}
