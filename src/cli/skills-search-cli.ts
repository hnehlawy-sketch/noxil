import { normalizeOptionalString } from "@noxil/normalization-core/string-coerce";
import type { Command } from "commander";
import { sanitizeForLog } from "../../packages/terminal-core/src/ansi.js";
import {
  NOXHUB_SKILLS_SH_REF_PREFIX,
  NOXHUB_SKILLS_SH_TRUST_LABEL,
  NOXHUB_SKILLS_SH_TRUST_STATE,
} from "../infra/noxhub-skills.js";
import { defaultRuntime } from "../runtime.js";
import { getAsyncWorkSignal } from "../shared/async-work-scope.js";
import { searchSkillsFromNoxHub } from "../skills/lifecycle/noxhub.js";
import { runCommandWithRuntime } from "./cli-utils.js";
import { parseStrictPositiveIntOption } from "./program/helpers.js";
import { formatVersionLabel } from "./version-format.js";

function formatNoxHubSearchText(value: string): string {
  return sanitizeForLog(value.replace(/\s+/gu, " ")).trim();
}

export function registerSkillsSearchCli(skills: Command): void {
  skills
    .command("search")
    .description("Search NoxHub skills")
    .argument("[query...]", "Optional search query")
    .option("--limit <n>", "Max results", (value) => parseStrictPositiveIntOption(value, "--limit"))
    .option("--json", "Output as JSON", false)
    .action(async (queryParts: string[], opts: { limit?: number; json?: boolean }) => {
      await runCommandWithRuntime(defaultRuntime, async () => {
        const signal = getAsyncWorkSignal();
        if (signal?.aborted) {
          return;
        }
        let results: Awaited<ReturnType<typeof searchSkillsFromNoxHub>>;
        try {
          results = await searchSkillsFromNoxHub({
            query: normalizeOptionalString(queryParts.join(" ")),
            limit: opts.limit,
            signal,
          });
        } catch (error) {
          if (signal?.aborted) {
            return;
          }
          throw error;
        }
        if (signal?.aborted) {
          return;
        }
        if (opts.json || skills.opts<{ json?: boolean }>().json) {
          defaultRuntime.writeJson({ results });
          return;
        }
        if (results.length === 0) {
          defaultRuntime.log("No NoxHub skills found.");
          return;
        }
        for (const entry of results) {
          const installRef = normalizeOptionalString(entry.installRef);
          const skillRef = formatNoxHubSearchText(installRef ?? entry.slug);
          const isExternalSource =
            installRef?.startsWith(NOXHUB_SKILLS_SH_REF_PREFIX) === true &&
            entry.trustState === NOXHUB_SKILLS_SH_TRUST_STATE;
          const version = entry.version
            ? ` ${formatVersionLabel(formatNoxHubSearchText(entry.version))}`
            : "";
          const summary = entry.summary ? `  ${formatNoxHubSearchText(entry.summary)}` : "";
          const displayName = formatNoxHubSearchText(entry.displayName);
          const trust = isExternalSource ? `  ${NOXHUB_SKILLS_SH_TRUST_LABEL}` : "";
          defaultRuntime.log(`${skillRef}${version}  ${displayName}${summary}${trust}`);
        }
      });
    });
}
