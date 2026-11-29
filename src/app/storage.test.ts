import { describe, expect, it } from "vitest";
import { serialWriter, noStore, type StateStore } from "./storage";
import { createLocalStore, LOCAL_KEY, type KeyValue } from "./storage-local";
import { createDbStore, stateDocPath, type DbApi } from "./storage-db";

const memoryKv = (): KeyValue & { map: Map<string, string> } => {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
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
    const db: DbApi = {
      doc: (path) => ({
        get: async () => ({ exists: docs.has(path), data: () => docs.get(path) }),
        set: async (data) => void docs.set(path, data),
      }),
    };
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
