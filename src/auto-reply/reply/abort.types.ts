import type {
  AsyncSessionSourceCheck,
  SessionSourceCheck,
} from "../../config/sessions/session-source-authority.js";
import type { NoxilConfig } from "../../config/types.noxil.js";
import type { FinalizedRuntimeMsgContext } from "../templating.js";

export type FastAbortRequestParams = {
  ctx: FinalizedRuntimeMsgContext;
  cfg: NoxilConfig;
  isCommandTargetCurrent?: SessionSourceCheck | AsyncSessionSourceCheck;
  onAbortRequest?: () => void;
};

export type FastAbortResult = {
  handled: boolean;
  aborted: boolean;
  rejectionReason?: "finalizing";
  localModelMayStillBeFinishing?: true;
  stoppedSubagents?: number;
  failedSubagents?: number;
};

export type FastAbortResolver = (params: FastAbortRequestParams) => Promise<FastAbortResult>;

export type FormatAbortReplyText = (
  stoppedSubagents?: number,
  rejectionReason?: "finalizing",
  failedSubagents?: number,
  localModelMayStillBeFinishing?: boolean,
) => string;
