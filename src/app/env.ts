// 環境ごとの差し替え口を選ぶ（S2）。ビルドの種類（__BUILD_TARGET__）で決まる。
// - artifact：AI は方式 B（sample）、保存は db
// - web     ：AI は呼ばない（方式 A）、保存は localStorage
// Artifact 版でも、ランタイムが機能を渡さないとき（許可されない、claude.ai の外で開いた等）は、呼ばない・保存しないに落とす。
import { getDb, getSample, getUser } from "./claude";
import { sampleStructurer, type Structurer } from "./ai";
import { noStore, type StateStore } from "./storage";
import { createDbRunLog, createDbStore } from "./storage-db";
import { browserLocalStorage, createLocalRunLog, createLocalStore } from "./storage-local";
import { memoryRunLog, type RunLog } from "./runlog";

export type Environment = {
  structurer: Promise<Structurer | null>;
  store: Promise<StateStore>;
  /** S3：比較の実行の記録の置き場所 */
  runLog: Promise<RunLog>;
};

async function artifactStore(): Promise<StateStore> {
  const [db, user] = await Promise.all([getDb(), getUser()]);
  if (!db || !user) return noStore("この画面では Artifact の保存領域を使えません");
  try {
    return (await createDbStore(db, user)) ?? noStore("サインインしていないため");
  } catch {
    return noStore("Artifact の保存領域を開けませんでした");
  }
}

async function artifactRunLog(): Promise<RunLog> {
  const [db, user] = await Promise.all([getDb(), getUser()]);
  if (!db || !user) return memoryRunLog("この画面では Artifact の保存領域を使えません");
  try {
    return (await createDbRunLog(db, user)) ?? memoryRunLog("サインインしていないため");
  } catch {
    return memoryRunLog("Artifact の保存領域を開けませんでした");
  }
}

function webStore(): StateStore {
  const kv = browserLocalStorage();
  return kv ? createLocalStore(kv) : noStore("このブラウザでは localStorage を使えません");
}

export function createEnvironment(target: string): Environment {
  if (target === "artifact") {
    return { structurer: getSample().then((s) => (s ? sampleStructurer(s) : null)), store: artifactStore(), runLog: artifactRunLog() };
  }
  const kv = browserLocalStorage();
  return {
    structurer: Promise.resolve(null),
    store: Promise.resolve(webStore()),
    runLog: Promise.resolve(kv ? createLocalRunLog(kv) : memoryRunLog("このブラウザでは localStorage を使えません")),
  };
}
