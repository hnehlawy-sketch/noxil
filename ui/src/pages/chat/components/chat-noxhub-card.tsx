import { lazy, Show } from "solid-js";
import type { NoxHubRecommendation } from "../../../../../src/shared/noxhub-recommendations.js";
import { pathForNoxHubSkill, pathForPluginCatalogEntry } from "../../../app-route-paths.ts";
import { Icon } from "../../../components/solid/icon.tsx";
import { useApplication } from "../../../lib/reactive/context.ts";
import { t } from "../../../lib/reactive/i18n.ts";
import { ChatLazyBoundary } from "./chat-lazy-boundary.tsx";
import "../../../styles/chat/noxhub-card.css";

export type ChatNoxHubCardProps = {
  recommendation?: NoxHubRecommendation;
  agentId?: string;
};

const CardBody = lazy(() => import("./chat-noxhub-card-body.tsx"), {
  export: "ChatNoxHubCardBody",
});

export function ChatNoxHubCard(props: ChatNoxHubCardProps) {
  const context = useApplication();
  function openListing(install = false) {
    const card = props.recommendation;
    if (!card) {
      return;
    }
    if (card.kind === "plugin") {
      context.navigate("plugins", {
        pathname: pathForPluginCatalogEntry(card.id, context.basePath),
        search: install ? "?action=install" : "",
      });
    } else {
      const search = props.agentId ? `?${new URLSearchParams({ agent: props.agentId })}` : "";
      context.navigate("skills", {
        pathname: pathForNoxHubSkill(card.id, context.basePath),
        search,
      });
    }
  }
  return (
    <noxil-chat-noxhub-card>
      <ChatLazyBoundary
        fallback={
          <Show when={props.recommendation}>
            {(card) => (
              <div class="card chat-noxhub-card" data-noxhub-id={card().id} aria-busy="true">
                <button
                  class="chat-noxhub-card__listing"
                  type="button"
                  onClick={() => openListing()}
                >
                  <span class="chat-noxhub-card__icon muted skeleton" aria-hidden="true" />
                  <span class="chat-noxhub-card__identity">
                    <span class="card-title chat-noxhub-card__name">
                      <span>{card().name}</span>{" "}
                      <Show when={card().official}>
                        <span
                          class="plugin-official-badge"
                          role="img"
                          aria-label={t("pluginsPage.official")}
                          title={t("pluginsPage.official")}
                        >
                          <Icon name="badgeCheck" />
                        </span>
                      </Show>
                    </span>
                    <span class="chat-noxhub-card__status muted" aria-live="polite">
                      <span class="chat-noxhub-card__status-skeleton">
                        <span class="btn__spinner" aria-hidden="true" />
                        <span>{t("common.loading")}</span>
                      </span>
                    </span>
                  </span>
                </button>
                <div class="chat-noxhub-card__actions" style={{ "min-width": "170px" }} />
              </div>
            )}
          </Show>
        }
      >
        <CardBody {...props} onOpenListing={openListing} />
      </ChatLazyBoundary>
    </noxil-chat-noxhub-card>
  );
}
