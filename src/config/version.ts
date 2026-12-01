import { parse as parseSemver, type SemVer } from "semver";
import {
  compareNoxilSemver,
  isNoxilCorrectionSemver,
  normalizeLegacyDotBetaVersion,
} from "../infra/semver.js";

/** Parses stable, prerelease, and legacy dot-beta Noxil versions. */
function parseNoxilVersion(raw: string | null | undefined): SemVer | null {
  if (!raw) {
    return null;
  }
  const normalized = normalizeLegacyDotBetaVersion(raw.trim());
  return parseSemver(normalized);
}

export function normalizeNoxilVersionBase(raw: string | null | undefined): string | null {
  const parsed = parseNoxilVersion(raw);
  if (!parsed) {
    return null;
  }
  return `${parsed.major}.${parsed.minor}.${parsed.patch}`;
}

export function compareNoxilVersions(
  a: string | null | undefined,
  b: string | null | undefined,
): number | null {
  const parsedA = parseNoxilVersion(a);
  const parsedB = parseNoxilVersion(b);
  if (!parsedA || !parsedB) {
    return null;
  }
  return compareNoxilSemver(parsedA, parsedB);
}

export function shouldWarnOnTouchedVersion(
  current: string | null | undefined,
  touched: string | null | undefined,
): boolean {
  const parsedCurrent = parseNoxilVersion(current);
  const parsedTouched = parseNoxilVersion(touched);
  if (parsedCurrent && parsedTouched && parsedCurrent.compareMain(parsedTouched) === 0) {
    if (parsedTouched.prerelease.length === 0 || isNoxilCorrectionSemver(parsedTouched)) {
      return false;
    }
  }
  return parsedCurrent !== null && parsedTouched !== null
    ? compareNoxilSemver(parsedCurrent, parsedTouched) < 0
    : false;
}
