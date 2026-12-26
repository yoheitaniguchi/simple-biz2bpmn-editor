import { CONTACT_DIRECTIONS, type BusinessFlowIR, type Contact, type External } from "./ir";
import { COLW, ROWH, layout, type Layout, type Point, type Shape } from "./layout";
import { quoteExists } from "./validate";
import { toBpmnXml } from "./bpmnXml";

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
  /** 根拠の引用が無い、または原文に見つからないやり取り */
  issueContacts: Set<Contact>;
  /** 図に描けるやり取り（参照先がそろっているもの） */
  contacts: Contact[];
  externals: External[];
};

const KIND_JA: Record<string, string> = { start: "開始イベント", end: "終了イベント", xorGateway: "分岐", task: "タスク" };

/**
 * BPMN 2.0 でメッセージフローをつなげる組み合わせか（BPMN 2.0.2 §9.2）。
 * 分岐（ゲートウェイ）にはつなげない。開始イベントは受け取るだけ、終了イベントは送るだけ。
 * ①②は線の種類が違うが、③に乗り換えられるよう、同じ制約で揃える
 */
export function contactAllowed(kind: string, direction: string): boolean {
  if (kind === "task") return true;
  if (kind === "start") return direction === "receive";
  if (kind === "end") return direction === "send";
  return false;
}

/** 外部の相手とやり取りの検証。参照切れのやり取りは描かずに警告にする（図は描く） */
export function checkExternals(ir: BusinessFlowIR, sourceText: string): ExternalCheck {
  const warnings: string[] = [];
  const kindOf = new Map(ir.nodes.map((n) => [n.id, n.kind]));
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
  const issueContacts = new Set<Contact>();
  for (const c of ir.contacts ?? []) {
    const what = `やり取り「${c.label || "名前なし"}」`;
    const kind = kindOf.get(c.nodeId);
    if (kind === undefined) warnings.push(`${what}の要素「${c.nodeId}」がありません。`);
    else if (!extIds.has(c.externalId)) warnings.push(`${what}の相手「${c.externalId}」が外部の相手の一覧にありません。`);
    else if (!(CONTACT_DIRECTIONS as readonly string[]).includes(c.direction)) warnings.push(`${what}の向き「${c.direction}」は扱えません（send か receive）。`);
    else if (!contactAllowed(kind, c.direction)) warnings.push(`${what}は、${KIND_JA[kind] ?? kind}${c.direction === "send" ? "から送る" : "で受け取る"}形になっていて、BPMN では描けません（描きません）。`);
    else contacts.push(c);
    if (!c.sourceQuote.trim()) {
      warnings.push(`${what}に根拠の引用がありません。`);
      issueContacts.add(c);
    } else if (!quoteExists(c.sourceQuote, sourceText)) {
      warnings.push(`${what}の根拠の引用「${c.sourceQuote}」が原文に見つかりません（言い換えや創作の可能性）。`);
      issueContacts.add(c);
    }
  }
  for (const e of externals) if (!contacts.some((c) => c.externalId === e.id)) warnings.push(`外部の相手「${e.name || e.id}」とのやり取りがありません。`);
  return { warnings, issueContacts, contacts, externals };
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
const EXT_POOL_SPACE = 20; // 同じ段に並べるプールどうしの横の間
const EXT_TASK: [number, number] = [110, 60];

export type NoteItem = { nodeId: string; text: string; box: Box };
export type ExtLaneTask = { contact: Contact; name: string; box: Box; cx: number };
export type ExtLane = { external: External; box: Box; tasks: ExtLaneTask[] };
export type ExtPool = { external: External; box: Box };
/** label はメッセージフローの名前の位置（③だけ。名前が無ければ無し） */
export type ExtLink = { contact: Contact; points: Point[]; label?: Box };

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
    const perNodeL = new Map<string, number>();
    for (const l of lanes) {
      for (const t of l.tasks) {
        const s = lay.shapes.get(t.contact.nodeId)!;
        const k = perNodeL.get(t.contact.nodeId) ?? 0;
        perNodeL.set(t.contact.nodeId, k + 1);
        const pts = route(s, t.cx, t.box.y, obstacles, t.box, k);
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
      let r = rows.findIndex((row) => row.every((o) => it.box.x + it.box.w + EXT_POOL_SPACE <= o.x || o.x + o.w + EXT_POOL_SPACE <= it.box.x));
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
    const up = q.box.y < s.y;
    // 上向きと下向きは別の辺から出るので、ずらす数も向きごとに数える
    const key = `${c.nodeId}|${up ? "u" : "d"}`;
    const k = perNode.get(key) ?? 0;
    perNode.set(key, k + 1);
    const pts = route(s, s.cx, up ? q.box.y + q.box.h : q.box.y, obstacles, q.box, k);
    links.push({ contact: c, points: c.direction === "send" ? pts : [...pts].reverse() });
  }
  placeLabels(links, lay, pools);
  return { lay, ext: { style, pools, links } };
}

const LABEL_CHAR = 12; // 名前 1 字のおよその幅（bpmn-js の 11px の文字）
const LABEL_MAX_W = 90; // bpmn-js が名前を折り返す幅の目安
const LABEL_LINE = 14;
const boxHit = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** 名前の箱のおよその大きさ。長い名前は折り返して 2 行以上になる */
export function labelSize(text: string): { w: number; h: number } {
  const w = Math.min(LABEL_MAX_W, text.length * LABEL_CHAR + 4);
  const lines = Math.max(1, Math.ceil((text.length * LABEL_CHAR) / LABEL_MAX_W));
  return { w, h: lines * LABEL_LINE + 2 };
}

/**
 * メッセージフローの名前を置く。一番長い区間の中ほどを基準に、要素・プール・ほかの線・先に置いた名前と重ならない位置を探す。
 * 縦の区間なら線の右、だめなら左。それでもだめなら線に沿って少しずつずらす（見つからなければ基準の位置）。
 * 横の区間なら、要素から離れる側（要素より上の線なら上、下の線なら下）に置く
 */
function placeLabels(links: ExtLink[], lay: Layout, pools: ExtPool[]): void {
  const blocks: Box[] = [...lay.shapes.values(), ...pools.map((p) => p.box)];
  // ほかの線の縦の区間（名前がほかの線にかぶらないように）
  const segs = links.map((m) =>
    m.points.slice(1).flatMap((p1, j) => {
      const p0 = m.points[j];
      return p0[0] === p1[0] ? [{ x: p0[0] - 1, y: Math.min(p0[1], p1[1]), w: 2, h: Math.abs(p1[1] - p0[1]) }] : [];
    }),
  );
  const placed: Box[] = [];
  links.forEach((m, i) => {
    if (!m.contact.label) return;
    let [a, c] = [m.points[0], m.points[1]];
    for (let j = 1; j < m.points.length; j++) {
      const [p0, p1] = [m.points[j - 1], m.points[j]];
      if (Math.abs(p1[0] - p0[0]) + Math.abs(p1[1] - p0[1]) > Math.abs(c[0] - a[0]) + Math.abs(c[1] - a[1])) [a, c] = [p0, p1];
    }
    const { w, h } = labelSize(m.contact.label);
    const s = lay.shapes.get(m.contact.nodeId)!;
    const horizontal = a[1] === c[1];
    const mx = Math.round((a[0] + c[0]) / 2);
    const my = Math.round((a[1] + c[1]) / 2);
    const others = segs.filter((_, k) => k !== i).flat();
    // 並んで走るほかの線（近くの縦の区間）の外側も候補にする
    const near = horizontal ? [] : others.filter((x) => Math.abs(x.x + 1 - mx) <= 40 && x.y < Math.max(a[1], c[1]) && x.y + x.h > Math.min(a[1], c[1]));
    const right = Math.max(mx, ...near.map((x) => x.x + 1));
    const left = Math.min(mx, ...near.map((x) => x.x + 1));
    const starts: Box[] = horizontal
      ? [{ x: mx - w / 2, y: a[1] < s.cy ? a[1] - h - 4 : a[1] + 4, w, h }]
      : [
          { x: mx + 6, y: my - h / 2, w, h },
          { x: mx - 6 - w, y: my - h / 2, w, h },
          { x: right + 6, y: my - h / 2, w, h },
          { x: left - 6 - w, y: my - h / 2, w, h },
        ];
    const span = horizontal ? Math.abs(c[0] - a[0]) : Math.abs(c[1] - a[1]);
    const free = (b: Box): boolean => !blocks.some((x) => boxHit(b, x)) && !placed.some((x) => boxHit(b, x)) && !others.some((x) => boxHit(b, x));
    let best = starts[0];
    search: for (let t = 0; t < 12; t++) {
      // 0, +1, -1, +2, -2 … 段ずつ、線に沿ってずらす。区間の外には出さない
      const d = (t % 2 ? 1 : -1) * Math.ceil(t / 2) * (horizontal ? 24 : h + 2);
      if (Math.abs(d) > span / 2) continue;
      for (const st of starts) {
        const cand = horizontal ? { ...st, x: st.x + d } : { ...st, y: st.y + d };
        if (free(cand)) {
          best = cand;
          break search;
        }
      }
    }
    m.label = { x: Math.round(best.x), y: Math.round(best.y), w: best.w, h: best.h };
    placed.push(m.label);
  });
}

/** ③の図の込み合い（Issue #18）。比較の記録で数える */
export type ExternalLayoutIssues = {
  /** メッセージフローが、やり取りする要素以外の要素や、相手以外のプールを横切る数 */
  crossings: number;
  /** メッセージフローの名前が、要素・プール・ほかの名前・ほかの線（縦の区間）と重なる数 */
  labelOverlaps: number;
};

export function checkExternalLayout(lay: Layout, ext: ExternalLayout): ExternalLayoutIssues {
  if (ext.style !== "pool") return { crossings: 0, labelOverlaps: 0 };
  let crossings = 0;
  let labelOverlaps = 0;
  const shapes = [...lay.shapes.entries()];
  for (const m of ext.links) {
    const target = ext.pools.find((p) => p.external.id === m.contact.externalId)!.box;
    for (let j = 1; j < m.points.length; j++) {
      const [p0, p1] = [m.points[j - 1], m.points[j]];
      const seg: Box = { x: Math.min(p0[0], p1[0]), y: Math.min(p0[1], p1[1]), w: Math.abs(p1[0] - p0[0]) + 1, h: Math.abs(p1[1] - p0[1]) + 1 };
      for (const [id, b] of shapes) if (id !== m.contact.nodeId && boxHit(seg, b)) crossings++;
      for (const p of ext.pools) if (p.box !== target && boxHit(seg, p.box)) crossings++;
    }
  }
  // 名前が、要素・プール・ほかの名前・ほかの線（縦の区間）と重なる数
  const labels = ext.links.map((m) => m.label);
  labels.forEach((l, i) => {
    if (!l) return;
    if ([...lay.shapes.values(), ...ext.pools.map((p) => p.box)].some((b) => boxHit(l, b))) labelOverlaps++;
    if (labels.slice(0, i).some((o) => o && boxHit(l, o))) labelOverlaps++;
    const crossesLine = ext.links.some((m, k) => k !== i && m.points.slice(1).some((p1, j) => {
      const p0 = m.points[j];
      return p0[0] === p1[0] && boxHit(l, { x: p0[0] - 1, y: Math.min(p0[1], p1[1]), w: 2, h: Math.abs(p1[1] - p0[1]) });
    }));
    if (crossesLine) labelOverlaps++;
  });
  return { crossings, labelOverlaps };
}

const hitsX = (b: Box, x: number, y0: number, y1: number): boolean => x > b.x - 4 && x < b.x + b.w + 4 && b.y < Math.max(y0, y1) && b.y + b.h > Math.min(y0, y1);
const hitsY = (b: Box, y: number, x0: number, x1: number): boolean => y > b.y - 4 && y < b.y + b.h + 4 && b.x < Math.max(x0, x1) && b.x + b.w > Math.min(x0, x1);

/**
 * 要素 s から、高さ toY の相手（target）まで縦に線を引く。途中に別の要素やプールがあれば、列の間のすき間を通して避ける。
 * すき間は近い順（右、左、その先の列…）に試し、縦の線が何にも当たらず、相手の幅の中に下りられるものを使う。
 * どのすき間もだめなら、まっすぐ引く（交差は残る）。k は同じ要素から同じ向きに出る何本目の線か（横にずらす）
 */
function route(s: Shape, toX: number, toY: number, obstacles: Box[], target: Box, k: number): Point[] {
  const up = toY < s.y;
  const y0 = up ? s.y : s.y + s.h;
  const x0 = s.cx + (k ? (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 14 : 0);
  const others = obstacles.filter((b) => b !== target && !(b.x === s.x && b.y === s.y));
  const wide = target.w >= COLW * 2;
  const inTarget = (x: number): boolean => x >= target.x + 8 && x <= target.x + target.w - 8;
  if ((wide && inTarget(x0)) || (!wide && Math.abs(x0 - toX) < 30)) {
    if (!others.some((b) => hitsX(b, x0, y0, toY))) return [[x0, y0], [x0, toY]];
  }
  const yTurn = up ? y0 - 10 - k * 4 : y0 + 10 + k * 4;
  const yEnd = up ? toY + 12 : toY - 12;
  const gap = COLW / 2 - 18 + k * 6;
  for (let j = 0; j < 6; j++) {
    for (const dir of [1, -1]) {
      const gx = s.cx + dir * (gap + j * COLW);
      if (others.some((b) => hitsY(b, yTurn, x0, gx))) continue;
      if (wide) {
        // 幅の広い相手（プール）には、すき間からそのまま下ろす
        if (!inTarget(gx) || others.some((b) => hitsX(b, gx, yTurn, toY))) continue;
        return [[x0, y0], [x0, yTurn], [gx, yTurn], [gx, toY]];
      }
      // 小さい相手（タスク）には、手前で戻して真上（真下）から入る
      if (others.some((b) => hitsX(b, gx, yTurn, yEnd) || hitsY(b, yEnd, gx, toX))) continue;
      return [[x0, y0], [x0, yTurn], [gx, yTurn], [gx, yEnd], [toX, yEnd], [toX, toY]];
    }
  }
  return [[x0, y0], [wide ? x0 : toX, toY]];
}

// ---------- 主の図（K-7：案③で確定） ----------

/** 図に描き足した外部の要素。キーは XML の id（Participant_ext_n、Msg_n） */
export type ExternalPart = { kind: "external"; external: External } | { kind: "contact"; contact: Contact };

/**
 * 主の図を描く：社内の流れ（プール 1 つ、担当はレーン）に、外部の相手を別プール＋メッセージフローで描き足す（K-7）。
 * 外部の相手もやり取りも無い IR（指示文 v1 の結果など）からは、toBpmnXml(ir, layout(ir)) と同じ XML になる
 */
export function drawFlow(ir: BusinessFlowIR, sourceText: string): { xml: string; ids: Map<string, string>; check: ExternalCheck; parts: Map<string, ExternalPart> } {
  const check = checkExternals(ir, sourceText);
  const { lay, ext } = layoutWithExternals(ir, "pool", check);
  const { xml, ids } = toBpmnXml(ir, lay, ext);
  const parts = new Map<string, ExternalPart>();
  if (ext.style === "pool") {
    ext.pools.forEach((p, i) => parts.set(`Participant_ext_${i + 1}`, { kind: "external", external: p.external }));
    ext.links.forEach((m, i) => parts.set(`Msg_${i + 1}`, { kind: "contact", contact: m.contact }));
  }
  return { xml, ids, check, parts };
}
