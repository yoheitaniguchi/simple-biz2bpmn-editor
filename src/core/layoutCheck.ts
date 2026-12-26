import type { BusinessFlowIR } from "./ir";
import type { Box, DiagramShapes } from "./xmlImport";
import { NO_ACTOR, type Layout } from "./layout";

// S3：図の崩れを数える。同じ物差しで、アプリの配置と Claude が書いた座標の両方を測る。

export type LayoutIssues = {
  /** 重なっている要素の組の数 */
  overlaps: number;
  /** 自分の担当のレーンからはみ出した要素の数 */
  outsideLane: number;
  /** 座標が無い要素・フローの数 */
  missing: number;
  /** Issue #18：メッセージフローが別の要素やプールを横切る数（外部の相手を描いたときだけ） */
  crossings?: number;
  /** Issue #18：メッセージフローの名前が、要素・プール・ほかの名前・ほかの線（縦の区間）と重なる数 */
  labelOverlaps?: number;
};

export const issueCount = (i: LayoutIssues): number => i.overlaps + i.outsideLane + i.missing + (i.crossings ?? 0) + (i.labelOverlaps ?? 0);

const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const centerInside = (s: Box, l: Box): boolean => {
  const cx = s.x + s.width / 2;
  const cy = s.y + s.height / 2;
  return cx >= l.x && cx <= l.x + l.width && cy >= l.y && cy <= l.y + l.height;
};

/** 座標（要素の箱、レーンの箱、フローの折れ線）から崩れを数える */
export function checkDiagram(ir: BusinessFlowIR, di: DiagramShapes): LayoutIssues {
  let overlaps = 0;
  let outsideLane = 0;
  let missing = 0;
  const boxes: Box[] = [];
  for (const n of ir.nodes) {
    const b = di.shapes.get(n.id);
    if (!b) {
      missing++;
      continue;
    }
    for (const o of boxes) if (overlap(b, o)) overlaps++;
    boxes.push(b);
    const lane = n.actorId ? di.lanes.get(n.actorId) : undefined;
    if (lane && !centerInside(b, lane)) outsideLane++;
  }
  for (const f of ir.flows) if ((di.edges.get(f.id)?.length ?? 0) < 2) missing++;
  // レーンの座標が無ければ、レーンは描かれず、はみ出しも測れない。座標なしとして数える
  for (const a of ir.actors) if (!di.lanes.has(a.id)) missing++;
  return { overlaps, outsideLane, missing };
}

/** アプリの配置（layout の結果）を、checkDiagram と同じ形に直す。キーは IR の id */
export function layoutToDiagram(lay: Layout): DiagramShapes {
  const di: DiagramShapes = { shapes: new Map(), edges: new Map(), lanes: new Map() };
  for (const [id, s] of lay.shapes) di.shapes.set(id, { x: s.x, y: s.y, width: s.w, height: s.h });
  for (const [id, pts] of lay.edges) di.edges.set(id, pts.map(([x, y]) => ({ x, y })));
  for (const l of lay.lanes) if (l.id !== NO_ACTOR) di.lanes.set(l.id, { x: l.x, y: l.y, width: l.w, height: l.h });
  return di;
}
