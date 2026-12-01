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
type Connection = { status: "connected" | "error"; verifiedAt?: string; detail?: string } | null;
type ExtraField = { key: string; label: string };
type BackendConnector = { id: string; keyProvider?: string; extraFields?: unknown; notes?: string; connection?: Connection };
const keyId = (c: ConnectorEntry, b?: BackendConnector) => b?.keyProvider ?? c.id;
const i18nId = (id: string) => id.replace(/-/g, "");
const extraFieldsOf = (b?: BackendConnector): ExtraField[] =>
  Array.isArray(b?.extraFields)
    ? (b.extraFields as unknown[]).flatMap((f) => {
        if (typeof f === "string") return [{ key: f, label: f }];
        const o = f as { key?: string; name?: string; id?: string; label?: string };
        const key = o.key ?? o.name ?? o.id;
        return key ? [{ key, label: o.label ?? key }] : [];
      })
    : [];

export function ConnectorsPage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);

  const [keys, setKeys] = createSignal<KeyRow[]>([]);
  const [backend, setBackend] = createSignal<Record<string, BackendConnector>>({});
  const [extra, setExtra] = createSignal<Record<string, string>>({});
  const [msg, setMsg] = createSignal<Record<string, string>>({});
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice, setNotice] = createSignal("");
  const [openProvider, setOpenProvider] = createSignal<string | null>(null);
  const [openConnector, setOpenConnector] = createSignal<string | null>(null);
  const [secret, setSecret] = createSignal("");
  const [busy, setBusy] = createSignal("");
  const [results, setResults] = createSignal<Record<string, string>>({});
  const [tg, setTg] = createSignal<{ enabled: boolean; keySaved: boolean } | null>(null);
  const [tgNote, setTgNote] = createSignal("");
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
        request<{ connectors?: BackendConnector[] } | null>("noxil.connectors.catalog").catch(() => null),
        request<{ keys?: KeyRow[] } | KeyRow[] | null>("noxil.keys.list"),
      ]);
      const map: Record<string, BackendConnector> = {};
      for (const row of c?.connectors ?? []) map[row.id] = row;
      setBackend(map);
      setKeys(Array.isArray(k) ? k : (k?.keys ?? []));
      const ch = await request<{ telegram?: { enabled?: boolean; keySaved?: boolean } } | null>("noxil.channels.status").catch(() => null);
      setTg(ch?.telegram ? { enabled: Boolean(ch.telegram.enabled), keySaved: Boolean(ch.telegram.keySaved) } : null);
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
    const conn = backend()[c.id]?.connection;
    if (conn?.status === "connected") return { label: t("connectors.connected"), tone: "ok" };
    if (conn?.status === "error") return { label: t("connectors.needsAttention"), tone: "warn" };
    return { label: t("connectors.notConnected"), tone: "off" };
  };

  const verify = async (c: ConnectorEntry) => {
    const b = backend()[c.id];
    setBusy(`verify:${c.id}`);
    try {
      if (secret()) {
        await request("noxil.keys.save", { provider: keyId(c, b), secret: secret() });
        setSecret("");
      }
      const fields = extraFieldsOf(b);
      const ex = fields.length ? Object.fromEntries(fields.map((f) => [f.key, extra()[`${c.id}:${f.key}`] ?? ""])) : undefined;
      const res = await request<{ connected?: boolean; error?: string } | null>("noxil.connectors.connect", ex ? { id: c.id, extra: ex } : { id: c.id });
      setMsg({ ...msg(), [c.id]: res?.connected ? t("connectors.verified") : t("connectors.verifyFailed", { error: res?.error ?? "unknown" }) });
      await load();
    } catch (e) {
      setMsg({ ...msg(), [c.id]: t("connectors.verifyFailed", { error: formatUiError(e) }) });
    } finally {
      setBusy("");
    }
  };
  const toggleTelegram = async () => {
    setBusy("channel:telegram");
    try {
      const on = tg()?.enabled;
      await request(on ? "noxil.channels.disable" : "noxil.channels.enable", on ? {} : { channel: "telegram" });
      setTgNote(t("connectors.restartRequired"));
      await load();
    } catch (e) {
      setTgNote(t("connectors.verifyFailed", { error: formatUiError(e) }));
    } finally {
      setBusy("");
    }
  };
  const disconnect = async (c: ConnectorEntry) => {
    try {
      await request("noxil.connectors.disconnect", { id: c.id });
      setMsg({ ...msg(), [c.id]: "" });
      await load();
    } catch (e) {
      setError(t("connectors.error", { error: formatUiError(e) }));
    }
  };
  const retest = async (c: ConnectorEntry) => {
    setBusy(`verify:${c.id}`);
    try {
      const res = await request<{ ok?: boolean; detail?: string } | null>("noxil.connectors.test", { id: c.id });
      setMsg({ ...msg(), [c.id]: res?.ok ? t("connectors.verified") : t("connectors.verifyFailed", { error: res?.detail ?? "unknown" }) });
    } catch (e) {
      setMsg({ ...msg(), [c.id]: t("connectors.verifyFailed", { error: formatUiError(e) }) });
    } finally {
      setBusy("");
    }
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
            <h1>{t("connectors.title")}</h1>
            <p>{t("connectors.connectorsIntro")}</p>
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

        <Show when={openConnector()}>
          {(() => {
            const c = () => CONNECTORS.find((x) => x.id === openConnector())!;
            return (
              <div
                class="cn-modal-backdrop"
                onClick={(e) => { if (e.target === e.currentTarget) setOpenConnector(null); }}
                onKeyDown={(e) => { if (e.key === "Escape") setOpenConnector(null); }}
              >
              <section class="cn-setup-screen" role="dialog" aria-modal="true" aria-label={c().label} tabindex="-1" ref={(el) => queueMicrotask(() => el.focus())}>
                <button class="cn-modal-close" type="button" aria-label={t("connectors.close")} onClick={() => setOpenConnector(null)}>×</button>
                <header class="cn-setup-head">
                  <span class={c().icon ? "cn-logo cn-logo--brand cn-logo--lg" : "cn-logo cn-logo--brand cn-logo--letter cn-logo--lg"} data-letter={c().label.slice(0, 1)} style={{ "--cn-color": c().color, "--cn-mask": `url("${inferControlUiPublicAssetPath(`connector-icons/${c().icon}.svg`)}")` }} aria-hidden="true" />
                  <div>
                    <h1>{c().label}</h1>
                    <p>{t(`connectors.cat_${i18nId(c().id)}_what`)}</p>
                  </div>
                  <span class={`cn-chip cn-chip--${status(c()).tone}`}><i />{status(c()).label}</span>
                </header>
                <div class="cn-flow cn-flow--screen">
                        <ol class="cn-steps">
                          <For each={c().steps}>{(_step, n) => <li>{t(`connectors.cat_${i18nId(c().id)}_s${n()}`)}</li>}</For>
                        </ol>
                        <div class="cn-panel">
                          <Show when={backend()[c().id]?.connection?.detail}>
                            <p class="cn-note">{backend()[c().id]?.connection?.detail}</p>
                          </Show>
                          <Show when={backend()[c().id]?.notes}>
                            <p class="cn-note">{backend()[c().id]?.notes}</p>
                          </Show>
                          <form
                            class="cn-form cn-form--col"
                            onSubmit={(e) => {
                              e.preventDefault();
                              void verify(c());
                            }}
                          >
                            <For each={extraFieldsOf(backend()[c().id])}>
                              {(f) => (
                                <input
                                  class="cn-input"
                                  aria-label={f.label}
                                  placeholder={f.label}
                                  value={extra()[`${c().id}:${f.key}`] ?? ""}
                                  onInput={(e) => setExtra({ ...extra(), [`${c().id}:${f.key}`]: e.currentTarget.value })}
                                />
                              )}
                            </For>
                            <input
                              class="cn-input"
                              type="password"
                              autocomplete="off"
                              placeholder={keyFor(keyId(c(), backend()[c().id])) ? t("connectors.replaceKey") : t("connectors.pasteKey", { name: c().label })}
                              aria-label={t("connectors.pasteKey", { name: c().label })}
                              value={secret()}
                              onInput={(e) => setSecret(e.currentTarget.value)}
                            />
                            <div class="cn-actions">
                              <button
                                class="cn-btn cn-btn--primary"
                                type="submit"
                                disabled={(!secret() && !keyFor(keyId(c(), backend()[c().id]))) || busy() === `verify:${c().id}`}
                              >
                                {busy() === `verify:${c().id}` ? t("connectors.verifying") : t("connectors.verify")}
                              </button>
                              <Show when={backend()[c().id]?.connection}>
                                <button class="cn-btn" type="button" onClick={() => void retest(c())}>{t("connectors.retest")}</button>
                                <button class="cn-btn cn-btn--danger" type="button" onClick={() => void disconnect(c())}>{t("connectors.disconnect")}</button>
                              </Show>
                              <span class="cn-result">{msg()[c().id] ?? ""}</span>
                            </div>
                          </form>
                          <Show when={c().id === "telegram" && tg()}>
                            <div class="cn-actions">
                              <label class="cn-switch">
                                <input type="checkbox" role="switch" checked={Boolean(tg()?.enabled)} disabled={busy() === "channel:telegram" || (!tg()?.enabled && !tg()?.keySaved)} onChange={() => void toggleTelegram()} />
                                <span>{tg()?.enabled ? t("connectors.botOn") : t("connectors.botOff")}</span>
                              </label>
                              <span class="cn-result">{tgNote() || (!tg()?.keySaved ? t("connectors.botNeedsKey") : "")}</span>
                            </div>
                          </Show>
                          <Show when={c().tokenUrl}>
                            <a class="cn-link" href={c().tokenUrl} target="_blank" rel="noopener noreferrer">{t("connectors.getKey", { name: c().label })}</a>
                          </Show>
                        </div>
                </div>
              </section>
              </div>
            );
          })()}
        </Show>
        <div class="cn-only">
        <section class="cn-section">
          <div class="cn-grid">
            <For each={CONNECTORS}>
              {(c) => {
                const s = () => status(c);
                return (
                  <article
                    class="cn-card cn-card--click"
                    tabindex="0"
                    role="button"
                    aria-label={c.label}
                    onClick={() => toggleConnector(c)}
                    onKeyDown={(e) => {
                      if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) {
                        e.preventDefault();
                        toggleConnector(c);
                      }
                    }}
                  >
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
                    <p class="cn-setup">{t(`connectors.cat_${i18nId(c.id)}_what`)}</p>
                    <button
                      class={{ "cn-btn": true, "cn-btn--primary": s().tone !== "ok" }}
                                            onClick={(e) => {
                        e.stopPropagation();
                        toggleConnector(c);
                      }}
                    >
                      {s().tone === "ok" ? t("connectors.manage") : t("connectors.connect")}
                    </button>
                  </article>
                );
              }}
            </For>
          </div>
        </section>
        </div>
      </div>
    </noxil-connectors-page>
  );
}
