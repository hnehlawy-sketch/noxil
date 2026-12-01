export function reportLauncherUsageError(exitCode: number): void {
  if (exitCode !== 0 && process.env.NOXIL_LAUNCHER_IPC === "1" && process.connected) {
    process.send?.({ type: "noxil.usage-error", exitCode }, () => {});
  }
}
