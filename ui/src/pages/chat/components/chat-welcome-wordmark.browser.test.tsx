import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { mountSolid } from "../../../test-helpers/mount-solid.ts";
import { ChatWelcome } from "./chat-welcome.tsx";
import baseCss from "../../../styles/base.css?inline";
import composerCss from "../../../styles/chat/composer.css?inline";
import avatarCss from "../../../styles/identity-avatar.css?inline";

it.each([390, 1280])(
  "shows the N mark once with the name as a wordmark at %i px, even with a configured avatar",
  async (viewportWidth) => {
    await page.viewport(viewportWidth, 900);
    const imageUrl = URL.createObjectURL(
      new Blob(
        [
          `<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96"><rect width="100%" height="100%" fill="teal"/></svg>`,
        ],
        { type: "image/svg+xml" },
      ),
    );
    const { container, unmount } = mountSolid(() => (
      <>
        <style>{`${baseCss}${composerCss}${avatarCss}`}</style>
        <ChatWelcome
          assistantName="Synthetic Guide"
          assistantAvatar={null}
          assistantAvatarUrl={imageUrl}
          onDraftChange={() => undefined}
          onSend={() => undefined}
        />
      </>
    ));
    try {
      // The hero carries the single large mark; the identity block is a wordmark
      // only, so a configured avatar must not add a second portrait here.
      expect(container.querySelector(".agent-chat__welcome-avatar")).toBeNull();
      const name = container.querySelector<HTMLElement>(
        ".agent-chat__welcome-identity-copy > h2",
      )!;
      expect(name).not.toBeNull();
      expect(name.textContent?.trim()).toBe("Synthetic Guide");
      expect(name.classList.contains("sr-only")).toBe(false);
      const box = name.getBoundingClientRect();
      expect(box.width).toBeGreaterThan(0);
      expect(box.height).toBeGreaterThan(0);
    } finally {
      unmount();
      URL.revokeObjectURL(imageUrl);
    }
  },
);
