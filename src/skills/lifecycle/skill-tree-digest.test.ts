import fs from "node:fs/promises";
import path from "node:path";
import { expect, it } from "vitest";
import { withTestDir } from "../../test-helpers/temp-dir.js";
import { digestNoxHubSkillTree } from "./skill-tree-digest.js";

it("preserves the installed tree fingerprint and root-only metadata exclusions", async () => {
  await withTestDir({ prefix: "noxil-skill-digest-" }, async (dir) => {
    await fs.mkdir(path.join(dir, "empty"));
    const files = {
      "SKILL.md": "# Synthetic skill\n",
      "a.bin": Buffer.from([0, 255, 128, 195, 40]),
      "nested/.noxhub/metadata.txt": "included metadata\n",
      "nested/Ω.txt": "snowman ☃\n",
      ".noxhub/origin.json": '{"ignored":true}\n',
      ".clawdhub/provenance.json": '{"ignored":true}\n',
    };
    for (const [relative, content] of Object.entries(files).toReversed()) {
      const target = path.join(dir, relative);
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, content);
    }
    const original = "sha256:35c158c9abb15c804c8b0277ccbcf242c28f756f8c3f12faafc41564826fc906";
    await expect(digestNoxHubSkillTree(dir)).resolves.toBe(original);

    await fs.writeFile(path.join(dir, ".noxhub/origin.json"), "changed metadata\n");
    await expect(digestNoxHubSkillTree(dir)).resolves.toBe(original);

    await fs.writeFile(path.join(dir, "nested/.noxhub/metadata.txt"), "changed metadata\n");
    await expect(digestNoxHubSkillTree(dir)).resolves.toBe(
      "sha256:7214cea1f9f28074bd3b1391883656d23d269eb2851c07cc530d2e1b248e9bd6",
    );

    await fs.writeFile(path.join(dir, "a.bin"), Buffer.from([0, 255, 128, 195, 41]));
    await expect(digestNoxHubSkillTree(dir)).resolves.toBe(
      "sha256:b9df49cbd436854e7e8a233abae398a9df12411cf1a810986fcb04ac38d3d74d",
    );
  });
});
