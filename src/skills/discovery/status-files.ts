import path from "node:path";
import {
  readLocalSkillCardContentSync,
  readLocalSkillCardSync,
  resolveNoxHubSkillStatusLinkSync,
} from "../lifecycle/noxhub-status.js";
import { readNoxHubSkillsLockfileStatusSync } from "../lifecycle/noxhub-store.js";
import { resolveSkillSource } from "../loading/source.js";
import { resolveSkillKey } from "../skill-key.js";
import type { SkillEntry } from "../types.js";
import type { WorkspaceSkillStatusFacts } from "./status.types.js";

/** Read beside the skill files; Gateway configuration still determines eligibility. */
export function readWorkspaceSkillStatusFacts(params: {
  entries: readonly SkillEntry[];
  workspaceDir: string;
  managedSkillsDir: string;
  skillCardKey?: string;
}): WorkspaceSkillStatusFacts {
  const workspaceLock = readNoxHubSkillsLockfileStatusSync(params.workspaceDir);
  const managedParent = path.dirname(path.resolve(params.managedSkillsDir));
  const managedLock =
    managedParent === path.resolve(params.workspaceDir)
      ? workspaceLock
      : readNoxHubSkillsLockfileStatusSync(managedParent);
  return {
    workspaceDir: params.workspaceDir,
    managedSkillsDir: params.managedSkillsDir,
    files: params.entries.map((entry) => {
      const source = resolveSkillSource(entry.skill);
      const bundled = source === "noxil-bundled" || source === "noxil-custodian";
      const managed = source === "noxil-managed";
      const skillKey = resolveSkillKey(entry);
      const noxhub =
        params.workspaceDir && !bundled
          ? resolveNoxHubSkillStatusLinkSync({
              workspaceDir: managed ? managedParent : params.workspaceDir,
              skillDir: entry.skill.baseDir,
              skillKey,
              lockRead: managed ? managedLock : workspaceLock,
              lockfileScope: managed ? "managed" : "workspace",
            })
          : undefined;
      const card = readLocalSkillCardSync(entry.skill.baseDir);
      const content =
        card && params.skillCardKey === skillKey
          ? readLocalSkillCardContentSync(entry.skill.baseDir)
          : undefined;
      return {
        name: entry.skill.name,
        filePath: entry.skill.filePath,
        ...(noxhub ? { noxhub } : {}),
        ...(card ? { skillCard: { ...card, ...(content !== undefined ? { content } : {}) } } : {}),
      };
    }),
  };
}
