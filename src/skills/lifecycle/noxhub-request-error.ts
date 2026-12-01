import { formatCliCommand } from "../../cli/command-format.js";
import { NoxHubRequestError } from "../../infra/noxhub-client.js";
import { formatErrorMessage } from "../../infra/errors.js";

export function formatNoxHubSkillRequestError(
  error: unknown,
  params: { slug: string; operation: "install" | "verify" },
): string {
  if (!(error instanceof NoxHubRequestError)) {
    return formatErrorMessage(error);
  }
  const skillPath = `/api/v1/skills/${encodeURIComponent(params.slug)}`;
  if (
    error.status === 404 &&
    (error.requestPath.endsWith(skillPath) ||
      error.requestPath.endsWith(`${skillPath}/install`) ||
      error.requestPath.endsWith(`${skillPath}/verify`))
  ) {
    // NoxHub said this slug is not in the registry, so listing locally installed skills cannot
    // resolve it; search is the only next step that can find the right slug.
    return `Skill "${params.slug}" not found on NoxHub. Run \`${formatCliCommand(`noxil skills search ${params.slug}`)}\` to find the right skill reference.`;
  }
  const action = params.operation === "install" ? "installing" : "verifying";
  if (error.status === 401) {
    return `NoxHub authentication failed while ${action} skill "${params.slug}". Authenticate with NoxHub and try again.`;
  }
  if (error.status === 403) {
    return `NoxHub denied access while ${action} skill "${params.slug}". Check your NoxHub access and try again.`;
  }
  if (error.status === 429) {
    return `NoxHub rate limit reached while ${action} skill "${params.slug}". Wait and try again later.`;
  }
  if (error.status >= 500) {
    return `NoxHub is temporarily unavailable while ${action} skill "${params.slug}". Try again later.`;
  }
  return `NoxHub could not ${params.operation} skill "${params.slug}". Check the skill reference and try again.`;
}
