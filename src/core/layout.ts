import type { BusinessFlowIR, FlowEdge } from "./ir";

// 配置（自前）。レーン＝担当、横位置＝開始からの最長の段数。
// 検証でエラーがない IR を前提にする（参照切れがあると例外になる）。
// 同じ IR からは同じ配置になる（Map と配列の順序だけを使い、乱数や時刻を使わない）。

export const NO_ACTOR = "__none";

export type Point = [number, number];
export type Shape = { x: number; y: number; w: number; h: number; cx: number; cy: number; lane: string };
export type LaneBox = { id: string; name: string; x: number; y: number; w: number; h: number };
export type Layout = {
  pool: { x: number; y: number; w: number; h: number };
  lanes: LaneBox[];
  shapes: Map<string, Shape>;
  edges: Map<string, Point[]>;
  /** ノード id → レーン id */
  lane: Map<string, string>;
  /** 戻りのフロー（差し戻し）の id */
  backEdges: Set<string>;
};

const SIZE: Record<string, [number, number]> = { task: [110, 72], start: [36, 36], end: [36, 36], xorGateway: [50, 50] };
export const COLW = 160;
export const ROWH = 112;
const POOL_X = 20;
const POOL_Y = 20;
const POOL_HEAD = 30;
const LANE_HEAD = 30;
const PAD_X = 30;

export type LayoutOptions = {
  /** S4：要素の上に空ける高さ（ノード id → px）。注記を置く場所にする。同じレーンの行はすべて同じだけ空ける */
  spaceAbove?: Map<string, number>;
};

export function layout(ir: BusinessFlowIR, opts: LayoutOptions = {}): Layout {
  const ids = ir.nodes.map((n) => n.id);
  const kindOf = new Map(ir.nodes.map((n) => [n.id, n.kind]));
  const out = new Map<string, FlowEdge[]>(ids.map((id) => [id, []]));
  const inc = new Map<string, FlowEdge[]>(ids.map((id) => [id, []]));
  for (const f of ir.flows) {
    out.get(f.from)!.push(f);
    inc.get(f.to)!.push(f);
  }

  // 戻りのフロー：深さ優先でたどっている途中の要素へ戻る線
  const backEdges = new Set<string>();
  const state = new Map<string, 1 | 2>();
  const startIds = ir.nodes.filter((n) => n.kind === "start").map((n) => n.id);
  for (const root of [...startIds, ...ids.filter((id) => !startIds.includes(id))]) {
    if (state.has(root)) continue;
    const stack: [string, number][] = [[root, 0]];
    state.set(root, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const fl = out.get(top[0])!;
      if (top[1] < fl.length) {
        const f = fl[top[1]++];
        const s = state.get(f.to);
        if (s === 1) backEdges.add(f.id);
        else if (!s) {
          state.set(f.to, 1);
          stack.push([f.to, 0]);
        }
      } else {
        state.set(top[0], 2);
        stack.pop();
      }
    }
  }

  // 段数：戻りの線を除いた最長経路
  const indeg = new Map(ids.map((id) => [id, 0]));
  for (const f of ir.flows) if (!backEdges.has(f.id)) indeg.set(f.to, indeg.get(f.to)! + 1);
  const order: string[] = [];
  const queue = ids.filter((id) => indeg.get(id) === 0);
  const rank = new Map(ids.map((id) => [id, 0]));
  while (queue.length) {
    const id = queue.shift()!;
    order.push(id);
    for (const f of out.get(id)!) {
      if (backEdges.has(f.id)) continue;
      rank.set(f.to, Math.max(rank.get(f.to)!, rank.get(id)! + 1));
      indeg.set(f.to, indeg.get(f.to)! - 1);
      if (indeg.get(f.to) === 0) queue.push(f.to);
    }
  }

  // レーン：担当のないイベント・分岐は、前の要素のレーン、なければ次の要素のレーン
  const actorIds = new Set(ir.actors.map((a) => a.id));
  const lane = new Map<string, string>();
  for (const n of ir.nodes) {
    if (n.actorId && actorIds.has(n.actorId)) lane.set(n.id, n.actorId);
    else if (n.kind === "task") lane.set(n.id, NO_ACTOR);
  }
  for (let pass = 0; pass < 3; pass++) {
    for (const id of order) {
      if (lane.has(id)) continue;
      const p = inc.get(id)!.find((f) => lane.has(f.from));
      if (p) lane.set(id, lane.get(p.from)!);
    }
    for (const id of [...order].reverse()) {
      if (lane.has(id)) continue;
      const s = out.get(id)!.find((f) => lane.has(f.to));
      if (s) lane.set(id, lane.get(s.to)!);
    }
  }
  const laneList = ir.actors.map((a) => ({ id: a.id, name: a.name || a.id }));
  if (!laneList.length || [...lane.values()].includes(NO_ACTOR) || ids.some((id) => !lane.has(id))) {
    laneList.push({ id: NO_ACTOR, name: "担当未定" });
  }
  for (const id of ids) if (!lane.has(id)) lane.set(id, laneList[0].id);

  // 同じレーン・同じ段に複数あれば縦に並べる
  const cellCount = new Map<string, number>();
  const row = new Map<string, number>();
  for (const id of order) {
    const k = `${lane.get(id)}|${rank.get(id)}`;
    const r = cellCount.get(k) ?? 0;
    row.set(id, r);
    cellCount.set(k, r + 1);
  }
  const laneRows = new Map(laneList.map((l) => [l.id, 1]));
  for (const [k, c] of cellCount) {
    const l = k.slice(0, k.lastIndexOf("|"));
    laneRows.set(l, Math.max(laneRows.get(l) ?? 1, c));
  }

  const maxRank = Math.max(0, ...ids.map((id) => rank.get(id)!));
  const contentX = POOL_X + POOL_HEAD + LANE_HEAD + PAD_X;
  const width = POOL_HEAD + LANE_HEAD + PAD_X * 2 + (maxRank + 1) * COLW;
  let y = POOL_Y;
  const pad = new Map(laneList.map((l) => [l.id, 0]));
  for (const [id, h] of opts.spaceAbove ?? []) {
    const l = lane.get(id);
    if (l !== undefined) pad.set(l, Math.max(pad.get(l)!, Math.ceil(h)));
  }
  const lanes: LaneBox[] = laneList.map((l) => {
    const h = laneRows.get(l.id)! * (ROWH + pad.get(l.id)!) + 16;
    const box = { id: l.id, name: l.name, x: POOL_X + POOL_HEAD, y, w: width - POOL_HEAD, h };
    y += h;
    return box;
  });
  const laneById = new Map(lanes.map((l) => [l.id, l]));

  const shapes = new Map<string, Shape>();
  for (const n of ir.nodes) {
    const [w, h] = SIZE[n.kind] ?? SIZE.task;
    const L = laneById.get(lane.get(n.id)!)!;
    const cx = contentX + rank.get(n.id)! * COLW + COLW / 2;
    const p = pad.get(L.id)!;
    const cy = L.y + 8 + row.get(n.id)! * (ROWH + p) + p + ROWH / 2;
    shapes.set(n.id, { x: Math.round(cx - w / 2), y: Math.round(cy - h / 2), w, h, cx: Math.round(cx), cy: Math.round(cy), lane: L.id });
  }

  const edges = new Map<string, Point[]>();
  for (const f of ir.flows) {
    const s = shapes.get(f.from)!;
    const t = shapes.get(f.to)!;
    let pts: Point[];
    if (backEdges.has(f.id) || rank.get(f.to)! <= rank.get(f.from)!) {
      // 戻りの線はレーンの下側を回す
      const Lt = laneById.get(t.lane)!;
      const Ls = laneById.get(s.lane)!;
      const yb = Math.max(Lt.y + Lt.h, Ls.y + Ls.h) - 6;
      pts = [[s.cx, s.y + s.h], [s.cx, yb], [t.cx, yb], [t.cx, t.y + t.h]];
    } else if (
      s.cy === t.cy &&
      ids.some((id) => shapes.get(id)!.cy === s.cy && rank.get(id)! > rank.get(f.from)! && rank.get(id)! < rank.get(f.to)!)
    ) {
      // 間に別の要素がある同じ行の線は、上を回って重なりを避ける
      const yt = s.cy - ROWH / 2 + 4;
      pts = [[s.cx, s.y], [s.cx, yt], [t.cx, yt], [t.cx, t.y]];
    } else if (s.cy === t.cy) {
      pts = [[s.x + s.w, s.cy], [t.x, t.cy]];
    } else if (kindOf.get(f.from) === "xorGateway") {
      pts = [[s.cx, t.cy < s.cy ? s.y : s.y + s.h], [s.cx, t.cy], [t.x, t.cy]];
    } else {
      const mx = Math.round(t.x - 20);
      pts = [[s.x + s.w, s.cy], [mx, s.cy], [mx, t.cy], [t.x, t.cy]];
    }
    edges.set(f.id, pts);
  }

  return { pool: { x: POOL_X, y: POOL_Y, w: width, h: y - POOL_Y }, lanes, shapes, edges, lane, backEdges };
}
