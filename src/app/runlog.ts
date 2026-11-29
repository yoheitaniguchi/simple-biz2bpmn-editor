// S3：比較の実行の記録を置く場所の差し替え口。保存先（storage.ts）と同じ考え方。
// Artifact 版は db（本人だけの場所）、Web 版は localStorage、どちらも使えなければ画面を閉じるまでの間だけ持つ。

export interface RunLog {
  /** 画面に出す置き場所の説明 */
  label: string;
  /** 1 件足す（id が同じなら上書き） */
  add(record: { id: string } & Record<string, unknown>): Promise<void>;
  /** すべて読む。中身の検証は呼ぶ側（core/bench.ts の isRunRecord）で行う */
  list(): Promise<unknown[]>;
  /** すべて消す */
  clear(): Promise<void>;
}

/** 画面を閉じるまでの間だけ持つ */
export function memoryRunLog(reason: string): RunLog {
  const m = new Map<string, unknown>();
  return {
    label: `画面を閉じると消えます（${reason}）`,
    add: async (r) => void m.set(r.id, r),
    list: async () => [...m.values()],
    clear: async () => m.clear(),
  };
}
