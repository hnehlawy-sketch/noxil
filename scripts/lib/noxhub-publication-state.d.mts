export type NoxHubPublicationState =
  | { state: "published" | "absent" }
  | { state: "pending"; stage: "staging"; attemptId?: never }
  | { state: "pending"; stage: "checks" | "finalization"; attemptId: string }
  | { state: "failed"; attemptId?: string; recoverable: boolean };

export function isNoxHubPublishAttemptId(value: unknown): value is string;
export function classifyNoxHubPublication(
  body: unknown,
  expected: { name: string; version: string },
): NoxHubPublicationState | null;

export function waitForNoxHubPublicVersion(
  entry: { name: string; version: string; attemptId?: string },
  options: {
    deadline: number;
    fetchImpl: typeof fetch;
    onState: (publication: NoxHubPublicationState) => void;
  },
): Promise<void>;
