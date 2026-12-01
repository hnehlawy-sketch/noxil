import {
  buildNoxHubTrustErrorDetails,
  ErrorCodes,
  errorShape,
  validateSkillsInstallParams,
} from "../../../packages/gateway-protocol/src/index.js";
import { retainMutationAuthority } from "../../infra/mutation-authority.js";
import { getOrCreatePromise } from "../../shared/lazy-promise.js";
import { installSkillFromNoxHub } from "../../skills/lifecycle/noxhub.js";
import { installSkill } from "../../skills/lifecycle/install.js";
import { installUploadedSkillArchive } from "../../skills/lifecycle/upload-install.js";
import { SessionMutationAuthorizationChangedError } from "../session-mutation-authorization-error.js";
import { captureGatewayClientUploadCommitGuard } from "../upload-policy.js";
import { resolveSkillsAgentWorkspace } from "./skills-workspace-handler.js";
import { defineValidatedGatewayHandler } from "./validation.js";

type NoxHubInstallResult = Awaited<ReturnType<typeof installSkillFromNoxHub>>;

const noxHubInstallsInFlight = new Map<string, Promise<NoxHubInstallResult>>();

export const handleSkillsInstall = defineValidatedGatewayHandler(
  "skills.install",
  validateSkillsInstallParams,
  async ({ params: p, respond, context, client }) => {
    const resolved = resolveSkillsAgentWorkspace(p, context);
    if (!resolved.ok) {
      respond(false, undefined, resolved.error);
      return;
    }
    const { cfg, workspaceDir: workspaceDirRaw } = resolved;
    // Skill installs are intentionally routed by source; each source owns its
    // validation, provenance checks, and result payload shape.
    if ("source" in p && p.source === "noxhub") {
      const input = {
        workspaceDir: workspaceDirRaw,
        slug: p.slug,
        version: p.version,
        force: Boolean(p.force),
        logger: context.logGateway,
        config: cfg,
      };
      // A reconnect reattaches to the exact in-flight install instead of starting it again.
      const key = JSON.stringify([
        input.workspaceDir,
        input.slug,
        input.version ?? null,
        input.force,
      ]);
      const result = await getOrCreatePromise(
        noxHubInstallsInFlight,
        key,
        () => installSkillFromNoxHub(input),
        { evictOnSettled: true },
      );
      const errorDetails = result.ok ? undefined : buildNoxHubTrustErrorDetails(result);
      respond(
        result.ok,
        result.ok
          ? {
              ok: true,
              message: `Installed ${result.slug}@${result.version}`,
              stdout: "",
              stderr: "",
              code: 0,
              slug: result.slug,
              version: result.version,
              targetDir: result.targetDir,
              ...(result.warning ? { warning: result.warning } : {}),
            }
          : result,
        result.ok
          ? undefined
          : errorShape(
              ErrorCodes.UNAVAILABLE,
              result.error,
              errorDetails ? { details: errorDetails } : undefined,
            ),
      );
      return;
    }
    if ("source" in p && p.source === "upload") {
      const uploadGuard = captureGatewayClientUploadCommitGuard({
        method: "skills.install",
        requestParams: p,
        client,
        context,
      });
      const assertCommitAllowed = uploadGuard ? retainMutationAuthority(uploadGuard) : undefined;
      try {
        const result = await installUploadedSkillArchive({
          uploadId: p.uploadId,
          slug: p.slug,
          force: Boolean(p.force),
          sha256: p.sha256,
          timeoutMs: p.timeoutMs,
          workspaceDir: workspaceDirRaw,
          config: cfg,
          log: context.logGateway,
          beforePersistentApply: assertCommitAllowed,
        });
        if (result.ok) {
          respond(true, result, undefined);
          return;
        }
        // Install owners return failure envelopes after rollback/lease cleanup. Retain
        // their original policy refusal instead of flattening it to UNAVAILABLE.
        assertCommitAllowed?.();
        const errorCode =
          result.errorKind === "invalid-request"
            ? ErrorCodes.INVALID_REQUEST
            : ErrorCodes.UNAVAILABLE;
        respond(
          false,
          { ok: false, error: result.error, errorCode },
          errorShape(errorCode, result.error),
        );
      } catch (error) {
        if (!(error instanceof SessionMutationAuthorizationChangedError)) {
          throw error;
        }
        respond(false, undefined, error.error);
      }
      return;
    }
    const result = await installSkill({
      workspaceDir: workspaceDirRaw,
      agentId: resolved.agentId,
      skillName: p.name,
      installId: p.installId,
      timeoutMs: p.timeoutMs,
      config: cfg,
    });
    respond(
      result.ok,
      result,
      result.ok ? undefined : errorShape(ErrorCodes.UNAVAILABLE, result.message),
    );
  },
);
