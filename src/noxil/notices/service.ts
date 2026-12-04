import { resolveStateDir } from "../../config/state-dir.js";
import { openNoxilNotices } from "./notices.js";

/** Opened per call so it follows the current state dir (env can change in tests and after migration). */
export function getNoxilNotices() {
  return openNoxilNotices(resolveStateDir());
}
