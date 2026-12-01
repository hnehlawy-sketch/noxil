import { SpanStatusCode } from "@opentelemetry/api";
import {
  normalizeDiagnosticValue,
  normalizeDiagnosticLane,
} from "noxil/plugin-sdk/diagnostic-runtime";
import type {
  DiagnosticEventMetadata,
  DiagnosticEventPayload,
  DiagnosticEventPrivateData,
} from "noxil/plugin-sdk/diagnostic-runtime";
import { redactOtelAttributes } from "./service-attributes.js";
import {
  assignOtelContentAttr,
  normalizeOtelErrorMessage,
} from "./service-content-normalization.js";
import type { DiagnosticHandlers } from "./service-events.js";
import { assignOtelModelContentAttributes } from "./service-genai-content.js";
import type { DiagnosticsRecorderRuntime } from "./service-recorder-runtime.js";
import type { HarnessRunDiagnosticEvent } from "./service-types.js";

export function createHarnessRecorders(runtime: DiagnosticsRecorderRuntime) {
  const harnessRunMetricAttrs = (evt: HarnessRunDiagnosticEvent) => ({
    "noxil.harness.id": normalizeDiagnosticValue(evt.harnessId, "unknown"),
    "noxil.harness.plugin": normalizeDiagnosticValue(evt.pluginId),
    ...(evt.type === "harness.run.started"
      ? {}
      : {
          "noxil.outcome": evt.type === "harness.run.error" ? "error" : evt.outcome,
        }),
    "noxil.provider": normalizeDiagnosticValue(evt.provider, "unknown"),
    "noxil.model": normalizeDiagnosticValue(evt.model, "unknown"),
    ...(evt.channel ? { "noxil.channel": normalizeDiagnosticValue(evt.channel) } : {}),
  });

  function recordHarnessRunFinished(
    evt: Extract<DiagnosticEventPayload, { type: "harness.run.completed" | "harness.run.error" }>,
    metadata: DiagnosticEventMetadata,
    privateData: DiagnosticEventPrivateData,
  ) {
    const errorType =
      evt.type === "harness.run.error"
        ? normalizeDiagnosticValue(evt.errorCategory, "other")
        : "error";
    const attrs = {
      ...harnessRunMetricAttrs(evt),
      ...(evt.type === "harness.run.error"
        ? { "noxil.harness.phase": evt.phase, "noxil.errorCategory": errorType }
        : {}),
    };
    runtime.harnessDurationHistogram.record(evt.durationMs, attrs);
    if (!runtime.tracesEnabled) {
      return;
    }
    const spanAttrs: Record<string, string | number | boolean> = { ...attrs };
    runtime.addRunAttrs(spanAttrs, evt);
    if (evt.type === "harness.run.completed") {
      if (evt.resultClassification) {
        spanAttrs["noxil.harness.result_classification"] = normalizeDiagnosticValue(
          evt.resultClassification,
        );
      }
      if (typeof evt.yieldDetected === "boolean") {
        spanAttrs["noxil.harness.yield_detected"] = evt.yieldDetected;
      }
      if (evt.itemLifecycle) {
        spanAttrs["noxil.harness.items.started"] = evt.itemLifecycle.startedCount;
        spanAttrs["noxil.harness.items.completed"] = evt.itemLifecycle.completedCount;
        spanAttrs["noxil.harness.items.active"] = evt.itemLifecycle.activeCount;
      }
    } else {
      spanAttrs["error.type"] = errorType;
      if (evt.cleanupFailed) {
        spanAttrs["noxil.harness.cleanup_failed"] = true;
      }
    }
    // Redacted message goes on the span only, never the low-cardinality metric attrs.
    const redactedError = normalizeOtelErrorMessage(privateData.errorMessage);
    if (redactedError) {
      spanAttrs["noxil.error"] = redactedError;
    }
    // CLI harnesses attach content at completion rather than startup, so the
    // prompt must be consumable here as well; setSpanAttrs below preserves any
    // input.value already recorded on the tracked span at startup.
    if (runtime.captureContent) {
      assignOtelContentAttr(spanAttrs, "input.value", privateData.harnessContent?.userPrompt);
      assignOtelContentAttr(spanAttrs, "output.value", privateData.harnessContent?.finalResponse);
    }
    const trustedTrace = runtime.trustedTraceContext(evt, metadata);
    const trackedSpan = trustedTrace?.spanId
      ? runtime.activeTrustedSpans.get(trustedTrace.spanId)
      : undefined;
    const span =
      trackedSpan ??
      runtime.spanWithDuration("noxil.harness.run", spanAttrs, evt.durationMs, {
        parentContext: runtime.activeTrustedParentContext(evt, metadata),
        endTimeMs: evt.ts,
      });
    runtime.setSpanAttrs(span, spanAttrs);
    if (evt.type === "harness.run.error" || evt.outcome === "error") {
      span.setStatus({ code: SpanStatusCode.ERROR, message: redactedError ?? errorType });
    }
    // Aborted runs also retain their context for late children.
    runtime.completeTrackedLifecycleSpan(trackedSpan ? trustedTrace : undefined, span, evt.ts);
  }

  return {
    "agent.commentary"(evt, metadata, privateData) {
      if (!runtime.tracesEnabled || !metadata.trusted) {
        return;
      }
      const span = runtime.getTrackedInternalOrTrustedSpan(evt, metadata);
      if (!span) {
        return;
      }
      const attrs: Record<string, string | number | boolean> = {
        "noxil.harness.id": normalizeDiagnosticValue(evt.harnessId, "unknown"),
        "noxil.commentary.sequence": evt.sourceSequence,
        "noxil.commentary.text_length": evt.textLength,
        "noxil.commentary.content_truncated": evt.contentTruncated,
      };
      assignOtelModelContentAttributes(attrs, privateData.modelContent, runtime.captureContent);
      // addEvent bypasses setSpanAttrs; apply the same redaction and identifier
      // policy. Queued commentary precedes queued harness completion.
      span.addEvent(
        "noxil.agent.commentary",
        redactOtelAttributes(attrs),
        evt.sourceTimestampMs,
      );
    },
    "harness.run.started"(evt, metadata, privateData) {
      if (!runtime.tracesEnabled || !metadata.trusted) {
        return;
      }
      const spanAttrs: Record<string, string | number | boolean> = {
        ...harnessRunMetricAttrs(evt),
      };
      runtime.addRunAttrs(spanAttrs, evt);
      if (runtime.captureContent) {
        assignOtelContentAttr(spanAttrs, "input.value", privateData.harnessContent?.userPrompt);
      }
      runtime.trackInternalOrTrustedSpan(
        evt,
        metadata,
        runtime.spanWithDuration("noxil.harness.run", spanAttrs, undefined, {
          parentContext: runtime.activeTrustedParentContext(evt, metadata),
          startTimeMs: evt.ts,
        }),
      );
    },
    "context.assembled"(evt, metadata) {
      if (!runtime.tracesEnabled) {
        return;
      }
      const spanAttrs: Record<string, string | number | boolean> = {
        "noxil.context.message_count": evt.messageCount,
        "noxil.context.history_text_chars": evt.historyTextChars,
        "noxil.context.history_image_blocks": evt.historyImageBlocks,
        "noxil.context.max_message_text_chars": evt.maxMessageTextChars,
        "noxil.context.system_prompt_chars": evt.systemPromptChars,
        "noxil.context.prompt_chars": evt.promptChars,
        "noxil.context.prompt_images": evt.promptImages,
      };
      runtime.addRunAttrs(spanAttrs, evt);
      if (evt.contextTokenBudget !== undefined) {
        spanAttrs["noxil.context.token_budget"] = evt.contextTokenBudget;
      }
      if (evt.reserveTokens !== undefined) {
        spanAttrs["noxil.context.reserve_tokens"] = evt.reserveTokens;
      }
      const span = runtime.spanWithDuration("noxil.context.assembled", spanAttrs, 0, {
        parentContext: runtime.activeTrustedParentContext(evt, metadata),
        endTimeMs: evt.ts,
      });
      span.end(evt.ts);
    },
    "model.failover"(evt, metadata) {
      const metricAttrs: Record<string, string> = {
        "noxil.failover.reason": normalizeDiagnosticValue(evt.reason, "unknown"),
        "noxil.failover.suspended":
          evt.suspended === undefined ? "unknown" : String(evt.suspended),
        "noxil.lane": normalizeDiagnosticLane(evt.lane, "unknown"),
        "noxil.model": normalizeDiagnosticValue(evt.fromModel),
        "noxil.provider": normalizeDiagnosticValue(evt.fromProvider),
        "noxil.failover.to_model": normalizeDiagnosticValue(evt.toModel),
        "noxil.failover.to_provider": normalizeDiagnosticValue(evt.toProvider),
      };
      runtime.modelFailoverCounter.add(1, metricAttrs);
      if (!runtime.tracesEnabled) {
        return;
      }
      const spanAttrs: Record<string, string | number | boolean> = {
        "noxil.failover.reason": normalizeDiagnosticValue(evt.reason, "unknown"),
      };
      if (evt.fromProvider) {
        spanAttrs["noxil.provider"] = evt.fromProvider;
      }
      if (evt.fromModel) {
        spanAttrs["noxil.model"] = evt.fromModel;
      }
      if (evt.toProvider) {
        spanAttrs["noxil.failover.to_provider"] = evt.toProvider;
      }
      if (evt.toModel) {
        spanAttrs["noxil.failover.to_model"] = evt.toModel;
      }
      if (evt.lane) {
        spanAttrs["noxil.lane"] = normalizeDiagnosticLane(evt.lane, "unknown");
      }
      if (evt.suspended !== undefined) {
        spanAttrs["noxil.failover.suspended"] = evt.suspended;
      }
      if (evt.cascadeDepth !== undefined) {
        spanAttrs["noxil.failover.cascade_depth"] = evt.cascadeDepth;
      }
      const span = runtime.spanWithDuration("noxil.model.failover", spanAttrs, 0, {
        parentContext: runtime.activeTrustedParentContext(evt, metadata),
        endTimeMs: evt.ts,
      });
      span.end(evt.ts);
    },
    "harness.run.completed": recordHarnessRunFinished,
    "harness.run.error": recordHarnessRunFinished,
  } satisfies DiagnosticHandlers;
}
