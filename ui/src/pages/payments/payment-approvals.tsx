import { For, Show, createSignal } from "solid-js";
import { registerPaymentsEnglish } from "../../i18n/locales/en-payments.ts";
import { formatUiError } from "../../lib/format-error.ts";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { registerEnglishCatalog, t } from "../../lib/reactive/i18n.ts";
import "./payments.css";

registerEnglishCatalog(registerPaymentsEnglish);

type Pending = { id: string; signal: string; sample: string; createdAt: number };
type Done = { id: string; verdict: "allowed" | "denied" | "expired" };

const POLL_MS = 5_000;
const KNOWN = new Set(["card-number", "card-field", "purchase-button"]);

const kindLabel = (signal: string) =>
  t(`payments.kind_${KNOWN.has(signal) ? signal.replaceAll("-", "_") : "other"}`);

export function PaymentApprovals() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const [items, setItems] = createSignal<Pending[]>([]);
  const [done, setDone] = createSignal<Done[]>([]);
  const [busy, setBusy] = createSignal("");
  const [error, setError] = createSignal("");

  const request = async <T,>(method: string, params: Record<string, unknown> = {}) => {
    const client = snapshot().client;
    if (!client) throw new Error("offline");
    return (await client.request(method, params)) as T;
  };

  const refresh = async () => {
    if (!snapshot().client) return;
    try {
      const res = await request<{ pending?: Pending[] }>("noxil.payments.pending");
      setItems(Array.isArray(res?.pending) ? res.pending : []);
    } catch (err) {
      setError(t("payments.loadError", { error: formatUiError(err) }));
    }
  };

  const decide = async (item: Pending, allow: boolean) => {
    setBusy(item.id);
    setError("");
    try {
      await request(allow ? "noxil.payments.approve" : "noxil.payments.deny", { id: item.id });
      setItems(items().filter((x) => x.id !== item.id));
      setDone([...done(), { id: item.id, verdict: allow ? "allowed" : "denied" }]);
    } catch (err) {
      const text = formatUiError(err);
      if (/not_found|no pending/i.test(text)) {
        setItems(items().filter((x) => x.id !== item.id));
        setDone([...done(), { id: item.id, verdict: "expired" }]);
      } else {
        setError(t("payments.error", { error: text }));
      }
    } finally {
      setBusy("");
    }
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  const ref = (el: HTMLElement) => {
    if (timer !== undefined) return;
    queueMicrotask(() => void refresh());
    timer = setInterval(() => {
      // Stop polling once the card leaves the page.
      if (!el.isConnected) {
        clearInterval(timer);
        timer = undefined;
        return;
      }
      void refresh();
    }, POLL_MS);
  };

  return (
    <div class="pay-root" ref={ref}>
    <Show when={items().length > 0 || done().length > 0 || error()}>
      <div class="pay-stack" role="region" aria-live="assertive">
        <For each={items()}>
          {(item) => (
            <section class="pay-card" aria-labelledby={`pay-${item.id}`}>
              <span class="pay-tag">{t("payments.waiting")}</span>
              <h2 id={`pay-${item.id}`}>{t("payments.title")}</h2>
              <p>{t("payments.body")}</p>
              <dl class="pay-detail">
                <dt>{t("payments.action")}</dt>
                <dd>{kindLabel(item.signal)}</dd>
              </dl>
              <Show when={item.sample}>
                <code class="pay-sample" dir="auto">{item.sample}</code>
              </Show>
              <div class="pay-actions">
                <button class="pay-btn pay-btn--allow" type="button" disabled={busy() === item.id} onClick={() => void decide(item, true)}>
                  {busy() === item.id ? t("payments.working") : t("payments.allow")}
                </button>
                <button class="pay-btn" type="button" disabled={busy() === item.id} onClick={() => void decide(item, false)}>
                  {t("payments.deny")}
                </button>
              </div>
            </section>
          )}
        </For>
        <For each={done()}>
          {(d) => (
            <p class={d.verdict === "allowed" ? "pay-note pay-note--ok" : "pay-note"} role="status">
              {t(`payments.${d.verdict}`)}
            </p>
          )}
        </For>
        <Show when={error()}>
          <p class="pay-note pay-note--bad" role="alert">{error()}</p>
        </Show>
      </div>
    </Show>
    </div>
  );
}
