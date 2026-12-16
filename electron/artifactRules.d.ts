// Type surface of electron/artifactRules.js. Keep in sync with its exports.
// flux-core/artifactStandard.ts imports the rules; without this file the headless type-check
// (tsconfig.headless.json) would check the whole JS module, including the bridge that runs
// inside an artifact page.

export const ARTIFACT_SCHEME: "flux-artifact";
/** Reserved path, never a file: the script the server adds to every page. */
export const ARTIFACT_BRIDGE_PATH: "/__flux__/bridge.js";
/** The folder a project keeps its own artifacts in. */
export const PROJECT_ARTIFACT_DIR: "artifacts";
export const ARTIFACT_LIMITS: Readonly<{ depth: number; dirs: number; artifacts: number; head: number }>;
export const ARTIFACT_BRIDGE_TAG: string;

export function skipArtifactDir(name: string): boolean;
export function isHtmlName(name: string): boolean;
/** What one folder holds, from the names in it. */
export function classifyArtifactFolder(
  entries: { name: string; dir: boolean }[],
): { kind: "artifact"; entry: string; pages: string[] } | { kind: "group"; files: string[]; dirs: string[] };
/** The page's <title>, from the first bytes of its text; "" when it has none. */
export function htmlTitle(head: string): string;
export function artifactNameTitle(name: string): string;
/** The file a request names, relative to its root, or null when the path may not be served. */
export function artifactRequestRel(pathname: string): string | null;
export function artifactUrlPath(rel: string): string;
export function artifactMime(rel: string): string;
export function artifactCsp(opts?: { network?: boolean }): string;
/** A BYTE offset into the page's first bytes (read as latin1) where the bridge script goes. */
export function bridgeInsertIndex(head: string): number;
/** Runs INSIDE an artifact page (serialised by artifactBridgeSource); never called by the app. */
export function artifactBridge(): void;
export function artifactBridgeSource(): string;
