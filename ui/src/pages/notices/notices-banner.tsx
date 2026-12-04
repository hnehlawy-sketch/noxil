import { For, Show, createSignal } from "solid-js";
import { projectGateway } from "../../lib/reactive/application.ts";
import { useApplication } from "../../lib/reactive/context.ts";
import { t } from "../../lib/reactive/i18n.ts";
import "./notices.css";

type Notice = { id: string; text: string };

// Known notices get a translated line; any other notice shows the gateway's own text.
const KNOWN: Record<string, string> = { "legacy-state-copy": "overviewPage.noticeLegacyCopy" };

export function NoticesBanner() {
  const context = useApplication();
  const gateway = projectGateway(context.gateway);
  const snapshot = () => gateway.read().snapshot;
  const [items, setItems] = createSignal<Notice[]>([]);
  let started = false;

  const request = async <T,>(method: string, params: Record<string, unknown> = {}) => {
    const client = snapshot().client;
    if (!client) throw new Error("offline");
    return (await client.request(method, params)) as T;
  };
  const load = async () => {
    try {
      const res = await request<{ notices?: Notice[] } | Notice[] | null>("noxil.notices.list");
      const list = Array.isArray(res) ? res : (res?.notices ?? []);
      setItems(list.filter((n) => n && typeof n.id === "string" && typeof n.text === "string"));
    } catch {
      // Older gateways have no notices: show nothing.
      setItems([]);
    }
  };
  const dismiss = async (n: Notice) => {
    setItems(items().filter((x) => x.id !== n.id));
    try {
      await request("noxil.notices.dismiss", { id: n.id });
    } catch {
      // It will show again next load if the gateway did not record it.
    }
  };
  const ref = (_el: HTMLElement) => {
    if (started) return;
    started = true;
    queueMicrotask(() => void load());
  };
  return (
    <div class="nt-root" ref={ref}>
      <Show when={items().length > 0}>
        <div class="nt-stack" role="region" aria-live="polite">
          <For each={items()}>
            {(n) => (
              <p class="nt-note" role="status">
                <span dir="auto">{KNOWN[n.id] ? t(KNOWN[n.id]) : n.text}</span>
                <button class="nt-x" type="button" onClick={() => void dismiss(n)}>
                  {t("overviewPage.noticeDismiss")}
                </button>
              </p>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
