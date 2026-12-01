import { describe, expect, it } from "vitest";
import {
  registerNoxHubCatalogIconUrls,
  resolveNoxHubCatalogIconUrl,
} from "./catalog-icon-registry.js";

describe("NoxHub catalog icon registry", () => {
  it("only resolves exact HTTPS URLs learned from catalog responses", () => {
    registerNoxHubCatalogIconUrls([
      "https://cdn.example.com/icon.svg",
      "http://cdn.example.com/insecure.svg",
    ]);

    expect(resolveNoxHubCatalogIconUrl("https://cdn.example.com/icon.svg")).toBe(
      "https://cdn.example.com/icon.svg",
    );
    expect(resolveNoxHubCatalogIconUrl("https://cdn.example.com/other.svg")).toBeUndefined();
    expect(resolveNoxHubCatalogIconUrl("http://cdn.example.com/insecure.svg")).toBeUndefined();
    for (const invalid of [
      "https://[invalid/icon.svg",
      "https://user:password@cdn.example.com/icon.svg",
      "https://cdn.example.com/icon.svg#fragment",
      `${" ".repeat(2048)}https://cdn.example.com/icon.svg`,
    ]) {
      registerNoxHubCatalogIconUrls([invalid]);
      expect(resolveNoxHubCatalogIconUrl(invalid)).toBeUndefined();
    }
  });

  it("retains the latest 1024 registered URLs without promoting reads", () => {
    const iconUrl = (index: number) => `https://cdn.example.com/retained-icon-${index}.svg`;
    registerNoxHubCatalogIconUrls(Array.from({ length: 1024 }, (_, index) => iconUrl(index)));
    registerNoxHubCatalogIconUrls([iconUrl(0)]);
    expect(resolveNoxHubCatalogIconUrl(iconUrl(1))).toBe(iconUrl(1));

    registerNoxHubCatalogIconUrls([iconUrl(1024)]);

    expect(resolveNoxHubCatalogIconUrl(iconUrl(1))).toBeUndefined();
    expect(resolveNoxHubCatalogIconUrl(iconUrl(0))).toBe(iconUrl(0));
    expect(resolveNoxHubCatalogIconUrl(iconUrl(2))).toBe(iconUrl(2));
  });
});
