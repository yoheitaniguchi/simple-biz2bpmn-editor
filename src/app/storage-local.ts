// 保存先：ブラウザの localStorage（S2、Web 版＝GitHub Pages など）。
// GitHub Pages は同じオリジンを他の PoC と共有するので、キーにこのアプリの名前空間を付ける（要件資料 §6、Issue #1 の R-7）。
// このブラウザの中だけに残る。別の端末には引き継がれない（端末をまたぐ受け渡しは、JSON の書き出しで行う想定）。
import type { StateStore } from "./storage";
import type { RunLog } from "./runlog";

export const LOCAL_KEY = "simple-biz2bpmn-editor:v1:state";

/** Storage の形（テストでは偽物を渡す） */
export type KeyValue = { getItem(k: string): string | null; setItem(k: string, v: string): void };

export function createLocalStore(kv: KeyValue): StateStore {
  return {
    kind: "local-storage",
    label: "このブラウザ（localStorage）",
    load: async () => {
      const raw = kv.getItem(LOCAL_KEY);
      if (raw == null) return null;
      try {
        return JSON.parse(raw) as unknown;
      } catch {
        return null;
      }
    },
    save: async (data) => kv.setItem(LOCAL_KEY, JSON.stringify(data)),
  };
}

export const LOCAL_RUNS_KEY = "simple-biz2bpmn-editor:v1:bench-runs";
/** 置いておく記録の上限（localStorage の容量に収めるため。古い物から消す） */
export const LOCAL_RUNS_MAX = 300;

export function createLocalRunLog(kv: KeyValue & { removeItem(k: string): void }): RunLog {
  const read = (): Record<string, unknown>[] => {
    try {
      const v = JSON.parse(kv.getItem(LOCAL_RUNS_KEY) ?? "[]") as unknown;
      return Array.isArray(v) ? (v as Record<string, unknown>[]) : [];
    } catch {
      return [];
    }
  };
  return {
    label: "このブラウザ（localStorage）",
    add: async (r) => {
      const all = read().filter((x) => x.id !== r.id);
      all.push(r);
      kv.setItem(LOCAL_RUNS_KEY, JSON.stringify(all.slice(-LOCAL_RUNS_MAX)));
    },
    list: async () => read(),
    clear: async () => kv.removeItem(LOCAL_RUNS_KEY),
  };
}

/** 実際の localStorage。プライベートモードなどで使えないときは null */
export function browserLocalStorage(): (KeyValue & { removeItem(k: string): void }) | null {
  try {
    const kv = window.localStorage;
    const probe = LOCAL_KEY + ":probe";
    kv.setItem(probe, "1");
    kv.removeItem(probe);
    return kv;
  } catch {
    return null;
  }
}
