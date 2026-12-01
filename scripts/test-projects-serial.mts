// Runs test-projects serially with a one-worker Vitest budget.
process.env.NOXIL_TEST_PROJECTS_SERIAL = "1";
process.env.NOXIL_VITEST_MAX_WORKERS = "1";

await import("./test-projects.mts");
