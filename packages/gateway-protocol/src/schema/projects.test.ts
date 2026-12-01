import { it } from "vitest";
import * as S from "../index.js";
import { check, copies, schemaValidation } from "./protocol-validation.test-support.js";

const gitUrl = "https://github.com/hnehlawy-sketch/noxil.git";
const project = {
  id: "noxil",
  displayName: "Noxil",
  repoRoot: "/repo/noxil",
  originUrl: gitUrl,
  source: "registered",
};
const listResult = schemaValidation(S.ProjectsListResultSchema);
const summary = schemaValidation(S.ProjectSummarySchema);

it("validates closed project method inputs", () => {
  check(
    S.validateProjectsCheckoutOptionsParams,
    [{ projectId: "project", agentId: "main" }],
    [{ projectId: "project" }, { projectId: "project", agentId: "main", cwd: "/private" }],
  );
  check(
    S.validateProjectsListParams,
    [{}, { includeObserved: true }, { includeObserved: false }],
    [{ includeObserved: "yes" }, { extra: true }],
  );
  check(S.validateProjectsRegisterParams, [{ path: "/repo", name: "Noxil" }], [{ path: "" }]);
  check(S.validateProjectsAddParams, [{ gitUrl }], [{ gitUrl: "" }, { gitUrl, unexpected: true }]);
  check(S.validateProjectsSearchRemoteParams, [{ query: "noxil" }], [{ query: "" }]);
  check(
    S.validateProjectsRemoveParams,
    [{ id: "noxil-2", deleteCheckout: true }],
    [{ id: "workspace:main" }],
  );
  check(
    S.validateProjectsRenameParams,
    [{ projectId: "noxil-2", name: "Noxil" }],
    [
      { projectId: "workspace:main", name: "Main" },
      { projectId: "noxil", name: " " },
      { projectId: "noxil", name: "x".repeat(129) },
      { projectId: "noxil" },
    ],
  );
});
it("accepts remote search results", () => {
  schemaValidation(S.ProjectsSearchRemoteResultSchema).accepts({
    credential: "missing",
    projects: [
      {
        name: "noxil",
        fullName: "noxil/noxil",
        cloneUrl: gitUrl,
        webUrl: "https://github.com/hnehlawy-sketch/noxil",
        private: false,
      },
    ],
  });
});
it("accepts workspace and stored project records", () => {
  listResult.accepts({ projects: [] });
  listResult.accepts({
    projects: [
      project,
      { ...project, source: "cloned" },
      { id: "workspace:main", displayName: "noxil", source: "workspace", agentId: "main" },
    ],
  });
  listResult.rejects({ observedProjects: [] });
});
it("bounds observed projects and checkout lists", () => {
  const observed = {
    name: "noxil",
    originUrl: gitUrl,
    checkouts: [{ runnerId: "gateway", path: "/repo/noxil" }],
    lastUsedAt: 1,
  };
  summary.accepts(observed);
  const checkouts = copies(observed.checkouts[0], S.PROJECTS_LIST_MAX_CHECKOUTS_PER_PROJECT + 1);
  summary.rejects({ ...observed, checkouts });
  const observedProjects = copies(observed, S.PROJECTS_LIST_DEFAULT_LIMIT + 1);
  listResult.rejects({ projects: [], observedProjects });
});
it("bounds additive session project IDs and remote URLs", () => {
  check(
    S.validateSessionsCreateParams,
    [
      { agentId: "main", projectId: "noxil" },
      { agentId: "main", projectGitUrl: gitUrl },
    ],
    [
      { agentId: "main", projectId: "" },
      { agentId: "main", projectGitUrl: "" },
      { agentId: "main", projectGitUrl: "x".repeat(2_049) },
    ],
  );
});
