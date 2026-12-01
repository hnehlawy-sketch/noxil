import { closeNoxilStateDatabaseAsync } from "noxil/plugin-sdk/sqlite-runtime-testing";
import { afterAll, afterEach, vi } from "vitest";

afterEach(async () => {
  await closeNoxilStateDatabaseAsync();
});

afterAll(() => {
  vi.doUnmock("./reply-dispatcher.js");
  vi.doUnmock("./reasoning-preview.js");
  vi.doUnmock("./send.js");
  vi.doUnmock("./media.js");
  vi.doUnmock("noxil/plugin-sdk/media-runtime");
  vi.doUnmock("./client.js");
  vi.doUnmock("./bot-name.js");
  vi.doUnmock("noxil/plugin-sdk/conversation-runtime");
  vi.resetModules();
});
