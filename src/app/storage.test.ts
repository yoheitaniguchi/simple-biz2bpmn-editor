import { describe, expect, it } from "vitest";
import { serialWriter, noStore, type StateStore } from "./storage";
import { createLocalRunLog, createLocalStore, LOCAL_KEY, LOCAL_RUNS_KEY, LOCAL_RUNS_MAX, type KeyValue } from "./storage-local";
import { createDbRunLog, createDbStore, stateDocPath, type DbApi } from "./storage-db";
import { memoryRunLog } from "./runlog";

const memoryKv = (): KeyValue & { map: Map<string, string>; removeItem(k: string): void } => {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
};

describe("保存先：localStorage（Web 版）", () => {
  it("名前空間つきのキーに JSON で書き、読み戻せる", async () => {
    const kv = memoryKv();
    const store = createLocalStore(kv);
    await store.save({ a: 1 });
    expect([...kv.map.keys()]).toEqual([LOCAL_KEY]);
    expect(LOCAL_KEY.startsWith("simple-biz2bpmn-editor:")).toBe(true);
    expect(await store.load()).toEqual({ a: 1 });
  });
  it("無いとき・壊れているときは null", async () => {
    const kv = memoryKv();
    expect(await createLocalStore(kv).load()).toBeNull();
    kv.setItem(LOCAL_KEY, "{壊れた");
    expect(await createLocalStore(kv).load()).toBeNull();
  });
});

describe("保存先：Artifact の db", () => {
  const fakeDb = () => {
    const docs = new Map<string, Record<string, unknown>>();
    const ref = (path: string): ReturnType<DbApi["doc"]> => ({
      get: async () => ({ id: path.split("/").pop()!, exists: docs.has(path), data: () => docs.get(path) }),
      set: async (data) => void docs.set(path, data),
      delete: async () => void docs.delete(path),
      collection: (name) => {
        const c = `${path}/${name}`;
        return {
          doc: (id) => ref(`${c}/${id}`),
          get: async () => ({
            docs: [...docs.keys()]
              .filter((k) => k.startsWith(c + "/") && !k.slice(c.length + 1).includes("/"))
              .map((k) => ({ id: k.split("/").pop()!, exists: true, data: () => docs.get(k) })),
          }),
        };
      },
    });
    const db: DbApi = { doc: ref };
    return { db, docs };
  };
  it("本人だけの場所（data/users/<id>/）の 1 件の文書に読み書きする", async () => {
    const { db, docs } = fakeDb();
    const store = await createDbStore(db, { id: async () => "u1" });
    expect(store?.kind).toBe("artifact-db");
    expect(await store?.load()).toBeNull();
    await store?.save({ a: 1 });
    expect([...docs.keys()]).toEqual(["data/users/u1/biz2bpmn-state"]);
    expect(await store?.load()).toEqual({ a: 1 });
  });
  it("文書の場所は偶数個の区切り（db の決まり）", () => {
    expect(stateDocPath("u1").split("/")).toHaveLength(4);
  });
  it("利用者の id が無いときは使わない", async () => {
    expect(await createDbStore(fakeDb().db, { id: async () => null })).toBeNull();
  });
});

describe("書き込みを 1 件ずつに絞る", () => {
  it("書いている間の依頼は、最後の 1 件だけを次に書く", async () => {
    const written: unknown[] = [];
    let release: () => void = () => {};
    const store: StateStore = {
      ...noStore("テスト"),
      save: (d) => {
        written.push(d);
        return new Promise<void>((r) => (release = r));
      },
    };
    const results: boolean[] = [];
    const write = serialWriter(store, (ok) => results.push(ok));
    write({ n: 1 });
    write({ n: 2 });
    write({ n: 3 });
    expect(written).toEqual([{ n: 1 }]);
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(written).toEqual([{ n: 1 }, { n: 3 }]);
    release();
    await new Promise((r) => setTimeout(r, 0));
    expect(results).toEqual([true, true]);
  });
  it("失敗を知らせる", async () => {
    const results: boolean[] = [];
    serialWriter({ ...noStore("テスト"), save: async () => Promise.reject(new Error("x")) }, (ok) => results.push(ok))({});
    await new Promise((r) => setTimeout(r, 0));
    expect(results).toEqual([false]);
  });
});

describe("比較の記録の置き場所（S3）", () => {
  it("db：本人だけの場所の bench/runs に 1 件ずつ置き、読み、消す", async () => {
    const docs = new Map<string, Record<string, unknown>>();
    const ref = (path: string): ReturnType<DbApi["doc"]> => ({
      get: async () => ({ id: path.split("/").pop()!, exists: docs.has(path), data: () => docs.get(path) }),
      set: async (data) => void docs.set(path, data),
      delete: async () => void docs.delete(path),
      collection: (name) => ({
        doc: (id) => ref(`${path}/${name}/${id}`),
        get: async () => ({
          docs: [...docs.keys()].filter((k) => k.startsWith(`${path}/${name}/`)).map((k) => ({ id: k.split("/").pop()!, exists: true, data: () => docs.get(k) })),
        }),
      }),
    });
    const log = await createDbRunLog({ doc: ref }, { id: async () => "u1" });
    await log!.add({ id: "r1", n: 1 });
    await log!.add({ id: "r2", n: 2 });
    await log!.add({ id: "r1", n: 3 });
    expect([...docs.keys()]).toEqual(["data/users/u1/bench/runs/r1", "data/users/u1/bench/runs/r2"]);
    expect(await log!.list()).toEqual([{ id: "r1", n: 3 }, { id: "r2", n: 2 }]);
    await log!.clear();
    expect(docs.size).toBe(0);
    expect(await createDbRunLog({ doc: ref }, { id: async () => null })).toBeNull();
  });
  it("localStorage：名前空間つきのキーに配列で置き、上限を超えたら古い物から消す", async () => {
    const kv = memoryKv();
    const log = createLocalRunLog(kv);
    await log.add({ id: "a" });
    await log.add({ id: "a", v: 2 });
    expect(await log.list()).toEqual([{ id: "a", v: 2 }]);
    expect(LOCAL_RUNS_KEY.startsWith("simple-biz2bpmn-editor:")).toBe(true);
    for (let i = 0; i < LOCAL_RUNS_MAX + 5; i++) await log.add({ id: `r${i}` });
    const all = (await log.list()) as { id: string }[];
    expect(all).toHaveLength(LOCAL_RUNS_MAX);
    expect(all[0].id).toBe("r5");
    await log.clear();
    expect(await log.list()).toEqual([]);
    kv.setItem(LOCAL_RUNS_KEY, "壊れた");
    expect(await log.list()).toEqual([]);
  });
  it("どちらも使えないときは、画面の中だけで持つ", async () => {
    const log = memoryRunLog("テスト");
    await log.add({ id: "x" });
    expect(await log.list()).toEqual([{ id: "x" }]);
    await log.clear();
    expect(await log.list()).toEqual([]);
  });
});
