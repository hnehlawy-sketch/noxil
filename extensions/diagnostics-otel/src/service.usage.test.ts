import {
  emitTrustedDiagnosticEvent,
  waitForDiagnosticEventsDrained,
} from "noxil/plugin-sdk/diagnostic-runtime";
import { expect, test } from "vitest";
import {
  collectTestMetrics,
  installRealOtelSdkTestHarness,
  installTestMeter,
} from "./service.real-sdk.test-support.js";
import { startOtelService } from "./service.test-helpers.js";

const sdk = installRealOtelSdkTestHarness();

test.each(["available", "unavailable"] as const)(
  "preserves %s auxiliary accounting without inventing token observations",
  async (state) => {
    const { reader } = installTestMeter();
    await startOtelService({ traces: true, metrics: true });
    emitTrustedDiagnosticEvent({
      type: "model.usage",
      provider: "fixture",
      model: "fixture-model",
      purpose: "session-activity-summary",
      usageReport: { state },
      usage: state === "available" ? { input: 0, output: 0, total: 0 } : {},
      durationMs: 25,
    });
    await waitForDiagnosticEventsDrained();
    const spans = sdk.exporter
      .getFinishedSpans()
      .filter((span) => span.name === "noxil.model.usage");
    expect(spans).toHaveLength(1);
    const attrs = spans[0]!.attributes;
    expect.soft(attrs).toMatchObject({ "noxil.usage.state": state });
    if (state === "available") {
      expect(attrs).toMatchObject({
        "noxil.tokens.input": 0,
        "noxil.tokens.output": 0,
        "noxil.tokens.total": 0,
      });
    } else {
      expect(
        Object.keys(attrs).filter(
          (key) => key.startsWith("noxil.tokens.") || key.startsWith("gen_ai.usage."),
        ),
      ).toEqual([]);
    }
    const metrics = await collectTestMetrics(reader, "noxil.");
    expect(metrics.find((metric) => metric.descriptor.name === "noxil.tokens")).toBeUndefined();
    expect(
      metrics.find((metric) => metric.descriptor.name === "noxil.cost.usd"),
    ).toBeUndefined();
    expect(
      metrics.find((metric) => metric.descriptor.name === "noxil.run.duration_ms")?.dataPoints,
    ).toMatchObject([{ value: { count: 1, sum: 25 } }]);
  },
);
