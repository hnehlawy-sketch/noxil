import { For, Show, createSignal } from "solid-js";
import { Icon } from "../../components/solid/icon.tsx";
import { registerVoiceEnglish } from "../../i18n/locales/en-voice.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import "./voice.css";

registerEnglishCatalog(registerVoiceEnglish);

type TtsStatus = { enabled?: boolean; provider?: string | null };
type TtsProviders = { providers?: { id: string; name: string; configured: boolean }[]; active?: string | null };
type Session = {
  selector: string;
  sessionId: string;
  title?: string;
  providerName?: string;
  startedAt: string;
  active: boolean;
  utteranceCount: number;
  hasSummary: boolean;
  overview?: string;
};

export function VoicePage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const connected = () => snapshot().phase === "connected" && Boolean(snapshot().client);

  const [loading, setLoading] = createSignal(true);
  const [status, setStatus] = createSignal<TtsStatus | null>(null);
  const [providers, setProviders] = createSignal<TtsProviders | null>(null);
  const [sessions, setSessions] = createSignal<Session[] | null>(null);
  const [error, setError] = createSignal("");
  const [saving, setSaving] = createSignal(false);
  let loaded = false;

  const request = async <T,>(method: string, params: Record<string, unknown> = {}) => {
    const client = snapshot().client;
    if (!client) throw new Error("offline");
    return (await client.request(method, params)) as T;
  };

  const load = async () => {
    if (!connected()) {
      setLoading(false);
      return;
    }
    setLoading(true);
    // Each source loads on its own: transcripts can be empty or unavailable while speech settings still work.
    const [s, p, tr] = await Promise.allSettled([
      request<TtsStatus>("tts.status"),
      request<TtsProviders>("tts.providers"),
      request<{ sessions?: Session[] }>("transcripts.list", { limit: 20 }),
    ]);
    if (s.status === "fulfilled") setStatus(s.value);
    if (p.status === "fulfilled") setProviders(p.value);
    if (tr.status === "fulfilled") setSessions(tr.value.sessions ?? []);
    const failed = [s, p].find((r) => r.status === "rejected") as PromiseRejectedResult | undefined;
    setError(failed ? t("voiceSettings.error", { error: formatUiError(failed.reason) }) : "");
    setLoading(false);
  };
  const ref = (_el: HTMLElement) => {
    if (!loaded) {
      loaded = true;
      queueMicrotask(() => void load());
    }
  };

  const save = async (fn: () => Promise<unknown>) => {
    setSaving(true);
    try {
      await fn();
      const [s, p] = await Promise.all([request<TtsStatus>("tts.status"), request<TtsProviders>("tts.providers")]);
      setStatus(s);
      setProviders(p);
      setError("");
    } catch (err) {
      setError(t("voiceSettings.saveError", { error: formatUiError(err) }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <noxil-voice-page ref={ref}>
      <div class="vo-wrap">
        <header class="vo-head">
          <div>
            <h1>{t("voiceSettings.title")}</h1>
            <p>{t("voiceSettings.intro")}</p>
          </div>
          <button class="vo-btn" type="button" onClick={() => void load()} disabled={loading()}>
            <Icon name="refresh" />
            {t("voiceSettings.refresh")}
          </button>
        </header>
        <Show when={error()}>
          <p class="vo-error" role="alert">{error()}</p>
        </Show>
        <div class="vo-grid">
          <section class="vo-card">
            <h2>{t("voiceSettings.speech")}</h2>
            <Show when={!loading()} fallback={<div class="vo-skel" aria-hidden="true" />}>
              <Show when={status()}>
                <label class="vo-row vo-switch">
                  <span>{status()?.enabled ? t("voiceSettings.speechOn") : t("voiceSettings.speechOff")}</span>
                  <input
                    type="checkbox"
                    role="switch"
                    checked={Boolean(status()?.enabled)}
                    disabled={saving()}
                    onChange={(e) => void save(() => request(e.currentTarget.checked ? "tts.enable" : "tts.disable"))}
                  />
                  <i />
                </label>
                <Show
                  when={(providers()?.providers ?? []).length > 0}
                  fallback={<p class="vo-sub">{t("voiceSettings.noProviders")}</p>}
                >
                  <label class="vo-row">
                    <span>{t("voiceSettings.provider")}</span>
                    <select
                      class="vo-select"
                      disabled={saving()}
                      value={providers()?.active ?? ""}
                      onChange={(e) => void save(() => request("tts.setProvider", { provider: e.currentTarget.value }))}
                    >
                      <For each={providers()?.providers ?? []}>
                        {(p) => (
                          <option value={p.id} selected={p.id === providers()?.active}>
                            {p.name} ({p.configured ? t("voiceSettings.configured") : t("voiceSettings.notConfigured")})
                          </option>
                        )}
                      </For>
                    </select>
                  </label>
                </Show>
              </Show>
            </Show>
          </section>
          <section class="vo-card">
            <h2>{t("voiceSettings.meetings")}</h2>
            <Show when={!loading()} fallback={<div class="vo-skel" aria-hidden="true" />}>
              <Show
                when={(sessions() ?? []).length > 0}
                fallback={
                  <div class="vo-empty">
                    <b>{t("voiceSettings.meetingsEmpty")}</b>
                    <span class="vo-sub">{t("voiceSettings.meetingsEmptyHint")}</span>
                  </div>
                }
              >
                <ul class="vo-list">
                  <For each={sessions() ?? []}>
                    {(s) => (
                      <li class="vo-item">
                        <b>{s.title || s.providerName || s.sessionId}</b>
                        <span class="vo-sub">
                          {new Date(s.startedAt).toLocaleString()} · {t("voiceSettings.utterances", { count: String(s.utteranceCount) })}
                          <Show when={s.active}> · {t("voiceSettings.live")}</Show>
                        </span>
                        <span class="vo-sub">{s.overview || (s.hasSummary ? "" : t("voiceSettings.noSummary"))}</span>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </Show>
          </section>
        </div>
      </div>
    </noxil-voice-page>
  );
}
