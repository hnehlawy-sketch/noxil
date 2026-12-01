#!/usr/bin/env -S node --import tsx
import { pathToFileURL } from "node:url";
import {
  buildNoxilReleaseNoxHubPlan,
  parseNoxilReleaseNoxHubPlanArgs,
} from "./lib/noxil-release-noxhub-plan.ts";

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const args = parseNoxilReleaseNoxHubPlanArgs(process.argv.slice(2));
  const plan = await buildNoxilReleaseNoxHubPlan(args);
  console.log(JSON.stringify(plan, null, 2));
}
