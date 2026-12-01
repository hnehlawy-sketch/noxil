import { SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { normalizeDiagnosticValue } from "noxil/plugin-sdk/diagnostic-runtime";
import type {
  DiagnosticEventMetadata,
  DiagnosticEventPrivateData,
} from "noxil/plugin-sdk/diagnostic-runtime";
import { asPositiveFiniteNumber } from "noxil/plugin-sdk/number-runtime";
import { redactSensitiveText } from "noxil/plugin-sdk/security-runtime";
import { redactOtelAttributes } from "./service-attributes.js";
import type { DiagnosticHandlers } from "./service-events.js";
import {
  addUpstreamRequestIdSpanEvent,
  assignGenAiModelCallAttrs,
  assignModelCallPromptStatsAttrs,
  assignPositiveNumberAttr,
  assignModelCallUsageAttrs,
  assignModelResponseUsageAttrs,
  genAiOperationName,
  modelCallSpanName,
} from "./service-genai-attributes.js";
import { assignOtelModelContentAttributes } from "./service-genai-content.js";
import type { DiagnosticsRecorderRuntime } from "./service-recorder-runtime.js";
import type { ModelCallLifecycleDiagnosticEvent } from "./service-types.js";

export function createModelRecorders(runtime: DiagnosticsRecorderRuntime) {
  function recordModelCallFinished(
    evt: ModelCallLifecycleDiagnosticEvent,
    metadata: DiagnosticEventMetadata,
    { modelContent }: DiagnosticEventPrivateData,
  ) {
    const errorType =
      evt.type === "model.call.error"
        ? normalizeDiagnosticValue(evt.errorCategory, "other")
        : undefined;
    const metricAttrs = {
      "noxil.provider": evt.provider,
      "noxil.model": evt.model,
      "noxil.api": normalizeDiagnosticValue(evt.api),
      "noxil.transport": normalizeDiagnosticValue(evt.transport),
      "noxil.model_call.observation_unit": evt.observationUnit ?? "request",
      ...(errorType !== undefined ? { "noxil.errorCategory": errorType } : {}),
      ...(evt.type === "model.call.error" && evt.failureKind
        ? { "noxil.failureKind": normalizeDiagnosticValue(evt.failureKind, "other") }
        : {}),
    };
    runtime.modelCallDurationHistogram.record(evt.durationMs, metricAttrs);
    for (const [histogram, value] of [
      [runtime.modelCallRequestBytesHistogram, evt.requestPayloadBytes],
      [runtime.modelCallResponseBytesHistogram, evt.responseStreamBytes],
      [runtime.modelCallTimeToFirstByteHistogram, evt.timeToFirstByteMs],
    ] as const) {
      const normalized = asPositiveFiniteNumber(value);
      if (normalized !== undefined) {
        histogram.record(normalized, metricAttrs);
      }
    }
    runtime.genAiOperationDurationHistogram.record(evt.durationMs / 1000, {
      "gen_ai.operation.name": genAiOperationName(evt.api, evt.observationUnit),
      "gen_ai.provider.name": normalizeDiagnosticValue(evt.provider),
      "gen_ai.request.model": normalizeDiagnosticValue(evt.model),
      ...(errorType ? { "error.type": errorType } : {}),
    });
    if (!runtime.tracesEnabled) {
      return;
    }
    const spanAttrs: Record<string, string | number | boolean> = {
      "noxil.provider": evt.provider,
      "noxil.model": evt.model,
      ...(errorType !== undefined
        ? { "noxil.errorCategory": errorType, "error.type": errorType }
        : {}),
    };
    runtime.addRunAttrs(spanAttrs, evt);
    if (evt.type === "model.call.error" && evt.failureKind) {
      spanAttrs["noxil.failureKind"] = normalizeDiagnosticValue(evt.failureKind, "other");
    }
    assignGenAiModelCallAttrs(spanAttrs, evt);
    if (evt.api) {
      spanAttrs["noxil.api"] = evt.api;
    }
    if (evt.transport) {
      spanAttrs["noxil.transport"] = evt.transport;
    }
    for (const [key, value] of [
      ["noxil.model_call.request_bytes", evt.requestPayloadBytes],
      ["noxil.model_call.response_bytes", evt.responseStreamBytes],
      ["noxil.model_call.time_to_first_byte_ms", evt.timeToFirstByteMs],
    ] as const) {
      assignPositiveNumberAttr(spanAttrs, key, value);
    }
    assignModelCallPromptStatsAttrs(spanAttrs, evt);
    assignModelCallUsageAttrs(spanAttrs, evt);
    assignOtelModelContentAttributes(spanAttrs, modelContent, runtime.captureContent);
    const span =
      runtime.takeTrackedTrustedSpan(evt, metadata) ??
      runtime.spanWithDuration(modelCallSpanName(evt), spanAttrs, evt.durationMs, {
        kind: SpanKind.CLIENT,
        parentContext: runtime.activeTrustedParentContext(evt, metadata),
        endTimeMs: evt.ts,
      });
    runtime.setSpanAttrs(span, spanAttrs);
    addUpstreamRequestIdSpanEvent(span, evt.upstreamRequestIdHash);
    if (evt.type === "model.call.error") {
      span.setStatus({
        code: SpanStatusCode.ERROR,
        message: redactSensitiveText(evt.errorCategory),
      });
    }
    span.end(evt.ts);
  }

  return {
    "model.response.observed"(evt, metadata) {
      if (!runtime.tracesEnabled || !metadata.trusted) {
        return;
      }
      const span = runtime.getTrackedInternalOrTrustedSpan(evt, metadata);
      if (!span) {
        return;
      }
      const attrs: Record<string, string | number | boolean> = {
        "noxil.upstreamRequestIdHash": evt.upstreamRequestIdHash,
        "noxil.model_response.timestamp_source": evt.timestampSource,
        "noxil.model_response.usage_source": evt.usageSource,
        "noxil.model_response.usage_scope": evt.usageScope,
      };
      assignModelResponseUsageAttrs(attrs, evt);
      // A response receipt is an event on its turn, not a timed provider request.
      span.addEvent("noxil.model.response.observed", redactOtelAttributes(attrs), evt.ts);
    },
    "model.call.started"(evt, metadata) {
      if (!runtime.tracesEnabled || !metadata.trusted) {
        return;
      }
      if (runtime.getTrackedInternalOrTrustedSpan(evt, metadata)) {
        return;
      }
      const spanAttrs: Record<string, string | number | boolean> = {
        "noxil.provider": evt.provider,
        "noxil.model": evt.model,
      };
      runtime.addRunAttrs(spanAttrs, evt);
      assignGenAiModelCallAttrs(spanAttrs, evt);
      if (evt.api) {
        spanAttrs["noxil.api"] = evt.api;
      }
      if (evt.transport) {
        spanAttrs["noxil.transport"] = evt.transport;
      }
      assignModelCallPromptStatsAttrs(spanAttrs, evt);
      runtime.trackInternalOrTrustedSpan(
        evt,
        metadata,
        runtime.spanWithDuration(modelCallSpanName(evt), spanAttrs, undefined, {
          kind: SpanKind.CLIENT,
          parentContext: runtime.activeTrustedParentContext(evt, metadata),
          startTimeMs: evt.ts,
        }),
      );
    },
    "model.call.completed": recordModelCallFinished,
    "model.call.error": recordModelCallFinished,
  } satisfies DiagnosticHandlers;
}
