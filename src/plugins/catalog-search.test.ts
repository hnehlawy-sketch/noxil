// Plugin catalog search tests cover family queries, score merging, and bounded results.
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  searchNoxHubPackages: vi.fn(),
}));

vi.mock("../infra/noxhub-packages.js", () => ({
  searchNoxHubPackages: mocks.searchNoxHubPackages,
}));

const { searchInstallablePluginPackages } = await import("./catalog-search.js");

function searchResult(name: string, family: "code-plugin" | "bundle-plugin", score: number) {
  return {
    score,
    package: {
      name,
      displayName: name,
      family,
      channel: "community" as const,
      isOfficial: false,
      createdAt: 1,
      updatedAt: 1,
    },
  };
}

describe("plugin catalog search", () => {
  beforeEach(() => {
    mocks.searchNoxHubPackages.mockReset();
  });

  it("queries both installable families and merges duplicate packages by best score", async () => {
    mocks.searchNoxHubPackages
      .mockResolvedValueOnce([
        searchResult("shared", "code-plugin", 4),
        searchResult("code-only", "code-plugin", 8),
      ])
      .mockResolvedValueOnce([
        searchResult("shared", "bundle-plugin", 9),
        searchResult("bundle-only", "bundle-plugin", 6),
      ]);

    const request = { query: "calendar", limit: 2, signal: new AbortController().signal };
    const results = await searchInstallablePluginPackages(request);

    expect(mocks.searchNoxHubPackages.mock.calls).toEqual(
      ["code-plugin", "bundle-plugin"].map((family) => [{ ...request, family }]),
    );
    expect(
      mocks.searchNoxHubPackages.mock.calls.every(([params]) => params.signal === request.signal),
    ).toBe(true);
    expect(results.map((entry) => [entry.package.name, entry.score])).toEqual([
      ["shared", 9],
      ["code-only", 8],
    ]);
    expect(results[0]?.package.family).toBe("bundle-plugin");
  });

  it("uses the default limit for invalid programmatic values", async () => {
    mocks.searchNoxHubPackages.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    await searchInstallablePluginPackages({ query: "calendar", limit: Number.NaN });

    const normalized = { query: "calendar", limit: 20, signal: undefined };
    expect(mocks.searchNoxHubPackages.mock.calls).toEqual(
      ["code-plugin", "bundle-plugin"].map((family) => [{ ...normalized, family }]),
    );
  });
});
