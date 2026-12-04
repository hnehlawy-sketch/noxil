import { Show, createSignal } from "solid-js";
import { registerSandboxEnglish } from "../../i18n/locales/en-sandbox.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import "./sandbox.css";

registerEnglishCatalog(registerSandboxEnglish);

type Status = {
  available: boolean;
  docker: { state: string; version?: string };
  config: { mode: string; backend: string | null; workspaceAccess: string | null };
  state: "unavailable" | "off" | "active";
};
const isStatus = (v: unknown): v is Status => {
  const s = v as Partial<Status> | null;
  return Boolean(s) && typeof s!.state === "string" && Boolean(s!.docker) && Boolean(s!.config);
};

export function SandboxPage() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal("");
  const [status, setStatus] = createSignal<Status | null>(null);
  let started = false;

  const load = async () => {
    const client = snapshot().client;
    setLoading(true);
    setError("");
    try {
      if (!client) throw new Error(t("sandbox.offline"));
      const res = await client.request("noxil.sandbox.status", {});
      if (!isStatus(res)) throw new Error("bad reply");
      setStatus(res);
    } catch (err) {
      setError(t("sandbox.error", { error: formatUiError(err) }));
    } finally {
      setLoading(false);
    }
  };
  const ref = (_el: HTMLElement) => {
    if (started) return;
    started = true;
    queueMicrotask(() => void load());
  };

  const dockerText = (s: Status) =>
    s.docker.state === "ready"
      ? s.docker.version
        ? t("sandbox.dockerVersion", { version: s.docker.version })
        : t("sandbox.dockerReady")
      : s.docker.state === "not-installed"
        ? t("sandbox.dockerMissing")
        : s.docker.state === "daemon-down"
          ? t("sandbox.dockerStopped")
          : t("sandbox.dockerOther");
  const unavailableHint = (s: Status) =>
    s.docker.state === "not-installed"
      ? t("sandbox.dockerNotInstalled")
      : s.docker.state === "daemon-down"
        ? t("sandbox.dockerDown")
        : t("sandbox.dockerUnknown");
  const modeText = (m: string) => (m === "all" ? t("sandbox.modeAll") : m === "non-main" ? t("sandbox.modeNonMain") : t("sandbox.modeOff"));
  const accessText = (a: string | null) =>
    a === "rw" ? t("sandbox.accessRw") : a === "ro" ? t("sandbox.accessRo") : a === "none" ? t("sandbox.accessNone") : t("sandbox.accessUnset");

  return (
    <noxil-sandbox-page ref={ref}>
      <div class="sb-wrap">
        <header class="sb-head">
          <div>
            <h1>{t("sandbox.title")}</h1>
            <p>{t("sandbox.intro")}</p>
          </div>
          <button class="sb-btn" type="button" onClick={() => void load()} disabled={loading()}>
            {t("sandbox.refresh")}
          </button>
        </header>
        <Show when={error()}>
          <p class="sb-error" role="alert">{error()}</p>
        </Show>
        <Show when={loading() && !status()}>
          <div class="sb-skel" role="status" aria-label={t("sandbox.loading")} />
        </Show>
        <Show when={status()}>
          {(s) => (
            <>
              <section class={`sb-card sb-card--${s().state}`} role="status">
                <h2>
                  {s().state === "active" ? t("sandbox.stateActive") : s().state === "off" ? t("sandbox.stateOff") : t("sandbox.stateUnavailable")}
                </h2>
                <p>
                  {s().state === "active"
                    ? t("sandbox.activeBody")
                    : s().state === "off"
                      ? t("sandbox.offBody")
                      : `${t("sandbox.unavailableBody")} ${unavailableHint(s())}`}
                </p>
              </section>
              <section class="sb-card">
                <dl class="sb-rows">
                  <div class="sb-row"><dt>{t("sandbox.docker")}</dt><dd>{dockerText(s())}</dd></div>
                  <div class="sb-row"><dt>{t("sandbox.mode")}</dt><dd>{modeText(s().config.mode)}</dd></div>
                  <div class="sb-row"><dt>{t("sandbox.backend")}</dt><dd dir="auto">{s().config.backend ?? t("sandbox.backendNone")}</dd></div>
                  <div class="sb-row"><dt>{t("sandbox.access")}</dt><dd>{accessText(s().config.workspaceAccess)}</dd></div>
                </dl>
                <p class="sb-note">{t("sandbox.changeNote")}</p>
              </section>
            </>
          )}
        </Show>
      </div>
    </noxil-sandbox-page>
  );
}
