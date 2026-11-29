// 保存先：Claude Artifact の db（S2、Artifact 版）。
// 本人だけが読める場所（data/users/<自分の id>/）に 1 件の文書として置く（K-10）。サーバー側に残るので、別の端末から開いても残る。
// 型は Artifact のランタイム規約 0.2.99 のうち、使う部分だけを書いている。
import type { StateStore } from "./storage";

type Snap = { exists: boolean; data(): Record<string, unknown> | undefined };
type DocRef = { get(): Promise<Snap>; set(data: Record<string, unknown>): Promise<void> };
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
