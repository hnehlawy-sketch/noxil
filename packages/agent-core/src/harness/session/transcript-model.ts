export const NOXIL_TRANSCRIPT_ARTIFACT_PROVIDER = "noxil" as const;

/** Transcript authorship is not an inference model, even when the message is replayable. */
export function isTranscriptArtifactProvider(provider: unknown): boolean {
  return provider === NOXIL_TRANSCRIPT_ARTIFACT_PROVIDER;
}
