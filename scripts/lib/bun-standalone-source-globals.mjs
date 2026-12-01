/** Type-only runtime bridge for original TypeScript compiled into the standalone image. */
export function createStandaloneSourceGlobals() {
  return `import type { Dirent, PathLike, Stats } from "node:fs";
import type { createRequire } from "node:module";

type StandaloneImageScope = {
  rootDir: string;
  relativePath: string;
  rootRealPath?: string;
};
type StandaloneImageEntry = {
  ok: true;
  path: string;
  rootRealPath: string;
  exists: true;
};
type StandaloneImageFile = {
  ok: true;
  path: string;
  rootRealPath: string;
  contents: Buffer;
  hash: string;
  signature: { size: number; mtimeMs: number; ctimeMs: number };
};
type StandaloneFileScope = {
  rootPath: string;
  rootRealPath?: string;
} & ({ filePath: string; absolutePath?: string } | { absolutePath: string; filePath?: string });
type StandaloneOperationArtifact = {
  rootDir: string;
  hasSource(source: string): boolean;
  resolve(source: string, rejectHardlinks?: boolean): string;
  prepareModule(filename: string): string[];
  linkHost(hostRoot: string): void;
  dispose(): void;
  disposeAsync(): Promise<void>;
};
type StandaloneNativeRequire = {
  (parent: string, specifier: string): unknown;
  resolve(parent: string, ...args: Parameters<NodeJS.RequireResolve>): string;
};

declare global {
  var __noxilStandaloneRootUrl: string;
  var __noxilStandaloneUnrenderedModuleUrl: (marker: string) => string;
  var __noxilStandaloneExternalModulePath: (pathname: string) => string | undefined;
  var __noxilStandaloneExternalModuleResolution: (pathname: string) => { path: string; namespace: string };
  var __noxilStandaloneEmbeddedPath: (pathname: string) => string | undefined;
  var __noxilStandaloneOriginalPath: (filename: string) => string;
  var __noxilStandaloneResolve: (parent: string, specifier: string, from?: string) => string;
  var __noxilStandaloneImport: <T>(
    parent: string,
    specifier: string,
    options: ImportCallOptions | undefined,
    original: () => Promise<T>,
  ) => Promise<T>;
  var __noxilStandaloneCreateRequire: (
    create: typeof createRequire,
    ...args: Parameters<typeof createRequire>
  ) => ReturnType<typeof createRequire>;
  var __noxilStandaloneNativePath: (relative: string) => string;
  var __noxilStandaloneNativeResolve: (parent: string, specifier: unknown) => string | undefined;
  var __noxilStandaloneNativeResolvePaths: (parent: string, specifier: unknown) => string[] | undefined;
  var __noxilStandaloneNativeRequire: StandaloneNativeRequire;

  var __noxilStandaloneImageStat: (filename: PathLike, lstat?: boolean) => Stats | undefined;
  var __noxilStandaloneImageLstat: (filename: PathLike) => Stats | undefined;
  var __noxilStandaloneImageExists: (filename: PathLike) => boolean | undefined;
  var __noxilStandaloneImageRealpath: (filename: PathLike) => string | undefined;
  var __noxilStandaloneImageDirectory: (directory: string, read: () => Dirent[]) => Dirent[];
  var __noxilStandaloneImageCheck: <T extends StandaloneImageScope>(params: T) => StandaloneImageEntry | undefined;
  var __noxilStandaloneImageRead: <T extends StandaloneImageScope>(params: T) => StandaloneImageFile | undefined;
  var __noxilStandaloneModuleOpen: <T extends StandaloneFileScope>(params: T) => StandaloneImageEntry | undefined;
  var __noxilStandaloneHookEntry: <T extends { rootPath: string; absolutePath: string; source: string }>(params: T) => { ok: true; path: string } | undefined;
  var __noxilStandaloneSqliteWorkerModule: (sourceUrl: URL) => { modulePath: string; moduleUrl: string } | undefined;
  var __noxilStandaloneDoctorHash: (filename: string) => string | undefined;

  var __noxilStandaloneLoadPluginModule: (target: string) => { moduleExport: unknown } | undefined;
  var __noxilStandaloneCaptureOperationArtifact: (
    capture: (rootDir: string, selected?: string | readonly string[]) => StandaloneOperationArtifact,
    rootDir: string,
    selected?: string | readonly string[],
  ) => StandaloneOperationArtifact;
  var __noxilStandaloneFingerprintArtifact: <T extends { origin: string; rootDir: string; source?: string; sourcePreferred?: boolean }>(record: T) => string | undefined;
}
`;
}
