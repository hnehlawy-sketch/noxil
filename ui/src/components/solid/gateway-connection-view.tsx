import type { JSX } from "@solidjs/web";
import { For, Show } from "solid-js";
import type { GatewayStatus } from "../../lib/gateway-status.ts";
import { t } from "../../lib/reactive/i18n.ts";

const wordmarkDarkText = new URL(
  "../../assets/brand/noxil-horizontal-dark-text.svg",
  import.meta.url,
).href;
const wordmarkLightText = new URL(
  "../../assets/brand/noxil-horizontal-light-text.svg",
  import.meta.url,
).href;

/** Cold connections use the real shell; presented conversations retain their own feedback. */
export function GatewayConnectionView(props: {
  kind: GatewayStatus;
  retryPending: boolean;
  hasFailedAttempt?: boolean;
  reconnectAt?: number;
  onRetry: () => void;
  onReload: () => Promise<boolean>;
}): JSX.Element {
  const state = () => {
    if (props.kind === "connecting" && props.hasFailedAttempt) {
      return "reconnecting";
    }
    if (props.kind === "offline" && props.reconnectAt !== undefined) {
      return "reconnecting";
    }
    if (props.kind === "offline" && props.retryPending) {
      return "connecting";
    }
    if (props.kind === "suspending") {
      return "pausing";
    }
    if (props.kind === "suspended") {
      return "paused";
    }
    if (props.kind === "reload-required") {
      return "reload";
    }
    return props.kind;
  };
  const busy = () => !["offline", "paused", "reload"].includes(state());
  const canRetry = () => state() === "offline" && !props.retryPending;
  // The mascot is the busy indicator; settled, it looks toward the button or up at the news.
  const pose = () =>
    busy() ? "busy" : state() === "offline" ? "error" : state() === "reload" ? "updated" : "rest";
  return (
    <section
      class="gateway-connection-view"
      aria-labelledby="gateway-connection-title"
      data-connection-state={state()}
    >
      <div class="gateway-connection-view__body">
        <GatewayMascot pose={pose()} />
        <h1 id="gateway-connection-title">{t("connection.workspace." + state() + ".title")}</h1>
        <p class="gateway-connection-view__description" role="status" aria-live="polite">
          {t("connection.workspace." + state() + ".description")}
        </p>
        <div class="gateway-connection-view__actions">
          <Show when={canRetry()}>
            <button class="btn primary" type="button" onClick={() => props.onRetry()}>
              {t("connection.workspace.tryAgain")}
            </button>
          </Show>
          <Show when={state() === "reload"}>
            <button class="btn primary" type="button" onClick={() => void props.onReload()}>
              {t("connection.workspace.reloadAction")}
            </button>
          </Show>
        </div>
      </div>
    </section>
  );
}

/** The Noxil N mark with its light streaks; the pose drives the animation in CSS. */
const NOXIL_STREAKS: ReadonlyArray<readonly [string, string]> = [
  ["M-56.0 -32.0C18.0 44.0 82.0 66.0 154.0 142.0", "1.6"],
  ["M-57.2 -26.8C18.0 43.2 82.0 66.8 155.6 136.0", "1.6"],
  ["M-58.4 -21.6C18.0 42.4 82.0 67.6 157.2 130.0", "1.6"],
  ["M-59.6 -16.4C18.0 41.6 82.0 68.4 158.8 124.0", "2.4"],
  ["M-60.8 -11.2C18.0 40.8 82.0 69.2 160.4 118.0", "2.4"],
  ["M-62.0 -6.0C18.0 40.0 82.0 70.0 162.0 112.0", "2.4"],
  ["M-63.2 -0.8C18.0 39.2 82.0 70.8 163.6 106.0", "2.4"],
  ["M-64.4 4.4C18.0 38.4 82.0 71.6 165.2 100.0", "2.4"],
  ["M-65.6 9.6C18.0 37.6 82.0 72.4 166.8 94.0", "1.6"],
  ["M-66.8 14.8C18.0 36.8 82.0 73.2 168.4 88.0", "1.6"],
  ["M-68.0 20.0C18.0 36.0 82.0 74.0 170.0 82.0", "1.6"],
];
function GatewayMascot(props: { pose: "busy" | "error" | "updated" | "rest" }): JSX.Element {
  return (
    <span class="gateway-mascot mount-fallback__mascot" data-pose={props.pose} aria-hidden="true">
      <span class="gateway-mascot__ground mount-fallback__mascot-ground" />
      <svg class="gateway-mascot__figure mount-fallback__mascot-figure" viewBox="-30 -14 160 140">
        <defs>
          <linearGradient
            id="gateway-mascot-streak"
            x1="-60"
            y1="0"
            x2="160"
            y2="110"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stop-color="#19c2f0" stop-opacity=".1" />
            <stop offset=".45" stop-color="#09b5ea" />
            <stop offset=".55" stop-color="#0a8fe0" />
            <stop offset="1" stop-color="#2f5bff" stop-opacity=".2" />
          </linearGradient>
          <linearGradient
            id="gateway-mascot-outline"
            x1="0"
            y1="0"
            x2="100"
            y2="110"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0" stop-color="#12307f" />
            <stop offset="1" stop-color="#1f56d6" />
          </linearGradient>
        </defs>
        <g stroke="url(#gateway-mascot-streak)">
          {NOXIL_STREAKS.map(([d, width], i) => (
            <path
              class="gateway-mascot__streak"
              style={{ "--k": String(i) }}
              d={d}
              stroke-width={width}
              stroke-linecap="round"
              fill="none"
            />
          ))}
        </g>
        <path
          class="gateway-mascot__n"
          d="M0 110V0H24L76 70V0H100V110H76L24 40V110Z"
          fill="none"
          stroke="url(#gateway-mascot-outline)"
          stroke-width="3.2"
          stroke-linejoin="round"
        />
      </svg>
    </span>
  );
}

export function GatewayWordmarkText(props: {
  class: string;
  fill: string;
  label: string;
}): JSX.Element {
  return (
    <svg
      class={props.class}
      viewBox="0 0 260 60"
      fill="none"
      role="img"
      aria-label={props.label}
    >
      <text
        x="4"
        y="44"
        font-family="Inter,'Segoe UI',system-ui,sans-serif"
        font-size="44"
        font-weight="300"
        letter-spacing="12"
        fill={props.fill}
      >
        NOXIL
      </text>
    </svg>
  );
}

export function GatewaySidebarSkeleton(): JSX.Element {
  return (
    <div class="sidebar-connection-skeleton" aria-hidden="true">
      <span class="sidebar-connection-skeleton__brand">
        <img class="sidebar-connection-skeleton__brand-light" src={wordmarkDarkText} alt="" />
        <img class="sidebar-connection-skeleton__brand-dark" src={wordmarkLightText} alt="" />
      </span>
      <div class="sidebar-connection-skeleton__rows">
        <For each={[0, 1, 2, 3]}>
          {() => (
            <span class="sidebar-connection-skeleton__row">
              <span />
              <span />
            </span>
          )}
        </For>
      </div>
    </div>
  );
}

export function GatewayIdentityPlaceholder(props: { kind: "agent" | "user" }): JSX.Element {
  return <span class="gateway-identity-placeholder" data-kind={props.kind} aria-hidden="true" />;
}
