import { createSubsystemLogger } from "noxil/plugin-sdk/runtime-env";

export const slackMediaLog = createSubsystemLogger("gateway/channels/slack").child("media");
export { fetchWithRuntimeDispatcher } from "noxil/plugin-sdk/runtime-fetch";
export type { FetchLike } from "noxil/plugin-sdk/media-runtime";
export { captureChannelReadAuthority } from "noxil/plugin-sdk/fetch-runtime";
export { saveRemoteMedia, unlinkIfExists } from "noxil/plugin-sdk/media-runtime";
