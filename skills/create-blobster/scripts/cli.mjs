#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const noxil = fileURLToPath(new URL("../../../noxil.mjs", import.meta.url));
const result = spawnSync(process.execPath, [noxil, ...process.argv.slice(2)], {
  env: process.env,
  stdio: "inherit",
});

if (result.error) {
  process.stderr.write(`Unable to run the bundled Noxil CLI: ${result.error.message}\n`);
}
process.exit(result.status ?? 1);
