import { For, Show, createSignal } from "solid-js";
import { registerEliteEnglish } from "../../i18n/locales/en-elite.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import "./elite.css";

registerEnglishCatalog(registerEliteEnglish);

type Elite = { enabled: boolean; priority: string[]; unknownProviders?: string[] };
const isElite = (v: unknown): v is Elite => {
  const e = v as Partial<Elite> | null;
  return Boolean(e) && typeof e!.enabled === "boolean" && Array.isArray(e!.priority);
};

export function ElitePage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;

  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal("");
  const [enabled, setEnabled] = createSignal(false);
  const [priority, setPriority] = createSignal<string[]>([]);
  const [unknown, setUnknown] = createSignal<string[]>([]);
  const [providers, setProviders] = createSignal<string[]>([]);
  const [adding, setAdding] = createSignal("");
  const [dirty, setDirty] = createSignal(false);
  const [saving, setSaving] = createSignal(false);
  const [savedOk, setSavedOk] = createSignal(false);
  const [dragFrom, setDragFrom] = createSignal(-1);

  const request = async <T,>(method: string, params: Record<string, unknown> = {}) => {
    const client = snapshot().client;
    if (!client) throw new Error(t("elite.offline"));
    return (await client.request(method, params)) as T;
  };

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const [cfg, list] = await Promise.all([
        request<Elite>("noxil.elite.get"),
        request<{ providers?: { id: string }[] } | null>("noxil.providers.list").catch(() => null),
      ]);
      if (!isElite(cfg)) throw new Error(t("elite.badReply"));
      setEnabled(cfg.enabled);
      setPriority(cfg.priority);
      setUnknown(cfg.unknownProviders ?? []);
      setProviders((list?.providers ?? []).map((p) => p.id));
      setDirty(false);
    } catch (err) {
      setError(t("elite.loadError", { error: formatUiError(err) }));
    } finally {
      setLoading(false);
    }
  };
  let started = false;
  const ref = (_el: HTMLElement) => {
    if (!started) {
      started = true;
      queueMicrotask(() => void load());
    }
  };

  const edit = (fn: () => void) => {
    fn();
    setDirty(true);
    setSavedOk(false);
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= priority().length || from === to) return;
    const next = [...priority()];
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item!);
    edit(() => setPriority(next));
  };
  const available = () => providers().filter((id) => !priority().includes(id));

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const out = await request<Elite>("noxil.elite.set", { enabled: enabled(), priority: priority() });
      if (!isElite(out)) throw new Error(t("elite.badReply"));
      setEnabled(out.enabled);
      setPriority(out.priority);
      setUnknown(out.priority.filter((id) => providers().length > 0 && !providers().includes(id)));
      setDirty(false);
      setSavedOk(true);
    } catch (err) {
      setError(t("elite.saveError", { error: formatUiError(err) }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <noxil-elite-page ref={ref}>
      <div class="el-wrap">
        <header class="el-head">
          <h1>{t("elite.title")}</h1>
          <p>{t("elite.intro")}</p>
        </header>
        <Show when={error()}>
          <div class="el-banner" role="alert">{error()}</div>
          <div class="el-actions">
            <button class="el-btn" type="button" onClick={() => void load()}>{t("elite.retry")}</button>
          </div>
        </Show>
        <Show when={loading()}>
          <p class="el-sub" role="status">{t("elite.loading")}</p>
        </Show>
        <Show when={!loading() && !(error() && priority().length === 0 && !providers().length && !enabled())}>
          <section class="el-card">
            <label class="el-switch">
              <input type="checkbox" role="switch" checked={enabled()} onChange={(e) => edit(() => setEnabled(e.currentTarget.checked))} />
              <span>
                <b>{t("elite.toggle")}</b>
                <small>{enabled() ? t("elite.on") : t("elite.off")}</small>
              </span>
            </label>
          </section>
          <section class={["el-card", { "el-card--dim": !enabled() }]}>
            <h2>{t("elite.priority")}</h2>
            <p class="el-sub">{t("elite.priorityHint")}</p>
            <Show when={priority().length} fallback={<p class="el-sub">{t("elite.empty")}</p>}>
              <ol class="el-list">
                <For each={priority()}>
                  {(id, i) => (
                    <li
                      class={["el-row", { "el-row--gone": unknown().includes(id) }]}
                      draggable="true"
                      onDragStart={() => setDragFrom(i())}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        move(dragFrom(), i());
                        setDragFrom(-1);
                      }}
                    >
                      <span class="el-rank">{i() + 1}</span>
                      <b>{id}</b>
                      <Show when={unknown().includes(id)}>
                        <span class="el-gone" title={t("elite.removedHint")}>{t("elite.removed")}</span>
                      </Show>
                      <button class="el-btn" type="button" aria-label={t("elite.up")} disabled={i() === 0} onClick={() => move(i(), i() - 1)}>↑</button>
                      <button class="el-btn" type="button" aria-label={t("elite.down")} disabled={i() === priority().length - 1} onClick={() => move(i(), i() + 1)}>↓</button>
                      <button class="el-btn" type="button" onClick={() => edit(() => setPriority(priority().filter((x) => x !== id)))}>{t("elite.remove")}</button>
                    </li>
                  )}
                </For>
              </ol>
            </Show>
            <Show when={providers().length} fallback={<p class="el-sub">{t("elite.noProviders")}</p>}>
              <div class="el-add">
                <select class="el-select" aria-label={t("elite.add")} value={adding()} onChange={(e) => setAdding(e.currentTarget.value)}>
                  <option value="">{t("elite.addChoose")}</option>
                  <For each={available()}>{(id) => <option value={id}>{id}</option>}</For>
                </select>
                <button
                  class="el-btn"
                  type="button"
                  disabled={!adding() || priority().length >= 32}
                  onClick={() => {
                    const id = adding();
                    edit(() => setPriority([...priority(), id]));
                    setAdding("");
                  }}
                >
                  {t("elite.addButton")}
                </button>
              </div>
            </Show>
            <div class="el-actions">
              <button class="el-btn el-btn--primary" type="button" disabled={!dirty() || saving()} onClick={() => void save()}>
                {saving() ? t("elite.saving") : t("elite.save")}
              </button>
            </div>
            <Show when={dirty()}><p class="el-sub">{t("elite.unsaved")}</p></Show>
            <Show when={savedOk() && !dirty()}><p class="el-ok" role="status">{t("elite.saved")}</p></Show>
          </section>
          <p class="el-sub">{t("elite.keysNote")}</p>
        </Show>
      </div>
    </noxil-elite-page>
  );
}
