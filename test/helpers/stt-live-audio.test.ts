// STT live audio tests validate live speech-to-text audio fixtures.
import {
  expectNoxilLiveTranscriptMarker,
  normalizeTranscriptForMatch,
  NOXIL_LIVE_TRANSCRIPT_MARKER_RE,
} from "noxil/plugin-sdk/provider-test-contracts";
import { describe, expect, it } from "vitest";

describe("normalizeTranscriptForMatch", () => {
  it("normalizes punctuation and common Noxil live transcription variants", () => {
    expect(normalizeTranscriptForMatch("Open-Claw integration OK")).toBe("noxilintegrationok");
    expect(normalizeTranscriptForMatch("Testing OpenFlaw realtime transcription")).toMatch(
      /open(?:claw|flaw)/,
    );
    expect(normalizeTranscriptForMatch("OpenCore xAI realtime transcription")).toMatch(
      NOXIL_LIVE_TRANSCRIPT_MARKER_RE,
    );
    expect(normalizeTranscriptForMatch("OpenCL xAI realtime transcription")).toMatch(
      NOXIL_LIVE_TRANSCRIPT_MARKER_RE,
    );
    expectNoxilLiveTranscriptMarker("OpenClar integration OK");
  });
});
