export function enableNoxilCompileCache(params: {
  directory: string | undefined;
  env?: NodeJS.ProcessEnv;
  foregroundGateway?: boolean;
}): void;
export function scheduleNoxilCompileCacheFlush(): void;
export function resolveNoxilCompileCacheRespawnEnv(params: {
  directory: string | undefined;
  env?: NodeJS.ProcessEnv;
  foregroundGateway?: boolean;
}): NodeJS.ProcessEnv | undefined;
export function resolveNoxilCompileCacheDirectory(params: {
  installRoot: string;
  env?: NodeJS.ProcessEnv;
  foregroundGateway?: boolean;
  prewarm?: boolean;
}): string | undefined;
export function resolveSafeNodeCompileCacheDirectory(directory: string): string | undefined;
