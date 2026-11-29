import { CONTACT_DIRECTIONS, type BusinessFlowIR, type Contact, type External } from "./ir";
import { COLW, ROWH, layout, type Layout, type Point, type Shape } from "./layout";
import { quoteExists } from "./validate";

// S4（V-8）：外部の相手（顧客・配送業者・仕入先など）を図に表す 3 つの案。
// ① note＝要素に注記を付ける、② lane＝同じプールに相手のレーンを足す、③ pool＝相手ごとの別プール（中身なし）とメッセージフロー。
// どの案でも、社内の流れ（シーケンスフロー）は変えない。相手とのやり取りを、案ごとの描き方で足すだけ。

export const EXTERNAL_STYLES = ["note", "lane", "pool"] as const;
export type ExternalStyle = (typeof EXTERNAL_STYLES)[number];
export const EXTERNAL_STYLE_JA: Record<ExternalStyle, string> = {
  note: "① 注記",
  lane: "② 相手のレーン",
  pool: "③ 別プール＋メッセージフロー",
};

export type ExternalCheck = {
  warnings: string[];
  /** 図に描けるやり取り（参照先がそろっているもの） */
  contacts: Contact[];
  externals: External[];
};

/** 外部の相手とやり取りの検証。参照切れのやり取りは描かずに警告にする（図は描く） */
export function checkExternals(ir: BusinessFlowIR, sourceText: string): ExternalCheck {
  const warnings: string[] = [];
  const nodeIds = new Set(ir.nodes.map((n) => n.id));
  const actorIds = new Set(ir.actors.map((a) => a.id));
  const actorNames = new Set(ir.actors.map((a) => a.name));
  const externals: External[] = [];
  const extIds = new Set<string>();
  for (const e of ir.externals ?? []) {
    if (!e.id) warnings.push(`id のない外部の相手があります（${e.name || "名前なし"}）。`);
    else if (extIds.has(e.id)) warnings.push(`外部の相手の id「${e.id}」が重複しています。`);
    else if (actorIds.has(e.id)) warnings.push(`外部の相手の id「${e.id}」が担当の id と同じです。`);
    else {
      extIds.add(e.id);
      externals.push(e);
    }
    if (e.name && actorNames.has(e.name)) warnings.push(`「${e.name}」が担当と外部の相手の両方にあります。`);
  }
  const contacts: Contact[] = [];
  for (const c of ir.contacts ?? []) {
    const what = `やり取り「${c.label || "名前なし"}」`;
    if (!nodeIds.has(c.nodeId)) warnings.push(`${what}の要素「${c.nodeId}」がありません。`);
    else if (!extIds.has(c.externalId)) warnings.push(`${what}の相手「${c.externalId}」が外部の相手の一覧にありません。`);
    else if (!(CONTACT_DIRECTIONS as readonly string[]).includes(c.direction)) warnings.push(`${what}の向き「${c.direction}」は扱えません（send か receive）。`);
    else contacts.push(c);
    if (c.sourceQuote && !quoteExists(c.sourceQuote, sourceText)) warnings.push(`${what}の根拠の引用「${c.sourceQuote}」が原文に見つかりません。`);
  }
  for (const e of externals) if (!contacts.some((c) => c.externalId === e.id)) warnings.push(`外部の相手「${e.name}」とのやり取りがありません。`);
  return { warnings, contacts, externals };
}

/** やり取りを、相手の名前つきの短い文にする（例：「顧客へ：完了連絡」） */
export function contactText(c: Contact, externals: External[]): string {
  const name = externals.find((e) => e.id === c.externalId)?.name || c.externalId;
  return `${name}${c.direction === "send" ? "へ" : "から"}：${c.label || "やり取り"}`;
}

// ---------- 配置 ----------

export type Box = { x: number; y: number; w: number; h: number };
const NOTE_W = 150;
const NOTE_LINE = 16;
const NOTE_CHARS = 10; // 注記 1 行に入るおよその字数
const EXT_POOL_H = 60;
const EXT_POOL_GAP = 50;
const EXT_POOL_MIN_W = 260;
const EXT_TASK: [number, number] = [110, 60];

export type NoteItem = { nodeId: string; text: string; box: Box };
export type ExtLaneTask = { contact: Contact; name: string; box: Box; cx: number };
export type ExtLane = { external: External; box: Box; tasks: ExtLaneTask[] };
export type ExtPool = { external: External; box: Box };
export type ExtLink = { contact: Contact; points: Point[] };

/** 案ごとの、描き足す部分の配置 */
export type ExternalLayout =
  | { style: "note"; notes: NoteItem[] }
  | { style: "lane"; lanes: ExtLane[]; links: ExtLink[] }
  | { style: "pool"; pools: ExtPool[]; links: ExtLink[] };

const noteLines = (t: string): number => Math.max(1, Math.ceil(t.length / NOTE_CHARS));

/** 案に合わせて、社内の流れの配置と描き足す部分の配置を作る。社内の流れの配置は layout と同じ規則 */
export function layoutWithExternals(ir: BusinessFlowIR, style: ExternalStyle, chk: ExternalCheck): { lay: Layout; ext: ExternalLayout } {
  if (style === "note") {
    const texts = new Map<string, string[]>();
    for (const c of chk.contacts) texts.set(c.nodeId, [...(texts.get(c.nodeId) ?? []), contactText(c, chk.externals)]);
    const height = (ts: string[]): number => ts.reduce((s, t) => s + noteLines(t), 0) * NOTE_LINE + 10;
    const spaceAbove = new Map([...texts].map(([id, ts]): [string, number] => [id, height(ts) + 8]));
    const lay = layout(ir, { spaceAbove });
    const notes: NoteItem[] = [];
    for (const [id, ts] of texts) {
      const s = lay.shapes.get(id)!;
      const h = height(ts);
      // 要素の行の上に空けた場所（行の上端から h + 8）に置く
      const rowTop = s.cy - ROWH / 2 - (h + 8);
      notes.push({ nodeId: id, text: ts.join("\n"), box: { x: Math.round(s.cx - NOTE_W / 2), y: Math.round(rowTop + 4), w: NOTE_W, h } });
    }
    return { lay, ext: { style, notes } };
  }

  const lay = layout(ir);
  const used = chk.externals.filter((e) => chk.contacts.some((c) => c.externalId === e.id));
  const p = lay.pool;

  if (style === "lane") {
    // 社内のレーンの下に、相手ごとのレーンを足す（同じプールの中）。やり取りは相手のレーンのタスクにし、関連（点線）で結ぶ
    const lanes: ExtLane[] = [];
    const laneX = lay.lanes[0].x;
    const laneW = lay.lanes[0].w;
    let y = p.y + p.h;
    for (const e of used) {
      const mine = chk.contacts.filter((c) => c.externalId === e.id);
      const perCol = new Map<number, number>();
      const tasks: ExtLaneTask[] = [];
      for (const c of mine) {
        const s = lay.shapes.get(c.nodeId)!;
        const r = perCol.get(s.cx) ?? 0;
        perCol.set(s.cx, r + 1);
        const [w, h] = EXT_TASK;
        const cy = y + 8 + r * ROWH + ROWH / 2;
        tasks.push({ contact: c, name: `${c.direction === "send" ? "受け取る" : "渡す"}：${c.label || "やり取り"}`, box: { x: s.cx - w / 2, y: Math.round(cy - h / 2), w, h }, cx: s.cx });
      }
      const rows = Math.max(1, ...perCol.values());
      const h = rows * ROWH + 16;
      lanes.push({ external: e, box: { x: laneX, y, w: laneW, h }, tasks });
      y += h;
    }
    lay.pool = { ...p, h: y - p.y };
    const obstacles: Box[] = [...lay.shapes.values(), ...lanes.flatMap((l) => l.tasks.map((t) => t.box))];
    const links: ExtLink[] = [];
    for (const l of lanes) {
      for (const t of l.tasks) {
        const s = lay.shapes.get(t.contact.nodeId)!;
        const pts = route(s, t.cx, t.box.y, obstacles, t.box, 0);
        links.push({ contact: t.contact, points: t.contact.direction === "send" ? pts : [...pts].reverse() });
      }
    }
    return { lay, ext: { style, lanes, links } };
  }

  // ③ 相手ごとに中身のないプール（閉じたプール）を作り、メッセージフローで結ぶ。
  // やり取りする要素が上のレーンに多い相手はプールの上、下に多い相手は下に置く
  const laneIdx = new Map(lay.lanes.map((l, i) => [l.id, i]));
  const mid = (lay.lanes.length - 1) / 2;
  const above: External[] = [];
  const below: External[] = [];
  for (const e of used) {
    const idx = chk.contacts.filter((c) => c.externalId === e.id).map((c) => laneIdx.get(lay.shapes.get(c.nodeId)!.lane)!);
    const avg = idx.reduce((a, b) => a + b, 0) / idx.length;
    (avg < mid ? above : below).push(e);
  }
  // プールの幅は、やり取りする要素の列の範囲だけにする。幅の狭いプールを近くの段に置き、
  // 遠くのプールへの線が、近くのプールを横切らずに済むようにする
  const span = (e: External): Box => {
    const xs = chk.contacts.filter((c) => c.externalId === e.id).map((c) => lay.shapes.get(c.nodeId)!.cx);
    let x0 = Math.min(...xs) - COLW / 2 + 10;
    let x1 = Math.max(...xs) + COLW / 2 - 10;
    if (x1 - x0 < EXT_POOL_MIN_W) {
      const c = (x0 + x1) / 2;
      x0 = c - EXT_POOL_MIN_W / 2;
      x1 = c + EXT_POOL_MIN_W / 2;
    }
    x0 = Math.max(p.x, x0);
    x1 = Math.min(p.x + p.w, Math.max(x1, x0 + EXT_POOL_MIN_W));
    return { x: Math.round(x0), y: 0, w: Math.round(x1 - x0), h: EXT_POOL_H };
  };
  const pools: ExtPool[] = [];
  for (const [side, list] of [[-1, above], [1, below]] as const) {
    const rows: Box[][] = [];
    const items = list.map((e) => ({ e, box: span(e) })).sort((a, b) => a.box.w - b.box.w);
    for (const it of items) {
      let r = rows.findIndex((row) => row.every((o) => it.box.x + it.box.w <= o.x || o.x + o.w <= it.box.x));
      if (r < 0) r = rows.push([]) - 1;
      rows[r].push(it.box);
      it.box.y = side < 0 ? p.y - (r + 1) * (EXT_POOL_H + EXT_POOL_GAP) : p.y + p.h + EXT_POOL_GAP + r * (EXT_POOL_H + EXT_POOL_GAP);
      pools.push({ external: it.e, box: it.box });
    }
  }
  // XML の順序を、相手の一覧の順にそろえる
  pools.sort((a, b) => used.indexOf(a.external) - used.indexOf(b.external));
  const obstacles: Box[] = [...lay.shapes.values(), ...pools.map((q) => q.box)];
  const links: ExtLink[] = [];
  const perNode = new Map<string, number>();
  for (const c of chk.contacts) {
    const s = lay.shapes.get(c.nodeId)!;
    const q = pools.find((x) => x.external.id === c.externalId)!;
    const k = perNode.get(c.nodeId) ?? 0;
    perNode.set(c.nodeId, k + 1);
    const up = q.box.y < s.y;
    const pts = route(s, s.cx, up ? q.box.y + q.box.h : q.box.y, obstacles, q.box, k);
    links.push({ contact: c, points: c.direction === "send" ? pts : [...pts].reverse() });
  }
  return { lay, ext: { style, pools, links } };
}

const hitsX = (b: Box, x: number, y0: number, y1: number): boolean => x > b.x - 4 && x < b.x + b.w + 4 && b.y < Math.max(y0, y1) && b.y + b.h > Math.min(y0, y1);

/**
 * 要素 s から、高さ toY の相手（target）まで縦に線を引く。途中に別の要素があれば、列の間のすき間を通して避ける。
 * k は同じ要素から出る何本目の線か（線どうしが重ならないよう横にずらす）
 */
function route(s: Shape, toX: number, toY: number, obstacles: Box[], target: Box, k: number): Point[] {
  const up = toY < s.y;
  const y0 = up ? s.y : s.y + s.h;
  const x0 = s.cx + (k ? (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 14 : 0);
  const others = obstacles.filter((b) => b !== target && !(b.x === s.x && b.y === s.y));
  if (x0 === toX || Math.abs(x0 - toX) < 30) {
    if (!others.some((b) => hitsX(b, x0, y0, toY))) return [[x0, y0], [x0, toY]];
  }
  // 列の間（要素の右側のすき間）を通る
  const gx = s.cx + COLW / 2 - 18 + k * 6;
  const yTurn = up ? y0 - 10 - k * 4 : y0 + 10 + k * 4;
  const yEnd = up ? toY + 12 : toY - 12;
  // 幅の広い相手（プール）には、すき間からそのまま下ろす。小さい相手（タスク）には、手前で戻して真上（真下）から入る
  if (target.w >= COLW * 2) return [[x0, y0], [x0, yTurn], [gx, yTurn], [gx, toY]];
  return [[x0, y0], [x0, yTurn], [gx, yTurn], [gx, yEnd], [toX, yEnd], [toX, toY]];
}
