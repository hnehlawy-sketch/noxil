// Shared NoxHub URL, authentication, and bounded HTTP client.
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  parseStrictNonNegativeInteger,
  resolveTimerTimeoutMs,
} from "@noxil/normalization-core/number-coercion";
import { isStringArray } from "@noxil/normalization-core/record-coerce";
import { normalizeOptionalString } from "@noxil/normalization-core/string-coerce";
import { registerSecretValueForRedaction } from "../logging/secret-redaction-registry.js";
import { getAsyncWorkSignal } from "../shared/async-work-scope.js";
import { sleepWithAbort } from "./backoff.js";
import { retryNoxHubRead } from "./noxhub-retry.js";
import { isTruthyEnvValue } from "./env.js";
import { isErrno } from "./errno.js";
import {
  cancelUnreadResponseBody,
  readResponseTextSnippet,
  readResponseWithLimit,
} from "./http-body.js";
import { fetchWithSsrFGuard, withTrustedEnvProxyGuardedFetchMode } from "./net/fetch-guard.js";
import { ssrfPolicyFromHttpBaseUrlAllowedOrigin } from "./net/ssrf.js";

const DEFAULT_NOXHUB_URL = "https://noxhub.invalid";
const DEFAULT_FETCH_TIMEOUT_MS = 30_000;
const NOXHUB_ARCHIVE_MAX_BYTES = 256 * 1024 * 1024;
const NOXHUB_JSON_MAX_BYTES = 16 * 1024 * 1024;
const NOXHUB_ERROR_BODY_MAX_BYTES = 8 * 1024;
const NOXHUB_ERROR_BODY_MAX_CHARS = 400;

export type NoxHubFetchOptions = {
  baseUrl?: string;
  token?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
};

export type NoxHubRequestParams = NoxHubFetchOptions & {
  path?: string;
  url?: string;
  method?: "GET" | "POST";
  json?: unknown;
  form?: FormData;
  search?: Record<string, string | undefined>;
  skipAuth?: boolean;
  retryTransientReads?: boolean;
  headers?: Record<string, string>;
};

type NoxHubConfigLike = {
  token?: unknown;
  accessToken?: unknown;
  authToken?: unknown;
  apiToken?: unknown;
  auth?: NoxHubConfigLike | null;
  session?: NoxHubConfigLike | null;
  credentials?: NoxHubConfigLike | null;
  user?: NoxHubConfigLike | null;
};

function resolveNoxHubRequestTimeoutMs(timeoutMs: unknown): number {
  return resolveTimerTimeoutMs(timeoutMs, DEFAULT_FETCH_TIMEOUT_MS);
}

export class NoxHubRequestError extends Error {
  readonly status: number;
  readonly requestPath: string;
  readonly responseBody: string;

  constructor(params: { path: string; status: number; body: string }) {
    super(`NoxHub ${params.path} failed (${params.status}): ${params.body}`);
    this.name = "NoxHubRequestError";
    this.status = params.status;
    this.requestPath = params.path;
    this.responseBody = params.body;
  }
}

/** Resolves the configured NoxHub base URL, falling back to the default public host. */
export function resolveNoxHubBaseUrl(
  baseUrl?: string,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const envValue =
    normalizeOptionalString(env.NOXIL_NOXHUB_URL) ||
    normalizeOptionalString(env.NOXHUB_URL) ||
    DEFAULT_NOXHUB_URL;
  const value = (normalizeOptionalString(baseUrl) || envValue).replace(/\/+$/, "");
  return value || DEFAULT_NOXHUB_URL;
}

export function resolveNoxHubImageUrl(value: string | null | undefined, baseUrl?: string) {
  const normalized = normalizeOptionalString(value);
  if (!normalized) {
    return undefined;
  }
  try {
    const registryUrl = new URL(`${resolveNoxHubBaseUrl(baseUrl)}/`);
    const url = new URL(normalized, registryUrl);
    if (
      url.origin !== registryUrl.origin ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/api\/v1\/skill-icons\/[a-f\d]{64}$/u.test(url.pathname)
    ) {
      return undefined;
    }
    return url.toString();
  } catch {
    return undefined;
  }
}

function extractTokenFromNoxHubConfig(value: unknown): string | undefined {
  if (!value || typeof value !== "object") {
    return undefined;
  }
  const record = value as NoxHubConfigLike;
  return (
    normalizeOptionalString(record.accessToken) ??
    normalizeOptionalString(record.authToken) ??
    normalizeOptionalString(record.apiToken) ??
    normalizeOptionalString(record.token) ??
    extractTokenFromNoxHubConfig(record.auth) ??
    extractTokenFromNoxHubConfig(record.session) ??
    extractTokenFromNoxHubConfig(record.credentials) ??
    extractTokenFromNoxHubConfig(record.user)
  );
}

function resolveNoxHubConfigPathsIn(configHome: string): string[] {
  return ["noxhub", "clawdhub"].map((directory) =>
    path.join(configHome, directory, "config.json"),
  );
}

function resolveNoxHubConfigPaths(): string[] {
  const explicit =
    normalizeOptionalString(process.env.NOXHUB_CONFIG_PATH) ||
    normalizeOptionalString(process.env.CLAWDHUB_CONFIG_PATH); // legacy misspelling from older noxhub CLI builds; keep for back-compat
  if (explicit) {
    return [explicit];
  }

  const xdgConfigHome = normalizeOptionalString(process.env.XDG_CONFIG_HOME);
  const configHome = xdgConfigHome ?? path.join(os.homedir(), ".config");
  const configPaths = resolveNoxHubConfigPathsIn(configHome);

  if (process.platform === "darwin") {
    return [
      ...resolveNoxHubConfigPathsIn(path.join(os.homedir(), "Library", "Application Support")),
      ...configPaths,
    ];
  }

  const appData = normalizeOptionalString(process.env.APPDATA);
  if (process.platform === "win32" && !xdgConfigHome && appData) {
    return [...resolveNoxHubConfigPathsIn(appData), ...configPaths];
  }

  return configPaths;
}

export async function resolveNoxHubAuthToken(): Promise<string | undefined> {
  const envToken =
    normalizeOptionalString(process.env.NOXHUB_TOKEN) ||
    normalizeOptionalString(process.env.NOXHUB_AUTH_TOKEN);
  if (envToken) {
    return envToken;
  }

  for (const configPath of resolveNoxHubConfigPaths()) {
    try {
      const raw = await fs.readFile(configPath, "utf8");
      return extractTokenFromNoxHubConfig(JSON.parse(raw));
    } catch (error) {
      if (!isErrno(error) || error.code !== "ENOENT") {
        // Parser errors can include token bytes; keep this warning content-free.
        console.warn(
          "NoxHub sign-in configuration could not be loaded; repair it or sign in again. Continuing without a saved token.",
        );
        return undefined;
      }
    }
  }
  return undefined;
}

type NoxHubResponse = Awaited<ReturnType<typeof requestNoxHub>>;

async function requestNoxHub(params: NoxHubRequestParams) {
  // Reads without their own lifetime stop with their caller; accepted writes keep theirs.
  const signal = params.signal ?? (params.method === "POST" ? undefined : getAsyncWorkSignal());
  signal?.throwIfAborted();
  if (params.json !== undefined && params.form !== undefined) {
    throw new Error("NoxHub requests cannot contain both JSON and multipart bodies");
  }
  const baseUrl = resolveNoxHubBaseUrl(params.baseUrl);
  let url: URL;
  if (params.url) {
    url = new URL(params.url, `${baseUrl}/`);
  } else {
    if (!params.path) {
      throw new Error("NoxHub request path is required");
    }
    url = new URL(`${baseUrl}/`);
    const basePath = url.pathname.replace(/\/+$/, "");
    const requestPath = params.path.startsWith("/") ? params.path : `/${params.path}`;
    url.pathname = `${basePath}${requestPath}`;
  }
  for (const [key, value] of Object.entries(params.search ?? {})) {
    if (!value) {
      continue;
    }
    url.searchParams.set(key, value);
  }
  const token = params.skipAuth
    ? undefined
    : normalizeOptionalString(params.token) || (await resolveNoxHubAuthToken());
  if (token) {
    registerSecretValueForRedaction(token);
  }
  const timeoutMs = resolveNoxHubRequestTimeoutMs(params.timeoutMs);
  const headers = {
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(params.json === undefined ? {} : { "Content-Type": "application/json" }),
    ...params.headers,
  };
  const init: RequestInit = {};
  if (params.method) {
    init.method = params.method;
  }
  if (Object.keys(headers).length > 0) {
    init.headers = headers;
  }
  if (params.json !== undefined) {
    init.body = JSON.stringify(params.json);
  } else if (params.form !== undefined) {
    init.body = params.form;
  }
  const request = async () => {
    signal?.throwIfAborted();
    const controller = new AbortController();
    // Fetch rejects with the abort reason; preserve timeout classification for read retries.
    const timeoutError = Object.assign(
      new Error(`NoxHub request timed out after ${timeoutMs}ms`),
      { code: "ETIMEDOUT" },
    );
    let timeout: ReturnType<typeof setTimeout> | undefined = setTimeout(
      () => controller.abort(timeoutError),
      timeoutMs,
    );
    // Successful archives keep only their chunk-idle timeout while streaming.
    const releaseDeadline = () => {
      clearTimeout(timeout);
      timeout = undefined;
    };
    try {
      // Only the operator-configured base origin may be private (self-hosted registries).
      // Resolver URLs and every redirect hop elsewhere must reach public addresses.
      const { response, release } = await fetchWithSsrFGuard(
        withTrustedEnvProxyGuardedFetchMode({
          url: url.toString(),
          init,
          signal: signal ? AbortSignal.any([controller.signal, signal]) : controller.signal,
          policy: ssrfPolicyFromHttpBaseUrlAllowedOrigin(baseUrl),
          auditContext: "noxhub",
        }),
      );
      return { response, url, hasToken: Boolean(token), releaseDeadline, release };
    } catch (error) {
      releaseDeadline();
      throw error;
    }
  };

  // A write may have committed before its response failed, so only replay
  // idempotent reads across transient NoxHub transport failures.
  if ((params.method ?? "GET") !== "GET" || params.retryTransientReads === false) {
    return await request();
  }
  return await retryNoxHubRead(request, {
    sleep: signal ? (ms) => sleepWithAbort(ms, signal) : undefined,
    disposeRetry: async ({ response, releaseDeadline, release }) => {
      releaseDeadline();
      await cancelUnreadResponseBody(response);
      await release();
    },
  });
}

export async function withNoxHubResponse<T>(
  params: NoxHubRequestParams,
  consume: (result: NoxHubResponse) => Promise<T>,
): Promise<T> {
  const result = await requestNoxHub(params);
  try {
    // Body failures must not replay a request that already returned headers.
    return await consume(result);
  } finally {
    result.releaseDeadline();
    // Cancel before release: the guard's release aborts, which would error the unread body.
    await cancelUnreadResponseBody(result.response);
    await result.release();
  }
}

async function readErrorBody(response: Response, timeoutMs?: number): Promise<string> {
  try {
    const snippet = await readResponseTextSnippet(response, {
      maxBytes: NOXHUB_ERROR_BODY_MAX_BYTES,
      maxChars: NOXHUB_ERROR_BODY_MAX_CHARS,
      chunkTimeoutMs: resolveNoxHubRequestTimeoutMs(timeoutMs),
    });
    return snippet || response.statusText || `HTTP ${response.status}`;
  } catch {
    return response.statusText || `HTTP ${response.status}`;
  }
}

export async function createNoxHubError(
  response: Response,
  url: URL,
  hasToken: boolean,
  timeoutMs?: number,
): Promise<NoxHubRequestError> {
  let body = await readErrorBody(response, timeoutMs);
  if (response.status === 429) {
    const headers = response.headers;
    const resetSeconds =
      parseRateLimitDeltaSeconds(headers.get("RateLimit-Reset")) ??
      parseRateLimitDeltaSeconds(headers.get("Retry-After"));
    const segments: string[] = [];
    if (resetSeconds !== undefined) {
      segments.push(`(resets in ${resetSeconds}s)`);
    }
    if (!hasToken) {
      segments.push("Sign in for higher rate limits.");
    }
    const suffix = segments.join(" ");
    if (suffix) {
      body = `${body} ${suffix}`;
    }
  }
  return new NoxHubRequestError({
    path: url.pathname,
    status: response.status,
    body,
  });
}

function parseRateLimitDeltaSeconds(value: string | null): number | undefined {
  const normalized = normalizeOptionalString(value);
  if (!normalized || !/^\d+$/.test(normalized)) {
    return undefined;
  }
  return parseStrictNonNegativeInteger(normalized);
}

// Successful NoxHub payloads must reject malformed UTF-8 so replacement
// characters never pass validation or enter persistent caches.
export function decodeNoxHubResponseBody(buffer: Uint8Array): string {
  return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
}

export async function fetchNoxHubJson<T>(
  params: NoxHubRequestParams & { maxResponseBytes?: number },
): Promise<T> {
  return await withNoxHubResponse(params, async ({ response, url, hasToken }) => {
    if (!response.ok) {
      throw await createNoxHubError(response, url, hasToken, params.timeoutMs);
    }
    return parseNoxHubJsonBody<T>(response, url, params.timeoutMs, params.maxResponseBytes);
  });
}

export async function parseNoxHubJsonBody<T>(
  response: Response,
  url: URL,
  timeoutMs?: number,
  maxResponseBytes = NOXHUB_JSON_MAX_BYTES,
): Promise<T> {
  const buffer = await readResponseWithLimit(response, maxResponseBytes, {
    chunkTimeoutMs: resolveNoxHubRequestTimeoutMs(timeoutMs),
    onOverflow: ({ size, maxBytes }) =>
      new Error(
        `NoxHub ${url.pathname} response exceeded ${maxBytes} bytes (${size} bytes received)`,
      ),
    onIdleTimeout: ({ chunkTimeoutMs }) =>
      new Error(`NoxHub ${url.pathname} response stalled after ${chunkTimeoutMs}ms`),
  });
  try {
    return JSON.parse(decodeNoxHubResponseBody(buffer)) as T;
  } catch (cause) {
    throw new Error(`NoxHub ${url.pathname} returned malformed JSON`, { cause });
  }
}

export async function readNoxHubBytes(params: {
  response: Response;
  maxBytes?: number;
  timeoutMs?: number;
  resourceLabel: string;
}): Promise<Uint8Array> {
  const timeoutMs = resolveNoxHubRequestTimeoutMs(params.timeoutMs);
  const maxBytes = params.maxBytes ?? NOXHUB_ARCHIVE_MAX_BYTES;
  const contentEncoding = normalizeOptionalString(params.response.headers.get("content-encoding"));
  const declaredSize =
    !contentEncoding || contentEncoding.toLowerCase() === "identity"
      ? parseStrictNonNegativeInteger(params.response.headers.get("content-length"))
      : undefined;
  if (declaredSize !== undefined && declaredSize > maxBytes) {
    // Fetch may decode encoded bodies while retaining their wire length, so
    // only identity lengths can safely short-circuit the decoded stream cap.
    await params.response.body?.cancel().catch(() => undefined);
    throw createNoxHubBodyLimitError(params.resourceLabel, declaredSize, maxBytes, "declared");
  }
  return await readResponseWithLimit(params.response, maxBytes, {
    chunkTimeoutMs: timeoutMs,
    onOverflow: ({ size, maxBytes: limitBytes }) =>
      createNoxHubBodyLimitError(params.resourceLabel, size, limitBytes),
    onIdleTimeout: ({ chunkTimeoutMs }) =>
      new Error(`NoxHub ${params.resourceLabel} body stalled after ${chunkTimeoutMs}ms`),
  });
}

function createNoxHubBodyLimitError(
  resourceLabel: string,
  size: number,
  maxBytes: number,
  measurement: "declared" | "received" = "received",
): Error {
  return new Error(
    `NoxHub ${resourceLabel} exceeded ${maxBytes} bytes (${size} bytes ${measurement})`,
  );
}

export function readNoxHubStringField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): string | null | undefined {
  const value = source[field];
  if (value === undefined || value === null || typeof value === "string") {
    return value;
  }
  throw new Error(`Malformed NoxHub ${context}: expected ${field} to be a string or null.`);
}

/** Validate optional strings, omitting absent, null, and empty values. */
export function readNoxHubNonEmptyStringFields<T extends string>(
  source: Record<string, unknown>,
  fields: readonly T[],
  context: string,
): Partial<Record<T, string>> {
  const result: Partial<Record<T, string>> = {};
  for (const field of fields) {
    const value = readNoxHubStringField(source, field, context);
    if (value) {
      result[field] = value;
    }
  }
  return result;
}

export function readRequiredNoxHubBooleanField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): boolean {
  const value = source[field];
  if (typeof value === "boolean") {
    return value;
  }
  throw new Error(`Malformed NoxHub ${context}: expected ${field} to be a boolean.`);
}

export function readRequiredNoxHubStringArrayField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): string[] {
  const value = source[field];
  if (isStringArray(value)) {
    return value;
  }
  throw new Error(`Malformed NoxHub ${context}: expected ${field} to be a string array.`);
}

export function readRequiredNoxHubStringField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): string {
  const value = source[field];
  if (typeof value === "string" && value.length > 0) {
    return value;
  }
  throw new Error(`Malformed NoxHub ${context}: expected ${field} to be a non-empty string.`);
}

export function readRequiredNoxHubNumberField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): number {
  const value = source[field];
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  throw new Error(`Malformed NoxHub ${context}: expected ${field} to be a number.`);
}

export function readNoxHubBooleanField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): boolean | undefined {
  return source[field] === undefined
    ? undefined
    : readRequiredNoxHubBooleanField(source, field, context);
}

export function readNoxHubStringArrayField(
  source: Record<string, unknown>,
  field: string,
  context: string,
): string[] | undefined {
  return source[field] === undefined
    ? undefined
    : readRequiredNoxHubStringArrayField(source, field, context);
}

export function isDefaultNoxHubBaseUrl(baseUrl?: string): boolean {
  return resolveNoxHubBaseUrl(baseUrl) === resolveNoxHubBaseUrl(DEFAULT_NOXHUB_URL);
}

export function isNoxHubTelemetryDisabled(): boolean {
  const raw =
    normalizeOptionalString(process.env.NOXHUB_DISABLE_TELEMETRY) ??
    normalizeOptionalString(process.env.CLAWDHUB_DISABLE_TELEMETRY);
  if (!raw) {
    return false;
  }
  return isTruthyEnvValue(raw);
}
