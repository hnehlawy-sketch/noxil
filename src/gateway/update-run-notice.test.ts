import { expectDefined } from "@noxil/normalization-core";
import { asOptionalRecord } from "@noxil/normalization-core/record-coerce";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { captureRuntimeConfigAsyncReader } from "../config/io.runtime.js";
import {
  loadTranscriptEvents,
  upsertSessionEntryCore,
} from "../config/sessions/session-accessor.js";
import { withOwnedSessionTranscriptWrites } from "../config/sessions/transcript-write-context.js";
import { appendAssistantMessageToSessionTranscript } from "../config/sessions/transcript.js";
import {
  createUpdateRun,
  finishUpdateRun,
  getUpdateRun,
  recordUpdateRunPhase,
  recordUpdateRunVerification,
} from "../infra/update-run-ledger.js";
import {
  createNoxilTestState,
  type NoxilTestState,
} from "../test-utils/noxil-test-state.js";
import { createUpdateRunNotifier } from "./update-run-notice.runtime.js";

describe("host-owned update notices", () => {
  let state: NoxilTestState;
  beforeEach(async () => {
    state = await createNoxilTestState({ prefix: "noxil-update-notice-" });
    await captureRuntimeConfigAsyncReader()();
  });
  afterEach(() => state.cleanup());
  const target = () => ({
    agentId: "main",
    sessionKey: "agent:main:main",
    sessionId: "update-session",
    storePath: state.statePath("agents", "main", "sessions", "sessions.json"),
  });
  const messages = async () =>
    (await loadTranscriptEvents(target())).filter(
      (event) => asOptionalRecord(event)?.type === "message",
    );
  const assistantMessage = (text: string) => ({
    message: { role: "assistant", content: [{ type: "text", text }] },
  });
  const seedSession = (lifecycleRevision?: string, updatedAt = 1) =>
    upsertSessionEntryCore(target(), {
      sessionId: target().sessionId,
      updatedAt,
      lifecycleRevision,
    });

  it.each([
    ["succeeded", "verifying", ""],
    ["failed", "requested", "before the update started"],
    ["failed", "staging", "while preparing the update"],
    ["failed", "validating", "while validating the update"],
    ["failed", "repairing", "while repairing the installation"],
    ["failed", "activating", "while activating"],
    ["recovered", "activating", "while activating"],
    ["failed", "restarting", "while restarting the Gateway"],
    ["failed", "verifying", "while checking Gateway readiness"],
  ] as const)("delivers %s outcome in %s", async (kind, phase, description) => {
    const recovered = kind === "recovered";
    const status = kind === "succeeded" ? "succeeded" : "failed";
    const version = "2026.10.4";
    await seedSession();
    const advice = "Run noxil update status, then retry noxil update.";
    const initial = createUpdateRun({
      trigger: "chat",
      before: { version },
      origin: { sessionKey: target().sessionKey, nextAction: advice },
    });
    recordUpdateRunPhase(initial.runId, phase);
    recordUpdateRunVerification(initial.runId, {
      port: 19123,
      versionMatch: false,
      recovery: { serviceRestartSafe: true, version, service: recovered ? "healthy" : undefined },
    });
    const finished = expectDefined(
      finishUpdateRun(initial.runId, {
        status,
        ...(status === "failed" ? { reason: "restart-unhealthy" } : {}),
      }),
      "finished update",
    );

    const notify = await createUpdateRunNotifier(initial, () => ({}), {});
    expect(await notify(finished, "finished")).toEqual({ delivered: true, owned: true });
    const headline =
      status === "succeeded"
        ? "✅ Noxil updated."
        : phase === "repairing"
          ? "⚠️ Noxil repair failed: restart-unhealthy."
          : "⚠️ Noxil couldn't finish updating.";
    const operation = phase === "repairing" ? "Repair" : "Update";
    expect(await messages()).toMatchObject([
      assistantMessage(
        status === "failed"
          ? [
              headline,
              ...(recovered ? ["The previous version (2026.10.4) is still serving."] : []),
              `${operation} failed ${description} (restart-unhealthy). Failing check update (restart-unhealthy) Failed step: ${phase}.`,
              `Next: ${advice}`,
            ].join("\n")
          : `${headline}\nNext: ${advice}`,
      ),
    ]);
    expect(getUpdateRun(initial.runId)).toMatchObject({
      status,
      origin: { nextAction: advice },
      verification: { port: 19123, versionMatch: false, noticeDelivered: true },
    });
  });

  it.each([false, true])(
    "delivers after attempt disposal unless the session was replaced (%s)",
    async (replaced) => {
      await seedSession("admitted-session");
      const run = createUpdateRun({ trigger: "chat", origin: { sessionKey: target().sessionKey } });
      const notify = await createUpdateRunNotifier(run, () => ({}), {});
      if (replaced) {
        await seedSession("replacement-session", 2);
      }
      const result = await withOwnedSessionTranscriptWrites(
        {
          sessionTarget: target(),
          withTranscriptWrite: async () => {
            throw new Error("attempt disposed before transcript write");
          },
        },
        () => notify(run, "parking"),
      );
      expect(result).toEqual({ delivered: !replaced, owned: !replaced });
      expect(await messages()).toMatchObject(
        replaced
          ? []
          : [assistantMessage("⏳ Preparing to restart Noxil… The update is not complete yet.")],
      );
      if (!replaced) {
        expect(getUpdateRun(run.runId)?.steps).toContainEqual(
          expect.objectContaining({ step: "notice:activating", status: "completed" }),
        );
      }
      expect(getUpdateRun(run.runId)?.phase).toBe("requested");
    },
  );

  it("records a targetless milestone once across notifier recreation", async () => {
    const initial = createUpdateRun({ trigger: "cli" });
    const run = recordUpdateRunPhase(initial.runId, "verifying");
    const notify = await createUpdateRunNotifier(run, () => ({}), {});
    expect(await notify(run, "verifying")).toEqual({ delivered: false, owned: false });
    const skipped = expectDefined(getUpdateRun(run.runId), "skipped notice");
    expect(skipped.steps).toContainEqual(
      expect.objectContaining({ step: "notice:verifying", status: "skipped" }),
    );
    expect(skipped.verification.noticeDelivered).toBe(false);
    const recovered = await createUpdateRunNotifier(skipped, () => ({}), {});
    expect(await recovered(skipped, "verifying")).toEqual({ delivered: false, owned: false });
    expect(getUpdateRun(run.runId)).toEqual(skipped);
  });

  it.each(["legacy", "recovered", "kept-serving", "pending"] as const)(
    "reconciles only a previously admitted terminal completion (%s)",
    async (kind) => {
      const terminal = kind !== "pending";
      await seedSession();
      const initial = createUpdateRun({
        trigger: "chat",
        origin: { sessionKey: target().sessionKey },
      });
      const finished = expectDefined(
        finishUpdateRun(initial.runId, { status: "succeeded" }),
        "finished update",
      );
      const previousText =
        kind === "recovered"
          ? "⚠️ Noxil couldn't finish updating.\nThe previous version (2026.10.4) is still serving.\nUpdate failed while activating (managed-service-stop-failed).\nNext: Retry noxil update."
          : kind === "kept-serving"
            ? "⚠️ Noxil couldn't finish updating.\nThe current version (2026.10.4) is still running.\nUpdate failed before the update started (managed-service-handoff-failed).\nNext: Retry noxil update."
            : terminal
              ? "⚠️ Noxil couldn't finish updating.\nFor details, open Settings → Updates in the Noxil app or run `noxil update status` in your terminal."
              : "🔁 Checking that Noxil is ready…";
      expect(
        await appendAssistantMessageToSessionTranscript({
          ...target(),
          expectedSessionId: target().sessionId,
          text: previousText,
          idempotencyKey: `update-run-finished:${initial.runId}`,
        }),
      ).toMatchObject({ ok: true });
      const notify = await createUpdateRunNotifier(initial, () => ({}), {});
      expect(await notify(finished, "finished")).toEqual({ delivered: terminal, owned: terminal });
      expect(getUpdateRun(initial.runId)?.verification.noticeDelivered === true).toBe(terminal);
      expect(await messages()).toMatchObject([assistantMessage(previousText)]);
    },
  );
});
