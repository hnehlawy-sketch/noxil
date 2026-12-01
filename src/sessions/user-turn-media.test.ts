import { describe, expect, it } from "vitest";
import { hasPersistedMedia } from "./user-turn-media.js";

describe("hasPersistedMedia", () => {
  it.each([
    ["facts-only", { __noxil: { media: [{ path: "/media/fact.png" }] } }],
    ["url-only", { __noxil: { media: [{ url: "https://example.test/image.png" }] } }],
    ["sparse", { __noxil: { media: [{}, { path: "/media/sparse.png" }] } }],
    ["type-only", { __noxil: { media: [{ contentType: "image/png" }] } }],
    ["media-only", { role: "user", content: "", __noxil: { media: [{ kind: "image" }] } }],
  ])("recognizes $0 persisted rows", (_name, message) => {
    expect(hasPersistedMedia(message)).toBe(true);
  });

  it("rejects empty and alignment-only rows", () => {
    expect(hasPersistedMedia({ MediaPath: "/media/legacy.png" })).toBe(false);
    expect(hasPersistedMedia({ role: "user", content: "" })).toBe(false);
    expect(hasPersistedMedia({ __noxil: { media: [{}] } })).toBe(false);
    expect(hasPersistedMedia({ __noxil: { media: [null] } })).toBe(false);
    expect(hasPersistedMedia({ __noxil: { media: [{ path: " ", contentType: "\t" }] } })).toBe(
      false,
    );
    expect(hasPersistedMedia({ __noxil: { media: [{ kind: "unknown" }] } })).toBe(false);
  });
});
