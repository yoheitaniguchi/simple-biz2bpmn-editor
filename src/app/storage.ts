// 保存先の差し替え口（S2）。画面はこの形だけを使い、どこへ保存するかは知らない。
// 環境ごとの実装：Artifact 版は db（storage-db.ts）、Web 版は localStorage（storage-local.ts）。

export type StoreKind = "artifact-db" | "local-storage" | "none";

export interface StateStore {
  kind: StoreKind;
  /** 画面に出す保存先の説明 */
  label: string;
  /** 保存してある物を読む。無ければ null。中身の検証は呼ぶ側（core/saved.ts）で行う */
  load(): Promise<unknown>;
  /** まるごと書き換える */
  save(data: Record<string, unknown>): Promise<void>;
}

/** 保存できない環境のための入れ物（再読み込みで消える） */
export const noStore = (reason: string): StateStore => ({
  kind: "none",
  label: `保存しません（${reason}）`,
  load: async () => null,
  save: async () => {},
});

/**
 * 書き込みを 1 件ずつに絞る（db の「同じ文書への書き込みは 1 つずつ」の決まりに合わせる。localStorage でも害はない）。
 * 書いている間に来た依頼は、最後の 1 件だけを次に書く。
 */
export function serialWriter(store: StateStore, onDone: (ok: boolean, error?: unknown) => void): (data: Record<string, unknown>) => void {
  let writing = false;
  let pending: Record<string, unknown> | null = null;
  const run = async (data: Record<string, unknown>): Promise<void> => {
    writing = true;
    try {
      await store.save(data);
      onDone(true);
    } catch (e) {
      onDone(false, e);
    } finally {
      writing = false;
      const next = pending;
      pending = null;
      if (next) void run(next);
    }
  };
  return (data) => {
    if (writing) pending = data;
    else void run(data);
  };
}
