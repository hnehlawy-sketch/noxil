import { isUtf8 } from "node:buffer";
import type { NoxHubFetchOptions } from "../infra/noxhub-client.js";
import { fetchNoxHubSkillCard } from "../infra/noxhub-skills.js";
import { root as fsSafeRoot } from "../infra/fs-safe.js";
import { parseRequestedNoxHubSkillRef } from "../skills/lifecycle/noxhub-store.js";
import { NoxHubSourceError, type ResolvedNoxHubSource } from "./noxhub-source-artifact.js";
import { digestTemplateBytes } from "./digest.js";
import { MAX_MANAGED_FILE_BYTES } from "./source-limits.js";

export type NoxHubTemplateCatalogPreview = {
  kind: "instruction" | "skill";
  name: string;
  content: string;
};

export async function readNoxHubCatalogPreview(input: {
  params: NoxHubFetchOptions & { packageName: string; version: string };
  requested: Pick<NoxHubTemplateCatalogPreview, "kind" | "name"> | undefined;
  instructions: Array<{ name: string; source: string }>;
  skills: Array<
    | { name: string; source: "noxhub"; version: string }
    | { name: string; source: "bundled"; path: string }
  >;
  verified: ResolvedNoxHubSource;
  rootDir: string;
}): Promise<NoxHubTemplateCatalogPreview | undefined> {
  const { requested, instructions, skills, verified, rootDir, params } = input;
  if (requested?.kind === "instruction") {
    const instruction = instructions.find((file) => file.name === requested.name);
    if (!instruction) {
      return undefined;
    }
    const source =
      verified.packageBootstrap?.sourcePath === instruction.source
        ? verified.packageBootstrap
        : verified.snapshot.workspaceSources.find((file) => file.sourcePath === instruction.source);
    if (instruction.source !== "CLAW.md#body" && !source) {
      throw new NoxHubSourceError(
        "noxhub_preview_unavailable",
        "This workspace file is not available in the verified Template release.",
      );
    }
    let content: string | undefined;
    if (instruction.source === "CLAW.md#body") {
      content = verified.templateMarkdownBody?.toString("utf8");
    } else {
      const root = await fsSafeRoot(rootDir);
      const read = await root.read(instruction.source, {
        hardlinks: "reject",
        maxBytes: MAX_MANAGED_FILE_BYTES,
        symlinks: "reject",
      });
      if (
        read.buffer.byteLength !== source!.byteLength ||
        digestTemplateBytes(read.buffer) !== source!.digest
      ) {
        throw new NoxHubSourceError(
          "noxhub_preview_unavailable",
          "This workspace file changed during preview.",
        );
      }
      if (!isUtf8(read.buffer)) {
        throw new NoxHubSourceError(
          "noxhub_preview_not_text",
          "This workspace file is not text, so it has no preview.",
        );
      }
      content = read.buffer.toString("utf8");
    }
    return content === undefined
      ? undefined
      : { kind: "instruction", name: instruction.name, content };
  }
  if (requested?.kind === "skill") {
    const skill = skills.find((item) => item.name === requested.name);
    if (!skill) {
      return undefined;
    }
    if (skill.source === "bundled") {
      const source = verified.snapshot.bundledSources?.find(
        (item) => item.kind === "skill" && item.path === skill.path,
      );
      const file = source?.snapshot.files.find((entry) => entry.path === "SKILL.md");
      if (!file) {
        throw new NoxHubSourceError(
          "noxhub_preview_unavailable",
          "This bundled skill is unavailable in the verified release.",
        );
      }
      const root = await fsSafeRoot(rootDir);
      const read = await root.read(`${skill.path}/SKILL.md`, {
        hardlinks: "reject",
        symlinks: "reject",
        maxBytes: MAX_MANAGED_FILE_BYTES,
      });
      if (
        read.buffer.byteLength !== file.byteLength ||
        digestTemplateBytes(read.buffer) !== file.digest
      ) {
        throw new NoxHubSourceError(
          "noxhub_preview_unavailable",
          "This bundled skill changed during preview.",
        );
      }
      return { kind: "skill", name: skill.name, content: read.buffer.toString("utf8") };
    }
    const ref = parseRequestedNoxHubSkillRef(skill.name);
    const content = await fetchNoxHubSkillCard({
      ...params,
      slug: ref.slug,
      ...(ref.ownerHandle ? { ownerHandle: ref.ownerHandle } : {}),
      version: skill.version,
    }).catch(() => {
      throw new NoxHubSourceError(
        "noxhub_preview_unavailable",
        "This skill's content is unavailable from the configured NoxHub.",
      );
    });
    return { kind: "skill", name: skill.name, content };
  }
  return undefined;
}

/** Detail excerpts list binary workspace files, such as images, without text. */
export async function readNoxHubCatalogExcerpt(
  input: Parameters<typeof readNoxHubCatalogPreview>[0],
): Promise<NoxHubTemplateCatalogPreview | undefined> {
  return await readNoxHubCatalogPreview(input).catch((error: unknown) => {
    if (error instanceof NoxHubSourceError && error.code === "noxhub_preview_not_text") {
      return undefined;
    }
    throw error;
  });
}
