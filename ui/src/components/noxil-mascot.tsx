import { createEffect } from "solid-js";
import { createIntersectionObserver } from "../lib/reactive/observers.ts";
import { createDocumentVisibility } from "../lib/reactive/platform.ts";
import { themeBrandingProjection } from "../lib/reactive/theme-branding.ts";
import { defineSolidBridge } from "../lib/solid-bridge.ts";
import { ThemeBrandIcon } from "./theme-brand-icon.tsx";
import "./noxil-mascot.css";

export const MASCOT_MOODS = [
  "idle",
  "curious",
  "thinking",
  "working",
  "happy",
  "celebrating",
  "sad",
  "sleepy",
  "attentive",
] as const;
export type MascotMood = (typeof MASCOT_MOODS)[number];
type MarkPose = "rest" | "busy" | "error" | "updated";

type Props = { mood: MascotMood; size: number; tease: boolean };
const moods = new Set<MascotMood>(MASCOT_MOODS);

/** Moods map onto the N mark poses the layout stylesheet animates. */
function markPose(mood: MascotMood): MarkPose {
  switch (mood) {
    case "thinking":
    case "working":
      return "busy";
    case "sad":
      return "error";
    case "happy":
    case "celebrating":
      return "updated";
    default:
      return "rest";
  }
}

/* Light streaks sheaf behind the N outline (design handoff anatomy). */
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

let figureSequence = 0;

defineSolidBridge<Props>(
  "noxil-mascot",
  (props, host) => {
    host.setAttribute("aria-hidden", "true");
    const branding = themeBrandingProjection;
    const mood = () => (moods.has(props.mood) ? props.mood : "idle");
    const size = () => (Number.isFinite(props.size) && props.size > 0 ? props.size : 120);
    // Gradient ids must be unique per instance: duplicated ids silently bind
    // every figure to the first one's defs and break when it unmounts.
    const figureId = `noxil-mascot-${(figureSequence += 1)}`;

    createEffect(
      () => size(),
      (current) => {
        host.style.setProperty("--noxil-mascot-size", `${current}px`);
      },
    );

    // CSS motion keeps running offscreen otherwise; pause it while hidden.
    const documentVisible = createDocumentVisibility();
    let visible = typeof IntersectionObserver === "undefined";
    const syncPaused = () => {
      host.toggleAttribute("data-paused", !(visible && documentVisible()));
    };
    createIntersectionObserver(
      () => [host],
      (entries) => {
        visible = entries.some((entry) => entry.isIntersecting);
        syncPaused();
      },
    );
    createEffect(
      () => documentVisible(),
      () => {
        syncPaused();
      },
    );

    return (
      <>
        {branding.read().brandIcon === "claw" ? (
          <span
            class="gateway-mascot noxil-mascot__mark"
            data-pose={markPose(mood())}
            data-tease={props.tease ? "true" : undefined}
          >
            <span class="gateway-mascot__ground noxil-mascot__ground" />
            <svg
              class="gateway-mascot__figure noxil-mascot__figure"
              viewBox="-30 -14 160 140"
            >
              <defs>
                <linearGradient
                  id={`${figureId}-streak`}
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
                  id={`${figureId}-outline`}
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
              <g stroke={`url(#${figureId}-streak)`}>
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
                stroke={`url(#${figureId}-outline)`}
                stroke-width="3.2"
                stroke-linejoin="round"
              />
            </svg>
          </span>
        ) : (
          <span class="noxil-mascot--neutral">
            <ThemeBrandIcon branding={branding.read()} />
          </span>
        )}
      </>
    );
  },
  {
    properties: {
      mood: { default: "idle", reflect: true },
      size: { default: 120, type: Number },
      tease: { default: false, type: Boolean },
    },
  },
);
