import { For, Show, createEffect, createSignal } from "solid-js";
import { pathForConnector, pathForRoute } from "../../app-route-paths.ts";
import type { ConnectorsRouteData } from "./route.tsx";
import { inferControlUiPublicAssetPath } from "../../app/public-assets.ts";
import { Icon } from "../../components/solid/icon.tsx";
import { registerConnectorsEnglish } from "../../i18n/locales/en-connectors.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import { CONNECTORS, type ConnectorEntry } from "./catalog.ts";
import "./connectors.css";
import "./connector-states.css";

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

export function ConnectorsPage(props: { routeData?: ConnectorsRouteData }) {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);

  const [keys, setKeys] = createSignal<KeyRow[]>([]);
  const [backend, setBackend] = createSignal<Record<string, BackendConnector>>({});
  const [extra, setExtra] = createSignal<Record<string, string>>({});
  const [msg, setMsg] = createSignal<Record<string, string>>({});
  const [fail, setFail] = createSignal<Record<string, string>>({});
  const [loading, setLoading] = createSignal(false);
  const [error, setError] = createSignal("");
  const [notice] = createSignal("");
  const openConnector = () => {
    const id = props.routeData?.connectorId ?? null;
    return id && CONNECTORS.some((x) => x.id === id) ? id : null;
  };
  let setupHeading: HTMLHeadingElement | undefined;
  createEffect(
    () => openConnector(),
    (open) => {
      if (open) queueMicrotask(() => setupHeading?.focus());
    },
  );
  const [secret, setSecret] = createSignal("");
  const [showSecret, setShowSecret] = createSignal(false);
  const [busy, setBusy] = createSignal("");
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
      queueMicrotask(() => void load());
    }
  };

  const keyFor = (id: string) => keys().find((k) => k.provider === id);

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
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("__timeout")), 30_000);
      });
      const res = await Promise.race([
        request<{ connected?: boolean; error?: string } | null>("noxil.connectors.connect", ex ? { id: c.id, extra: ex } : { id: c.id }),
        timeout,
      ]).finally(() => clearTimeout(timer));
      if (res?.connected) {
        setFail({ ...fail(), [c.id]: "" });
        setMsg({ ...msg(), [c.id]: t("connectors.verified") });
      } else {
        setFail({ ...fail(), [c.id]: res?.error ?? t("connectors.failUnknown") });
        setMsg({ ...msg(), [c.id]: "" });
      }
      await load();
    } catch (e) {
      const reason = e instanceof Error && e.message === "__timeout" ? t("connectors.failTimeout") : formatUiError(e);
      setFail({ ...fail(), [c.id]: reason });
      setMsg({ ...msg(), [c.id]: "" });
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

  const toggleConnector = (c: ConnectorEntry) => {
    setSecret("");
    void context.navigate("connectors", { pathname: pathForConnector(c.id, context.basePath) });
  };

  return (
    <noxil-connectors-page ref={ref}>
      <div class="cn-wrap">
        <Show when={!openConnector()}>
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
        </Show>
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
              <section class="cn-setup-screen" aria-label={c().label}>
                <a
                  class="cn-back"
                  href={pathForRoute("connectors", context.basePath)}
                  onClick={(e) => {
                    e.preventDefault();
                    void context.navigate("connectors", { pathname: pathForRoute("connectors", context.basePath) });
                  }}
                >
                  {t("connectors.back")}
                </a>
                <header class="cn-setup-head">
                  <span class={c().icon ? "cn-logo cn-logo--brand cn-logo--lg" : "cn-logo cn-logo--brand cn-logo--letter cn-logo--lg"} data-letter={c().label.slice(0, 1)} style={{ "--cn-color": c().color, "--cn-mask": `url("${inferControlUiPublicAssetPath(`connector-icons/${c().icon}.svg`)}")` }} aria-hidden="true" />
                  <div class="cn-setup-titles">
                    <div class="cn-setup-titleline">
                      <h1 ref={(el) => (setupHeading = el)} tabindex="-1">{c().label}</h1>
                      <span class={`cn-chip cn-chip--${status(c()).tone}`}><i />{status(c()).label}</span>
                    </div>
                    <p>{t(`connectors.cat_${i18nId(c().id)}_what`)}</p>
                  </div>
                </header>
                <div class="cn-flow cn-flow--screen">
                        <div class="cn-panel">
                        <ol class="cn-steps">
                          <For each={c().steps}>{(_step, n) => <li>{t(`connectors.cat_${i18nId(c().id)}_s${n()}`)}</li>}</For>
                        </ol>
                          <Show when={fail()[c().id]}>
                            <div class="cn-banner cn-banner--fail" role="alert">
                              <b>{t("connectors.failTitle")}</b>
                              <span>{fail()[c().id]}</span>
                            </div>
                          </Show>
                          <Show when={status(c()).tone === "ok" && !fail()[c().id]}>
                            <div class="cn-banner cn-banner--ok" role="status">
                              <b>{t("connectors.connected")}</b>
                              <Show when={keyFor(keyId(c(), backend()[c().id]))?.hint}>
                                <span class="cn-last4">{"••••" + (keyFor(keyId(c(), backend()[c().id]))?.hint ?? "").slice(-4)}</span>
                              </Show>
                            </div>
                          </Show>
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
                                <>
                                <input
                                  class={{ "cn-input": true, "cn-input--filled": Boolean(extra()[`${c().id}:${f.key}`]), "cn-input--bad": Boolean(fail()[c().id]) && !extra()[`${c().id}:${f.key}`] }}
                                  disabled={busy() === `verify:${c().id}`}
                                  aria-label={f.label}
                                  placeholder={f.label}
                                  value={extra()[`${c().id}:${f.key}`] ?? ""}
                                  onInput={(e) => setExtra({ ...extra(), [`${c().id}:${f.key}`]: e.currentTarget.value })}
                                />
                                <Show when={secret() && !extra()[`${c().id}:${f.key}`]}>
                                  <span class="cn-required">{t("connectors.required")}</span>
                                </Show>
                                </>
                              )}
                            </For>
                            <label class="cn-label" for="cn-secret">{t("connectors.keyLabel", { name: c().label })}</label>
                            <div class="cn-secret">
                              <input
                                id="cn-secret"
                                class={{ "cn-input": true, "cn-input--filled": Boolean(secret()), "cn-input--bad": Boolean(fail()[c().id]) }}
                                disabled={busy() === `verify:${c().id}`}
                                type={showSecret() ? "text" : "password"}
                                autocomplete="off"
                                placeholder={keyFor(keyId(c(), backend()[c().id])) ? t("connectors.replaceKey") : t("connectors.pasteKey", { name: c().label })}
                                value={secret()}
                                onInput={(e) => setSecret(e.currentTarget.value)}
                              />
                              <button
                                class="cn-eye"
                                type="button"
                                aria-pressed={showSecret() ? "true" : "false"}
                                aria-label={showSecret() ? t("connectors.hideKey") : t("connectors.showKey")}
                                onClick={() => setShowSecret(!showSecret())}
                              >
                                <Icon name={showSecret() ? "eyeOff" : "eye"} />
                              </button>
                            </div>
                            <div class="cn-actions">
                              <button
                                class="cn-btn cn-btn--primary"
                                type="submit"
                                disabled={(!secret() && !keyFor(keyId(c(), backend()[c().id]))) || busy() === `verify:${c().id}`}
                              >
                                {busy() === `verify:${c().id}` ? t("connectors.checking") : fail()[c().id] ? t("connectors.tryAgain") : t("connectors.verify")}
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
            );
          })()}
        </Show>
        <Show when={!openConnector()}>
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
        </Show>
      </div>
    </noxil-connectors-page>
  );
}
