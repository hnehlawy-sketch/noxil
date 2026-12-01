import type { JSX } from "@solidjs/web";
import type { ControlUiSessionPullRequest } from "../../../src/gateway/control-ui-contract.js";
import type { ControlUiSurfaceProps } from "../../../src/plugin-sdk/control-ui.js";
import type { NoxHubRecommendation } from "../../../src/shared/noxhub-recommendations.js";
import type { ApplicationGateway } from "../app/gateway.ts";
import type { LobsterPetProps } from "../components/lobster-pet-contract.ts";
import type { MascotMood } from "../components/noxil-mascot.tsx";
import type { MessageActionDetails } from "../pages/chat/components/chat-message-markdown.types.ts";
export type { JSX } from "@solidjs/web";

// Keep ambient tag contracts independent of renderer modules: SDK declarations include this file.
type LegacyAttributes<T extends HTMLElement> = JSX.HTMLAttributes<T> & JSX.Properties<T>;
type DockElementAttributes = JSX.HTMLAttributes<HTMLElement> & {
  [key: `prop:${string}`]: unknown;
};
type Tooltip = HTMLElementTagNameMap["noxil-tooltip"];

export type ElementProperties<T> = { [Key in keyof T as `prop:${string & Key}`]?: T[Key] };
type ChatCiProperties = {
  gateway?: ApplicationGateway;
  pullRequest?: ControlUiSessionPullRequest;
  sessionKey: string;
  presented: boolean;
  inline?: boolean;
  // Match the native menu registry without pulling renderer modules into SDK declarations.
  controls?: {
    readonly elements: ReadonlySet<HTMLElement>;
    ref(this: void): (element: HTMLElement) => void;
  };
};
type PluginViewProperties = {
  [Surface in keyof ControlUiSurfaceProps]: {
    "prop:surface": Surface;
    "prop:props": ControlUiSurfaceProps[Surface];
  };
}[keyof ControlUiSurfaceProps];

declare module "@solidjs/web" {
  namespace JSX {
    interface EventHandlersElement<T> {
      "onNoxil-composer-dismiss-invocations"?: EventHandlerUnion<T, CustomEvent>;
    }
    interface ExplicitProperties {
      messageActions: MessageActionDetails | null | undefined;
    }
    interface IntrinsicElements {
      "noxil-activity-page": HTMLAttributes<HTMLElement>;
      "noxil-cron-scratch-editor": HTMLAttributes<HTMLElement>;
      "noxil-ip-location": HTMLAttributes<HTMLElement>;
      "noxil-home-session": HTMLAttributes<HTMLElement>;
      "noxil-session-owner-chip": HTMLAttributes<HTMLElement> & {
        size?: "row" | "header";
        attribution?: "created" | "owned" | "archived";
      };
      "noxil-elapsed-time": HTMLAttributes<HTMLElement>;
      "noxil-chat-tool-output": HTMLAttributes<HTMLElement>;
      "noxil-chat-sent-comments": HTMLAttributes<HTMLElement>;
      "noxil-chat-sources": HTMLAttributes<HTMLElement>;
      "noxil-chat-summary-automations": HTMLAttributes<HTMLElement>;
      "noxil-chat-details-progress": HTMLAttributes<HTMLElement>;
      "noxil-microphone-activity": HTMLAttributes<HTMLElement>;
      "noxil-chat-tool-content": HTMLAttributes<HTMLElement>;
      "noxil-chat-tool-raw": HTMLAttributes<HTMLElement>;
      "noxil-chat-tool-outcome": HTMLAttributes<HTMLElement>;
      "noxil-chat-tool-card": HTMLAttributes<HTMLElement>;
      "noxil-chat-tool-icon": HTMLAttributes<HTMLElement>;
      "noxil-chat-tool-reviews": HTMLAttributes<HTMLElement>;
      "noxil-chat-tool-review-outcome": HTMLAttributes<HTMLElement>;
      "noxil-custodian-setup-card": HTMLAttributes<HTMLElement>;
      "noxil-agent-memory-panel": HTMLAttributes<HTMLElement>;
      "noxil-chat-ci-details": HTMLAttributes<HTMLElement> &
        ElementProperties<ChatCiProperties & { menuControls?: boolean }>;
      "noxil-chat-ci-automation": HTMLAttributes<HTMLElement> &
        ElementProperties<ChatCiProperties & { sessionId: string; menuPresentation?: boolean }>;
      "noxil-panel-empty-state": HTMLAttributes<HTMLElement>;
      "noxil-panel-loading-skeleton": HTMLAttributes<HTMLElement> & {
        compact?: string;
        overlay?: string;
      };
      "noxil-terminal-panel": DockElementAttributes & { fullscreen?: boolean };
      "noxil-browser-panel": DockElementAttributes;
      "noxil-link-reader-panel": DockElementAttributes;
      "noxil-appearance-background": HTMLAttributes<HTMLElement>;
      "noxil-config-page": HTMLAttributes<HTMLElement>;
      "noxil-sidebar-update-card": HTMLAttributes<HTMLElement>;
      "noxil-native-chrome-setup": HTMLAttributes<HTMLElement>;
      "noxil-theme-brand-icon": HTMLAttributes<HTMLElement>;
      "noxil-mcp-app-resources": HTMLAttributes<HTMLElement>;
      "noxil-mcp-app-context-strip": HTMLAttributes<HTMLElement>;
      "noxil-mcp-app-panel": HTMLAttributes<HTMLElement>;
      "noxil-meeting-capture-settings": HTMLAttributes<HTMLElement>;
      "noxil-session-storage-settings": HTMLAttributes<HTMLElement>;
      "noxil-talk-settings": HTMLAttributes<HTMLElement>;
      "noxil-memory-settings": HTMLAttributes<HTMLElement>;
      "noxil-memory-memories": HTMLAttributes<HTMLElement>;
      "noxil-modal-actions": HTMLAttributes<HTMLElement>;
      "noxil-templates-explore": HTMLAttributes<HTMLElement> & {
        "prop:onSelect"?: (
          entry: import("../pages/agents-home/templates-catalog-client.ts").TemplateCatalogEntry,
        ) => void;
      };
      "noxil-templates-catalog-dialog": HTMLAttributes<HTMLElement>;
      "noxil-github-identity": HTMLAttributes<HTMLElement>;
      "noxil-chat-permission-card": HTMLAttributes<HTMLElement>;
      "noxil-chat-run-failure-notice": HTMLAttributes<HTMLElement>;
      "noxil-chat-retry-status": HTMLAttributes<HTMLElement>;
      "noxil-session-diff-menu": HTMLAttributes<HTMLElement>;
      "noxil-mcp-servers-card": HTMLAttributes<HTMLElement>;
      "noxil-mcp-app-catalog": HTMLAttributes<HTMLElement> & { surface?: string };
      "noxil-update-run-view": HTMLAttributes<HTMLElement>;
      "noxil-plugins-page": HTMLAttributes<HTMLElement>;
      "noxil-dashboards-page": HTMLAttributes<HTMLElement>;
      "noxil-lobster-pet": HTMLAttributes<HTMLElement> & ElementProperties<LobsterPetProps>;
      // Each caller validates the picker option/callback pairing before the DOM boundary.
      "noxil-select-picker": HTMLAttributes<HTMLElementTagNameMap["noxil-select-picker"]> & {
        "prop:params": unknown;
      };
      "noxil-plugin-view": HTMLAttributes<HTMLElement> &
        PluginViewProperties & {
          "prop:defaultView": unknown;
          "prop:replacementCompanion"?: unknown;
          "prop:presented": boolean;
        };
      "noxil-message-reaction-picker": HTMLAttributes<HTMLElement>;
      "noxil-chat-noxhub-card": HTMLAttributes<HTMLElement> & {
        "prop:recommendation"?: NoxHubRecommendation;
        "prop:agentId"?: string;
      };
      "resizable-divider": Omit<HTMLAttributes<HTMLElement>, "onResize"> & {
        "prop:orientation"?: "horizontal" | "vertical";
        "prop:label": string;
        "prop:splitRatio": number;
        "prop:minRatio": number;
        "prop:maxRatio": number;
        "prop:measureRatio"?: () => number;
        "prop:measureSize"?: () => number;
        onResize: (event: CustomEvent<{ splitRatio: number }>) => void;
        "onResize-end"?: () => void;
      };
      "noxil-tooltip": HTMLAttributes<Tooltip> & {
        "prop:content"?: Tooltip["content"];
        "prop:describe"?: Tooltip["describe"];
        "prop:descriptionTarget"?: Tooltip["descriptionTarget"];
        "prop:pointerThrough"?: Tooltip["pointerThrough"];
        "prop:openOnClick"?: Tooltip["openOnClick"];
        "prop:disabled"?: Tooltip["disabled"];
        "prop:anchor"?: Tooltip["anchor"];
        "prop:placement"?: Tooltip["placement"];
        "prop:closeDelay"?: Tooltip["closeDelay"];
        "prop:hoverDismissDelay"?: Tooltip["hoverDismissDelay"];
        "prop:delay"?: Tooltip["delay"];
        "prop:autoSize"?: Tooltip["autoSize"];
        content?: string;
        disabled?: boolean;
        placement?: Tooltip["placement"];
        "open-on-click"?: boolean;
        "auto-size"?: boolean;
      };
      "noxil-viewer-facepile": HTMLAttributes<
        HTMLElementTagNameMap["noxil-viewer-facepile"]
      > &
        ElementProperties<
          Pick<
            HTMLElementTagNameMap["noxil-viewer-facepile"],
            | "staticParticipants"
            | "staticUsers"
            | "presencePayload"
            | "selfUser"
            | "selfInstanceId"
            | "sessionKey"
            | "excludeIdentities"
            | "totalCount"
            | "maxVisible"
            | "overflowInSlots"
            | "personActivity"
          >
        > & { variant?: "session" };
      "noxil-viewer-avatar": HTMLAttributes<HTMLElementTagNameMap["noxil-viewer-avatar"]> &
        ElementProperties<
          Pick<
            HTMLElementTagNameMap["noxil-viewer-avatar"],
            "identity" | "user" | "markAsViewer"
          >
        > & { variant?: HTMLElementTagNameMap["noxil-viewer-avatar"]["variant"] };
      "noxil-link-reader-hovercard-provider": HTMLAttributes<
        HTMLElementTagNameMap["noxil-link-reader-hovercard-provider"]
      > &
        ElementProperties<
          Pick<
            HTMLElementTagNameMap["noxil-link-reader-hovercard-provider"],
            | "client"
            | "readers"
            | "agentId"
            | "sessionKey"
            | "previewSeeds"
            | "pagePreviewContext"
            | "claimedReaders"
          >
        >;
      "noxil-chat-pdf-preview": HTMLAttributes<HTMLElement>;
      "noxil-chat-skill-learned-notice": HTMLAttributes<HTMLElement>;
      "noxil-agent-row-chip": HTMLAttributes<HTMLElement> & {
        "prop:agentId"?: string;
      };
      "noxil-systems-page": HTMLAttributes<HTMLElement>;
      "noxil-systems-sidebar": HTMLAttributes<
        HTMLElementTagNameMap["noxil-systems-sidebar"]
      > &
        ElementProperties<Pick<HTMLElementTagNameMap["noxil-systems-sidebar"], "controller">>;
      "noxil-mascot": LegacyAttributes<HTMLElement> & {
        mood?: MascotMood;
        "prop:size"?: number;
      };
    }
    interface SVGAttributes<T> {
      "xml:space"?: "default" | "preserve";
    }
  }
}
