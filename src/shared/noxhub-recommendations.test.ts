import { describe, expect, it } from "vitest";
import {
  NOXHUB_RECOMMENDATIONS_CHANNEL_DATA_KEY,
  type NoxHubRecommendation,
  readNoxHubRecommendation,
  readNoxHubRecommendations,
} from "./noxhub-recommendations.js";

describe("readNoxHubRecommendations", () => {
  it("keeps Unicode limits and normalized URLs when reading a card", () => {
    const card = {
      type: "noxhub",
      id: "@noxil/calendar",
      name: "🌙".repeat(120),
      installed: false,
      official: true,
      kind: "skill",
      registry: " https://nox\nhub.invalid ",
      skillRef: "@noxil/calendar",
      iconUrl: " https://example.com/icon.svg ",
    };
    expect(readNoxHubRecommendation(card)).toEqual({
      ...card,
      registry: "https://noxhub.invalid",
      iconUrl: "https://example.com/icon.svg",
    });
    for (const invalid of [
      { ...card, name: "🌙".repeat(121) },
      { ...card, description: "🌙".repeat(241) },
      { ...card, iconUrl: "/relative.svg" },
      { ...card, registry: "not a URL" },
      { ...card, pluginId: "unexpected" },
      { ...card, skillRef: "@noxil/other" },
    ]) {
      expect(readNoxHubRecommendation(invalid)).toBeUndefined();
    }
  });

  it("preserves accepted and rejected cards and their serialized field order", () => {
    const plugin = {
      type: "noxhub",
      id: `ch_${"p".repeat(300)}`,
      name: "Calendar",
      installed: false,
      official: true,
      kind: "plugin",
    } satisfies NoxHubRecommendation;
    const skill = {
      type: "noxhub",
      id: "@noxil/calendar",
      name: "Calendar skill",
      installed: true,
      official: true,
      kind: "skill",
      registry: "https://noxhub.invalid",
      skillRef: "@noxil/calendar",
    } satisfies NoxHubRecommendation;
    const cases: Array<{ value: unknown; expected: NoxHubRecommendation[] }> = [
      { value: undefined, expected: [] },
      { value: null, expected: [] },
      { value: [], expected: [] },
      { value: [plugin, skill, plugin], expected: [plugin, skill, plugin] },
      { value: [plugin, skill, plugin, skill], expected: [] },
      // Plugin cards carry the registry's official flag; skill cards stay official-only.
      { value: [{ ...plugin, official: false }], expected: [{ ...plugin, official: false }] },
      { value: [{ ...plugin, official: "yes" }], expected: [] },
      { value: [{ ...skill, official: false }], expected: [] },
      { value: [{ ...plugin, extra: true }], expected: [] },
      { value: [{ ...skill, skillRef: "@another/calendar" }], expected: [] },
    ];
    const read = (value: unknown) =>
      readNoxHubRecommendations({ [NOXHUB_RECOMMENDATIONS_CHANNEL_DATA_KEY]: value });
    for (const { value, expected } of cases) {
      const cards = read(value);
      expect(cards).toEqual(expected);
      expect(JSON.stringify(cards)).toBe(JSON.stringify(expected));
    }

    expect(readNoxHubRecommendations(undefined)).toEqual([]);
  });
});
