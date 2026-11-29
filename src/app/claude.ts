// Claude Artifact のランタイム（window.claude）への入り口。
// claude.ai で Artifact として開いたときだけ使える。それ以外（GitHub Pages、手元の開発サーバー）では null を返す。
// 型は Artifact のランタイム規約 0.2.99 のうち、使う部分だけを書いている。

import type { DbApi, UserApi } from "./storage-db";

export type ModelTier = "quick" | "default" | "complex";

export type SampleResult = { text: string; truncated: boolean; modelTierApplied?: ModelTier; modelApplied?: string };
export type SampleError = { code: string; message: string; text?: string };
export type SampleFn = (
  input: string,
  options?: { modelTier?: ModelTier; cache?: boolean; signal?: AbortSignal; onText?: (u: { text: string; delta: string }) => void },
) => Promise<SampleResult>;
export type DownloadsApi = { save(file: { filename: string; data: string }): Promise<unknown> };

type ClaudeRuntime = { use(name: string): Promise<unknown> };

function runtime(): ClaudeRuntime | null {
  const c = (window as unknown as { claude?: { use?: unknown } }).claude;
  return c && typeof c.use === "function" ? (c as ClaudeRuntime) : null;
}

async function use<T>(name: string): Promise<T | null> {
  const r = runtime();
  if (!r) return null;
  try {
    return ((await r.use(name)) as T | null) ?? null;
  } catch {
    return null;
  }
}

export const getSample = (): Promise<SampleFn | null> => use<SampleFn>("sample");
export const getDownloads = (): Promise<DownloadsApi | null> => use<DownloadsApi>("downloads");
export const getDb = (): Promise<DbApi | null> => use<DbApi>("db");
export const getUser = (): Promise<UserApi | null> => use<UserApi>("user");

export function isSampleError(e: unknown): e is SampleError {
  return typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string";
}
