import type { Uncertainty } from "./ir";

// 不明点・確認事項の種類（タグ）の名前と、種類ごとの件数（Issue #31）。
// 件数は目安。AI が気づかない曖昧さは数に入らず、同じ文章でも作り直すと変わりうる（要件資料 §12.1）。

/** 並びは画面に出す順 */
const LABELS: ReadonlyMap<string, string> = new Map([
  ["missing", "記述なし"],
  ["ambiguous", "曖昧"],
  ["inferred", "推定"],
  ["contradiction", "矛盾"],
  ["missing-link", "つながりなし"],
]);
const UNKNOWN_LABEL = "不明";

/** タグの名前。5 種類のどれでもなければ「不明」 */
export const uncertaintyLabel = (kind: string): string => LABELS.get(kind) ?? UNKNOWN_LABEL;

export type UncertaintyCount = { label: string; count: number };

/** 種類ごとの件数。5 種類は 0 件でも返し、「不明」は 1 件以上あるときだけ最後に付ける。合計は必ず全件数と一致する */
export function countUncertainties(list: readonly Uncertainty[]): UncertaintyCount[] {
  const counts = new Map([...LABELS.values()].map((label): [string, number] => [label, 0]));
  for (const u of list) {
    const label = uncertaintyLabel(u.kind);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }
  return [...counts].map(([label, count]) => ({ label, count }));
}
