import { formatErrorMessage } from "../../infra/errors.js";
import { revokeSqliteDatabaseAdmissionsForPath } from "../../infra/sqlite-database-admission.js";
import { closeNoxilStateDatabaseByPathAsync } from "../../state/noxil-state-db.js";
import { resolveNoxilStateSqlitePath } from "../../state/noxil-state-db.paths.js";
import { suspendUpdateProgressForDoctor } from "./progress.js";
import type { UpdateCommandOptions } from "./shared.js";

/**
 * Restart the Gateway without holding the updater's shared-state readers, so the
 * successor can run its in-place boot migrations under exclusive custody. Once
 * `restart` settles (the new Gateway is verified or the restart failed), handles
 * opened meanwhile are retired and path admissions revoked before remaining steps
 * reopen the database. Update Doctor children use the same close, revoke and
 * progress suspension around their exclusive custody.
 */
export async function withUpdateStateReleasedAcrossRestart<T>(
  run: UpdateCommandOptions["run"],
  restart: () => Promise<T>,
): Promise<T> {
  const statePath = resolveNoxilStateSqlitePath(run?.env ?? process.env);
  const resumeProgress = run ? await suspendUpdateProgressForDoctor(run.runId) : () => {};
  const reopen = async () => {
    try {
      await closeNoxilStateDatabaseByPathAsync(statePath);
    } finally {
      try {
        revokeSqliteDatabaseAdmissionsForPath(statePath);
      } finally {
        resumeProgress();
      }
    }
  };
  let result: T;
  try {
    await closeNoxilStateDatabaseByPathAsync(statePath);
    result = await restart();
  } catch (error) {
    // A failed reopen must not hide why the restart stopped.
    await reopen().catch((reopenError: unknown) => {
      throw new AggregateError([error, reopenError], formatErrorMessage(error), { cause: error });
    });
    throw error;
  }
  await reopen();
  return result;
}
