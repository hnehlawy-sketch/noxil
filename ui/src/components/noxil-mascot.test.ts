/* @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { resolveThemeBranding } from "../../../packages/gateway-protocol/src/theme.ts";
import { setCurrentThemeBranding } from "../app/theme-branding.ts";
import { waitForSolid } from "../test-helpers/solid-settle.ts";
import "./noxil-mascot.tsx";

beforeEach(() => {
  setCurrentThemeBranding(resolveThemeBranding({ mascot: "claw", critters: [] }));
});

afterEach(() => {
  document.body.replaceChildren();
  delete document.documentElement.dataset.themeMascot;
  setCurrentThemeBranding(resolveThemeBranding({ mascot: "claw", critters: [] }));
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mountMascot(attributes: Record<string, string> = {}) {
  const mascot = document.createElement("noxil-mascot");
  for (const [name, value] of Object.entries(attributes)) {
    mascot.setAttribute(name, value);
  }
  document.body.append(mascot);
  return mascot;
}

it("renders the Noxil N mark with a ground and per-instance gradient ids", async () => {
  const first = mountMascot({ size: "48" });
  const second = mountMascot({ size: "48" });
  await waitForSolid(() => expect(first.querySelector(".gateway-mascot__n")).not.toBeNull());
  expect(first.querySelector(".noxil-mascot__mark")).not.toBeNull();
  expect(first.querySelector(".noxil-mascot__ground")).not.toBeNull();
  expect(first.querySelectorAll(".gateway-mascot__streak")).not.toHaveLength(0);
  const firstGradient = first.querySelectorAll("linearGradient")[0]!.id;
  const secondGradient = second.querySelectorAll("linearGradient")[0]!.id;
  expect(firstGradient).not.toBe(secondGradient);
  expect(first.querySelector(".gateway-mascot__n")!.getAttribute("stroke")).toContain(
    firstGradient.replace("-streak", "-outline"),
  );
  expect(first.style.getPropertyValue("--noxil-mascot-size")).toBe("48px");
});

it("replaces the mark with a same-size neutral icon and restores it on theme changes", async () => {
  const warning = vi.spyOn(console, "warn");
  const mascot = mountMascot({ size: "48" });
  await waitForSolid(() => expect(mascot.querySelector(".gateway-mascot__n")).not.toBeNull());

  setCurrentThemeBranding(resolveThemeBranding({ mascot: "none", critters: [] }));
  document.documentElement.dataset.themeMascot = "none";
  await waitForSolid(() => expect(mascot.querySelector(".noxil-mascot__mark")).toBeNull());
  expect(mascot.querySelector(".noxil-mascot--neutral svg")).not.toBeNull();
  expect(mascot.style.getPropertyValue("--noxil-mascot-size")).toBe("48px");

  setCurrentThemeBranding(resolveThemeBranding({ mascot: "claw", critters: [] }));
  document.documentElement.dataset.themeMascot = "claw";
  await waitForSolid(() => expect(mascot.querySelector(".gateway-mascot__n")).not.toBeNull());
  expect(mascot.querySelector(".noxil-mascot--neutral")).toBeNull();
  expect(warning.mock.calls.flat().join(" ")).not.toContain("STRICT_READ_UNTRACKED");
});

it("maps moods onto mark poses", async () => {
  const mascot = mountMascot();
  const pose = () => mascot.querySelector(".noxil-mascot__mark")!.getAttribute("data-pose");
  await waitForSolid(() => expect(pose()).toBe("rest"));
  for (const [mood, expected] of [
    ["working", "busy"],
    ["thinking", "busy"],
    ["sad", "error"],
    ["happy", "updated"],
    ["celebrating", "updated"],
    ["idle", "rest"],
  ] as const) {
    mascot.setAttribute("mood", mood);
    await waitForSolid(() => expect(pose()).toBe(expected));
  }
});

it("pauses motion while the document is hidden and resumes on return", async () => {
  const visibility = vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
  const mascot = mountMascot();
  await waitForSolid(() => expect(mascot.querySelector(".gateway-mascot__n")).not.toBeNull());
  expect(mascot.hasAttribute("data-paused")).toBe(false);

  visibility.mockReturnValue("hidden");
  document.dispatchEvent(new Event("visibilitychange"));
  await waitForSolid(() => expect(mascot.hasAttribute("data-paused")).toBe(true));

  visibility.mockReturnValue("visible");
  document.dispatchEvent(new Event("visibilitychange"));
  await waitForSolid(() => expect(mascot.hasAttribute("data-paused")).toBe(false));

  mascot.remove();
  document.dispatchEvent(new Event("visibilitychange"));
});

it("reflects the tease attribute onto the mark", async () => {
  const mascot = mountMascot({ tease: "" });
  await waitForSolid(() =>
    expect(mascot.querySelector(".noxil-mascot__mark")!.getAttribute("data-tease")).toBe("true"),
  );
});
