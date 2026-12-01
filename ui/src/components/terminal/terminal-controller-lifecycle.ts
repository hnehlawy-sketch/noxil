import type { GhosttyTerminalController } from "@noxil/libterminal/browser";

export function disposeTerminalController(
  controller: GhosttyTerminalController,
  host: HTMLDivElement,
): void {
  try {
    controller.dispose();
  } catch {
    // A partially initialized controller may fail during best-effort teardown.
  } finally {
    host.remove();
  }
}
