import { registerSecretValueForRedaction } from "../../logging/secret-redaction-registry.js";
import { executeExistingNoxilStateRead } from "../../state/noxil-state-db-readonly.js";
import {
  captureNoxilStateReadWorkerContext,
  captureNoxilStateWorkerContext,
} from "../../state/noxil-state-worker-context.js";
import { runNoxilStateWorkerOperation } from "../../state/noxil-state-worker-store.js";
import { secretStoreWriteAdmission } from "./secret-store-admission.js";
import type { TemplateNoxHubCredentialTarget } from "./secret-store-noxhub-template.worker.js";

export async function readPersonalTemplateNoxHubToken({
  profileId,
  baseUrl,
}: TemplateNoxHubCredentialTarget): Promise<string | undefined> {
  const context = captureNoxilStateReadWorkerContext();
  const reply = await executeExistingNoxilStateRead(
    { path: context.admission.databasePath, env: context.environment },
    { type: "templateNoxHub.read", input: { profileId, baseUrl } },
    { context, current: true },
  );
  if (reply?.value !== undefined) {
    registerSecretValueForRedaction(reply.value);
  }
  context.admission.assertCurrent();
  return reply?.value;
}

/** Private sign-in does not change team aliases or publish a generic secrets event. */
export async function savePersonalTemplateNoxHubToken(
  {
    profileId,
    baseUrl,
    assertCurrent,
  }: TemplateNoxHubCredentialTarget & { assertCurrent: () => void },
  value: string,
): Promise<void> {
  registerSecretValueForRedaction(value);
  const context = captureNoxilStateWorkerContext();
  await runNoxilStateWorkerOperation(
    context,
    (scope) =>
      scope.execute({ type: "templateNoxHub.write", input: { profileId, baseUrl, value } }),
    secretStoreWriteAdmission(context, assertCurrent),
  );
}
