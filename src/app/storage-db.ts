// 保存先：Claude Artifact の db（S2、Artifact 版）。
// 本人だけが読める場所（data/users/<自分の id>/）に 1 件の文書として置く（K-10）。サーバー側に残るので、別の端末から開いても残る。
// 型は Artifact のランタイム規約 0.2.99 のうち、使う部分だけを書いている。
import type { StateStore } from "./storage";
import type { RunLog } from "./runlog";

type Snap = { id: string; exists: boolean; data(): Record<string, unknown> | undefined };
type CollRef = { doc(id: string): DocRef; get(): Promise<{ docs: Snap[] }> };
type DocRef = { get(): Promise<Snap>; set(data: Record<string, unknown>): Promise<void>; delete(): Promise<void>; collection(path: string): CollRef };
export type DbApi = { doc(path: string): DocRef };
export type UserApi = { id(): Promise<string | null> };

/** 文書の場所。db の決まりで、文書は偶数個の区切り（data/users/<id>/<文書>） */
export const stateDocPath = (userId: string): string => `data/users/${userId}/biz2bpmn-state`;

export async function createDbStore(db: DbApi, user: UserApi): Promise<StateStore | null> {
  const id = await user.id();
  if (!id) return null;
  const ref = db.doc(stateDocPath(id));
  return {
    kind: "artifact-db",
    label: "Artifact の保存領域（本人のみ。別の端末からも読めます）",
    load: async () => {
      const s = await ref.get();
      return s.exists ? (s.data() ?? null) : null;
    },
    save: (data) => ref.set(data),
  };
}

/** S3 の比較の記録の場所：data/users/<id>/bench の下の runs（1 回の実行＝1 件の文書） */
export const runsCollectionOf = (db: DbApi, userId: string): CollRef => db.doc(`data/users/${userId}/bench`).collection("runs");

export async function createDbRunLog(db: DbApi, user: UserApi): Promise<RunLog | null> {
  const id = await user.id();
  if (!id) return null;
  const runs = runsCollectionOf(db, id);
  return {
    label: "Artifact の保存領域（本人のみ）",
    add: (r) => runs.doc(r.id).set(r),
    list: async () => (await runs.get()).docs.filter((d) => d.exists).map((d) => d.data()),
    clear: async () => {
      // 1 件ずつ消す（db にまとめて消す命令はない）
      const snap = await runs.get();
      for (const d of snap.docs) await runs.doc(d.id).delete();
    },
  };
}
