import { For, Show, createSignal } from "solid-js";
import { registerFallbacksEnglish } from "../../i18n/locales/en-fallbacks.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import "./fallbacks.css";

registerEnglishCatalog(registerFallbacksEnglish);

type Chain = { agentId: string; primary: string | null; fallbacks: string[] };
type TestRow = { id: string; ok: boolean; error?: string; ms?: number };
type Agent = { id: string; name?: string };
type Choice = { id: string; provider: string; name: string };

const isChain = (v: unknown): v is Chain => {
  const c = v as Partial<Chain> | null;
  return Boolean(c) && Array.isArray(c!.fallbacks) && (c!.primary === null || typeof c!.primary === "string");
};
const chainId = (m: Choice) => (m.id.startsWith(`${m.provider}/`) ? m.id : `${m.provider}/${m.id}`);

export function FallbacksPage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;

  const [loading, setLoading] = createSignal(true);
  const [agents, setAgents] = createSignal<Agent[]>([]);
  const [agentId, setAgentId] = createSignal("");
  const [models, setModels] = createSignal<string[]>([]);
  const [primary, setPrimary] = createSignal<string>("");
  const [backups, setBackups] = createSignal<string[]>([]);
  const [dirty, setDirty] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [savedOk, setSavedOk] = createSignal(false);
  const [testing, setTesting] = createSignal(false);
  const [results, setResults] = createSignal<Record<string, TestRow>>({});
  const [error, setError] = createSignal("");
  const [adding, setAdding] = createSignal("");
  let loaded = false;

  const request = async <T,>(method: string, params: Record<string, unknown> = {}, options?: { timeoutMs: number | null }) => {
    const client = snapshot().client;
    if (!client) throw new Error(t("fallbacks.offline"));
    return (await client.request(method, params, options)) as T;
  };

  const loadChain = async (id: string) => {
    const chain = await request<Chain>("noxil.fallbacks.get", { agentId: id });
    if (!isChain(chain)) throw new Error(t("fallbacks.badReply"));
    setPrimary(chain.primary ?? "");
    setBackups(chain.fallbacks);
    setDirty(false);
    setResults({});
  };

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const list = await request<{ agents: Agent[]; defaultId: string }>("agents.list");
      if (!Array.isArray(list?.agents)) throw new Error(t("fallbacks.badReply"));
      setAgents(list.agents);
      const first = agentId() || list.defaultId || list.agents[0]?.id || "";
      setAgentId(first);
      const catalog = await request<{ models: Choice[] }>("models.list");
      if (!Array.isArray(catalog?.models)) throw new Error(t("fallbacks.badReply"));
      setModels([...new Set(catalog.models.map(chainId))]);
      if (first) await loadChain(first);
    } catch (err) {
      setError(t("fallbacks.loadError", { error: formatUiError(err) }));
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

  const edit = (fn: () => void) => {
    fn();
    setDirty(true);
    setSavedOk(false);
    setResults({});
  };
  const move = (i: number, d: number) =>
    edit(() => {
      const next = [...backups()];
      const j = i + d;
      if (j < 0 || j >= next.length) return;
      [next[i], next[j]] = [next[j]!, next[i]!];
      setBackups(next);
    });
  const available = () => models().filter((m) => m !== primary() && !backups().includes(m));

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const out = await request<Chain>("noxil.fallbacks.set", {
        agentId: agentId(),
        primary: primary() || null,
        fallbacks: backups(),
      });
      if (!isChain(out)) throw new Error(t("fallbacks.badReply"));
      setPrimary(out.primary ?? "");
      setBackups(out.fallbacks);
      setDirty(false);
      setSavedOk(true);
    } catch (err) {
      setError(t("fallbacks.saveError", { error: formatUiError(err) }));
    } finally {
      setSaving(false);
    }
  };

  // User-triggered only. Never called from load, save, or a timer.
  const runTest = async () => {
    setTesting(true);
    setError("");
    try {
      const out = await request<{ results: TestRow[] }>("noxil.fallbacks.test", { agentId: agentId() }, { timeoutMs: 120_000 });
      if (!Array.isArray(out?.results)) throw new Error(t("fallbacks.badReply"));
      setResults(Object.fromEntries(out.results.map((r) => [r.id, r])));
    } catch (err) {
      setError(t("fallbacks.testError", { error: formatUiError(err) }));
    } finally {
      setTesting(false);
    }
  };

  const resultLine = (id: string) => {
    const r = results()[id];
    if (!r) return null;
    return (
      <span class={{ "fb-result": true, "fb-result--ok": r.ok, "fb-result--bad": !r.ok }}>
        {r.ok ? t("fallbacks.ok", { ms: String(r.ms ?? 0) }) : t("fallbacks.failed", { error: r.error ?? "" })}
      </span>
    );
  };

  return (
    <noxil-fallbacks-page ref={ref}>
      <div class="fb-wrap">
        <header class="fb-head">
          <h1>{t("fallbacks.title")}</h1>
          <p>{t("fallbacks.intro")}</p>
        </header>
        <Show when={error()}>
          <div class="fb-banner" role="alert">{error()}</div>
          <div class="fb-actions">
            <button class="fb-btn fb-btn--ghost" type="button" onClick={() => void load()}>{t("fallbacks.retry")}</button>
          </div>
        </Show>
        <Show when={loading()}>
          <p class="fb-sub" role="status">{t("fallbacks.loading")}</p>
        </Show>
        <Show when={!loading() && !error() && agentId()}>
          <section class="fb-card">
            <Show when={agents().length > 1}>
              <label class="fb-field">
                {t("fallbacks.agent")}
                <select
                  class="fb-select"
                  value={agentId()}
                  onChange={(e) => {
                    setAgentId(e.currentTarget.value);
                    setSavedOk(false);
                    void loadChain(e.currentTarget.value).catch((err) => setError(t("fallbacks.loadError", { error: formatUiError(err) })));
                  }}
                >
                  <For each={agents()}>{(a) => <option value={a.id}>{a.name ?? a.id}</option>}</For>
                </select>
              </label>
            </Show>
            <label class="fb-field">
              {t("fallbacks.primary")}
              <select class="fb-select" value={primary()} onChange={(e) => edit(() => setPrimary(e.currentTarget.value))}>
                <option value="">{t("fallbacks.primaryNone")}</option>
                <For each={[...new Set([...(primary() ? [primary()] : []), ...models()])]}>{(m) => <option value={m}>{m}</option>}</For>
              </select>
              <Show when={results()[primary()]}>{resultLine(primary())}</Show>
            </label>
            <h2>{t("fallbacks.backups")}</h2>
            <Show when={backups().length} fallback={<p class="fb-sub">{t("fallbacks.noBackups")}</p>}>
              <ol class="fb-list">
                <For each={backups()}>
                  {(id, i) => (
                    <li class="fb-row">
                      <b>{id}</b>
                      <button class="fb-btn" type="button" aria-label={t("fallbacks.up")} disabled={i() === 0} onClick={() => move(i(), -1)}>↑</button>
                      <button class="fb-btn" type="button" aria-label={t("fallbacks.down")} disabled={i() === backups().length - 1} onClick={() => move(i(), 1)}>↓</button>
                      <button class="fb-btn" type="button" onClick={() => edit(() => setBackups(backups().filter((x) => x !== id)))}>{t("fallbacks.remove")}</button>
                      {resultLine(id)}
                    </li>
                  )}
                </For>
              </ol>
            </Show>
            <Show when={models().length} fallback={<p class="fb-sub">{t("fallbacks.noModels")}</p>}>
              <div class="fb-add">
                <select class="fb-select" aria-label={t("fallbacks.add")} value={adding()} onChange={(e) => setAdding(e.currentTarget.value)}>
                  <option value="">{t("fallbacks.addChoose")}</option>
                  <For each={available()}>{(m) => <option value={m}>{m}</option>}</For>
                </select>
                <button
                  class="fb-btn"
                  type="button"
                  disabled={!adding() || backups().length >= 16}
                  onClick={() => {
                    const id = adding();
                    edit(() => setBackups([...backups(), id]));
                    setAdding("");
                  }}
                >
                  {t("fallbacks.addButton")}
                </button>
              </div>
            </Show>
            <div class="fb-actions">
              <button class="fb-btn fb-btn--primary" type="button" disabled={!dirty() || saving()} onClick={() => void save()}>
                {saving() ? t("fallbacks.saving") : t("fallbacks.save")}
              </button>
            </div>
            <Show when={dirty()}><p class="fb-sub">{t("fallbacks.unsaved")}</p></Show>
            <Show when={savedOk() && !dirty()}><p class="fb-ok" role="status">{t("fallbacks.saved")}</p></Show>
          </section>
          <section class="fb-card">
            <div class="fb-note" role="note">{t("fallbacks.testNote")}</div>
            <p class="fb-sub">{t("fallbacks.testHint")}</p>
            <div class="fb-actions">
              <button class="fb-btn" type="button" disabled={testing() || dirty() || (!primary() && !backups().length)} onClick={() => void runTest()}>
                {testing() ? t("fallbacks.testing") : t("fallbacks.test")}
              </button>
            </div>
          </section>
        </Show>
      </div>
    </noxil-fallbacks-page>
  );
}
