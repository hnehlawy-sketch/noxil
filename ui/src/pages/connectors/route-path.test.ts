import { describe, expect, it } from "vitest";
import { connectorIdFromPath, dynamicRouteFromPath, pathForConnector, routeIdFromPath } from "../../app-route-paths.ts";

describe("connector setup route", () => {
  it("round-trips a connector id and keeps the list route static", () => {
    expect(pathForConnector("telegram")).toBe("/connectors/telegram");
    expect(connectorIdFromPath("/connectors/telegram")).toBe("telegram");
    expect(connectorIdFromPath("/connectors")).toBeNull();
    expect(routeIdFromPath("/connectors/telegram")).toBe("connectors");
    expect(routeIdFromPath("/connectors")).toBe("connectors");
  });
  it("honours a base path and bridges the path for the router", () => {
    expect(connectorIdFromPath("/app/connectors/slack", "/app")).toBe("slack");
    expect(dynamicRouteFromPath("/connectors/slack", "")?.[0]).toBe("connectors");
  });
  it("rejects malformed ids", () => {
    expect(connectorIdFromPath("/connectors/Bad_Id")).toBeNull();
    expect(() => pathForConnector("../x")).toThrow();
  });
});
