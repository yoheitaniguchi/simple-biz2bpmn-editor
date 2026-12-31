// 画面。試作「業務文章 BPMN 試作」（2026-11-29）を TypeScript に移したもの。
// IR の検証・配置・XML 生成は src/core/ にあり、ここは表示と操作だけを受け持つ。
// AI の呼び出しと保存は、環境ごとの差し替え口（src/app/env.ts）を通す（S2）。
import "bpmn-js/dist/assets/diagram-js.css";
import "bpmn-js/dist/assets/bpmn-js.css";
import "./app/styles.css";
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import type { BusinessFlowIR, Uncertainty } from "./core/ir";
import { extractJson } from "./core/extractJson";
import { normalizeIr } from "./core/normalize";
import { validate, type ValidationResult } from "./core/validate";
import { checkExternals, contactText, drawFlow, type ExternalCheck, type ExternalPart } from "./core/externals";
import { buildPrompt, METHOD_JA, PROMPT_VERSION } from "./core/prompt";
import { EXAMPLE_EXT_IR, SAMPLE_TEXT } from "./core/example";
import { parseSaved, toSaved, type SavedResult } from "./core/saved";
import { getDownloads, isSampleError, type ModelTier } from "./app/claude";
import { createEnvironment } from "./app/env";
import { serialWriter, type StateStore } from "./app/storage";
import { setupBench } from "./benchView";
import { tierJa } from "./core/bench";
import { countUncertainties, uncertaintyLabel } from "./core/uncertainty";
import { nextZoom, zoomText, type ZoomDirection } from "./core/zoom";
type Canvas = { zoom(): number; zoom(v: string | number, c?: string): number; addMarker(id: string, m: string): void; removeMarker(id: string, m: string): void };
type ElementRegistry = { get(id: string): unknown };
type EventBus = { on(ev: string, fn: (e: { element?: { businessObject?: { id?: string } } }) => void): void };

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} がありません`);
  return el as T;
};

const state: {
  ir: BusinessFlowIR | null;
  sourceText: string;
  check: ValidationResult | null;
  xml: string;
  ids: Map<string, string> | null;
  selected: string | null;
  outTab: "chk" | "ir" | "xml";
  /** 最後に表示した結果（保存の対象） */
  result: SavedResult | null;
  /** 外部の相手とやり取りの検証（K-7） */
  ext: ExternalCheck | null;
  /** 図に描き足した外部の要素。キーは XML の id */
  parts: Map<string, ExternalPart>;
  /** 図を描けているか（拡大・縮小を使えるか） */
  drawn: boolean;
} = { ir: null, sourceText: "", check: null, xml: "", ids: null, selected: null, outTab: "chk", result: null, ext: null, parts: new Map(), drawn: false };

// 選択の id：社内の要素は IR のノード id、外部のプールとメッセージフローは「@」＋ XML の id（IR の id は英小文字・数字・ハイフンなので重ならない）
const PART = "@";

let viewer: NavigatedViewer | null = null;
let ctl: AbortController | null = null;
const env = createEnvironment(__BUILD_TARGET__);
const downloadsPromise = getDownloads();

const exampleResult = (): SavedResult => ({ ir: EXAMPLE_EXT_IR, sourceText: SAMPLE_TEXT, label: "手で作った例", tier: "", seconds: null, promptVersion: PROMPT_VERSION });

function getViewer(): NavigatedViewer {
  if (viewer) return viewer;
  viewer = new NavigatedViewer({ container: $("canvas") });
  viewer.get<EventBus>("eventBus").on("element.click", (e) => {
    const xmlId = e.element?.businessObject?.id;
    if (xmlId && state.parts.has(xmlId)) return select(PART + xmlId);
    const hit = xmlId && state.ids ? [...state.ids.entries()].find(([k, v]) => v === xmlId && k.startsWith("n:")) : undefined;
    select(hit ? hit[0].slice(2) : null);
  });
  // ボタン・ホイール・「全体を表示」のどれで変わっても、ここで表示を合わせる
  viewer.get<EventBus>("eventBus").on("canvas.viewbox.changed", renderZoom);
  return viewer;
}

/** 図が描けているときの今の倍率。図がないときは null */
const currentZoom = (): number | null => (viewer && state.drawn ? viewer.get<Canvas>("canvas").zoom() : null);

function renderZoom(): void {
  const z = currentZoom();
  const text = z === null ? "—" : zoomText(z);
  // 図を動かしただけのときに、読み上げが繰り返されないようにする
  if ($("zoomLevel").textContent !== text) $("zoomLevel").textContent = text;
  // disabled にすると、押し続けて端に着いたときにキーボードの位置が失われるので、aria-disabled で示す
  $("zoomIn").setAttribute("aria-disabled", String(z === null || nextZoom(z, "in") === null));
  $("zoomOut").setAttribute("aria-disabled", String(z === null || nextZoom(z, "out") === null));
}

/** 枠の中央を基準に、1 段だけ拡大・縮小する */
function stepZoom(direction: ZoomDirection): void {
  const z = currentZoom();
  const next = z === null ? null : nextZoom(z, direction);
  if (next !== null) viewer?.get<Canvas>("canvas").zoom(next);
}

function setStatus(msg: string, kind?: "ok" | "bad"): void {
  const s = $("status");
  s.textContent = msg;
  s.className = "status" + (kind ? " " + kind : "");
}
const sourceBox = (): HTMLTextAreaElement => $<HTMLTextAreaElement>("source");
const updateCount = (): void => {
  $("count").textContent = `${sourceBox().value.length} 文字`;
};

/**
 * 結果を表示する。viewXml を渡すと、IR から作らずにその XML をそのまま描く（S3 の「XML 直接（座標つき）」用。
 * その XML の要素の id は IR の id と同じ前提）
 */
async function render(result: SavedResult, viewXml?: string): Promise<void> {
  const { ir, sourceText } = result;
  state.result = result;
  state.ir = ir;
  state.sourceText = sourceText;
  state.selected = null;
  const check = validate(ir, sourceText);
  state.check = check;
  state.xml = "";
  state.ids = null;
  state.ext = null;
  state.parts = new Map();
  state.drawn = false;
  // 外部の相手の検証は配置に依らないので、社内の流れにエラーがあっても行い、警告を検証結果に並べる（K-7）
  if (!viewXml) {
    state.ext = checkExternals(ir, sourceText);
    check.warnings.push(...state.ext.warnings);
  }
  if (!check.errors.length) {
    if (viewXml) {
      state.xml = viewXml;
      state.ids = new Map([...ir.nodes.map((n): [string, string] => [`n:${n.id}`, n.id]), ...ir.flows.map((f): [string, string] => [`f:${f.id}`, f.id])]);
    } else {
      // 外部の相手は別プール＋メッセージフローで描く（K-7）
      const r = drawFlow(ir, sourceText);
      state.xml = r.xml;
      state.ids = r.ids;
      state.parts = r.parts;
    }
    try {
      const v = getViewer();
      await v.importXML(state.xml);
      state.drawn = true;
      v.get<Canvas>("canvas").zoom("fit-viewport", "auto");
      refreshMarkers();
    } catch (e) {
      state.drawn = false;
      viewer?.clear();
      check.errors.push("図を描けませんでした：" + (e instanceof Error ? e.message : String(e)));
    }
  } else {
    viewer?.clear();
  }
  renderZoom();
  renderMetrics(result);
  renderUnc();
  renderCheck();
  renderDetail();
  renderSrcView();
  renderOut();
}

function refreshMarkers(): void {
  if (!viewer || !state.ids || !state.ir || !state.check) return;
  const canvas = viewer.get<Canvas>("canvas");
  const reg = viewer.get<ElementRegistry>("elementRegistry");
  for (const n of state.ir.nodes) {
    const id = state.ids.get(`n:${n.id}`);
    if (!id || !reg.get(id)) continue;
    for (const c of ["is-inferred", "has-issue", "is-selected"]) canvas.removeMarker(id, c);
    if (n.inferred) canvas.addMarker(id, "is-inferred");
    if (state.check.issueNodes.has(n.id)) canvas.addMarker(id, "has-issue");
    if (state.selected === n.id) canvas.addMarker(id, "is-selected");
  }
  for (const [id, part] of state.parts) {
    if (!reg.get(id)) continue;
    for (const c of ["has-issue", "is-selected"]) canvas.removeMarker(id, c);
    if (part.kind === "contact" && state.ext?.issueContacts.has(part.contact)) canvas.addMarker(id, "has-issue");
    if (state.selected === PART + id) canvas.addMarker(id, "is-selected");
  }
}

function select(nodeId: string | null): void {
  state.selected = nodeId;
  refreshMarkers();
  renderDetail();
  renderSrcView();
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
const chip = (text: string, cls: string): HTMLSpanElement => el("span", "chip " + cls, text);
const KIND_JA: Record<string, string> = { start: "開始", end: "終了", task: "タスク", xorGateway: "分岐（XOR）" };
/** 確認事項のタグ。一覧と「この要素の確認事項」で同じものを出す */
const uncChip = (u: Uncertainty): HTMLSpanElement => chip(uncertaintyLabel(u.kind), u.kind === "contradiction" ? "err" : "inf");
const EMPTY_DETAIL = "図の要素か、原文の黄色い箇所を選ぶと、説明と根拠が出ます。";

/** 外部のプールかメッセージフローを選んだときの詳細 */
function renderPartDetail(d: HTMLElement, ir: BusinessFlowIR, part: ExternalPart): void {
  const dl = el("dl");
  const add = (k: string, v: string): void => {
    if (v) dl.append(el("dt", undefined, k), el("dd", undefined, v));
  };
  const externals = state.ext?.externals ?? [];
  const nodeName = (id: string): string => ir.nodes.find((x) => x.id === id)?.name ?? id;
  const head = el("div", "row");
  if (part.kind === "external") {
    head.append(el("strong", undefined, part.external.name || part.external.id), chip("外部の相手", "kind"));
    const mine = (state.ext?.contacts ?? []).filter((c) => c.externalId === part.external.id);
    add("やり取り", mine.map((c) => `${nodeName(c.nodeId)}（${contactText(c, externals)}）`).join("、"));
  } else {
    const c = part.contact;
    head.append(el("strong", undefined, contactText(c, externals)), chip("やり取り", "kind"));
    if (state.ext?.issueContacts.has(c)) head.append(chip("根拠を確認", "err"));
    add("社内の要素", nodeName(c.nodeId));
    add("向き", c.direction === "send" ? "社内から相手へ送る" : "相手から社内が受け取る");
    add("原文の根拠", c.sourceQuote.trim() ? `「${c.sourceQuote}」` : "");
  }
  d.append(head, dl);
}

function renderDetail(): void {
  const d = $("detail");
  d.replaceChildren();
  const ir = state.ir;
  const part = state.selected?.startsWith(PART) ? state.parts.get(state.selected.slice(PART.length)) : undefined;
  if (ir && part) return renderPartDetail(d, ir, part);
  const n = ir?.nodes.find((x) => x.id === state.selected);
  if (!ir || !n || !state.check) {
    d.append(el("p", "empty", EMPTY_DETAIL));
    return;
  }
  const head = el("div", "row");
  head.append(el("strong", undefined, n.name || n.id), chip(KIND_JA[n.kind] ?? n.kind, "kind"));
  if (n.inferred) head.append(chip("推定の要素", "inf"));
  if (state.check.issueNodes.has(n.id)) head.append(chip("根拠を確認", "err"));
  const dl = el("dl");
  const add = (k: string, v: string): void => {
    if (v) dl.append(el("dt", undefined, k), el("dd", undefined, v));
  };
  const actor = ir.actors.find((a) => a.id === n.actorId);
  add("担当", actor ? actor.name : n.kind === "task" ? "未定" : "");
  add("何をするか", n.description);
  add("分岐の条件", n.condition);
  if (n.kind === "xorGateway") {
    const outs = ir.flows.filter((f) => f.from === n.id);
    add("行き先", outs.map((f) => `${f.label || "条件なし"} → ${ir.nodes.find((x) => x.id === f.to)?.name ?? f.to}`).join("、"));
  }
  add("原文の根拠", n.sourceQuote.trim() ? `「${n.sourceQuote}」` : "");
  d.append(head, dl);
  const uncs = ir.uncertainties.filter((u) => u.nodeId === n.id);
  if (uncs.length) {
    const ul = el("ul", "list");
    for (const u of uncs) {
      const li = el("li");
      li.append(uncChip(u), el("div", "qtext", u.question));
      ul.append(li);
    }
    d.append(el("p", "meta", `この要素の確認事項 ${uncs.length} 件`), ul);
  }
}

function renderUnc(): void {
  const ul = $("unc");
  ul.replaceChildren();
  const ir = state.ir;
  $("uncCounts").replaceChildren(
    ...(ir ? countUncertainties(ir.uncertainties) : []).map(({ label, count }) => {
      const li = el("li", undefined, label + " ");
      li.append(el("b", undefined, String(count)));
      return li;
    }),
  );
  if (!ir || !ir.uncertainties.length) {
    ul.append(el("li", "empty", "不明点はありません。"));
    return;
  }
  for (const u of ir.uncertainties) {
    const li = el("li");
    const top = el("div", "row");
    top.append(uncChip(u));
    const node = ir.nodes.find((n) => n.id === u.nodeId);
    if (node) {
      const b = el("button", undefined, node.name);
      b.addEventListener("click", () => select(node.id));
      top.append(b);
    }
    li.append(top, el("div", "qtext", u.question), el("div", "meta", u.detail + (u.sourceQuote ? `（原文：「${u.sourceQuote}」）` : "")));
    ul.append(li);
  }
}

function renderCheck(): void {
  const c = $("chk");
  c.replaceChildren();
  if (!state.check) return;
  const { errors, warnings } = state.check;
  const sum = el("div", "row");
  sum.append(
    errors.length ? chip(`エラー ${errors.length}`, "err") : chip("エラーなし", "ok"),
    warnings.length ? chip(`警告 ${warnings.length}`, "warn") : chip("警告なし", "ok"),
  );
  c.append(sum);
  if (errors.length) c.append(el("p", "meta", "エラーがあるため、図は描いていません。"));
  const ul = el("ul", "list");
  ul.style.marginTop = "8px";
  for (const e of errors) {
    const li = el("li");
    li.append(chip("エラー", "err"), document.createTextNode(" " + e));
    ul.append(li);
  }
  for (const w of warnings) {
    const li = el("li");
    li.append(chip("警告", "warn"), document.createTextNode(" " + w));
    ul.append(li);
  }
  c.append(ul);
}

function renderOut(): void {
  const pre = $("out");
  for (const k of ["chk", "ir", "xml"] as const) $("t-" + k).setAttribute("aria-selected", String(state.outTab === k));
  $("chk").hidden = state.outTab !== "chk";
  pre.hidden = state.outTab === "chk";
  $("copyOut").hidden = state.outTab === "chk";
  if (state.outTab === "ir") pre.textContent = state.ir ? JSON.stringify(state.ir, null, 2) : "";
  if (state.outTab === "xml") pre.textContent = state.xml || "（エラーのため XML はありません）";
}

function renderMetrics(meta: SavedResult): void {
  const m = $("metrics");
  m.replaceChildren();
  const ir = state.ir;
  if (!ir) return;
  const items: [string, string | number][] = [
    ["担当", ir.actors.length],
    ["要素", ir.nodes.length],
    ["フロー", ir.flows.length],
    ["推定の要素", ir.nodes.filter((n) => n.inferred).length],
    ["不明点", ir.uncertainties.length],
  ];
  // ほかの指標と同じく IR 上の件数を数える（描けなかったやり取りも含む。その分は警告に出る）
  const nExt = ir.externals?.length ?? 0;
  const nContacts = ir.contacts?.length ?? 0;
  if (nExt || nContacts) items.push(["外部の相手", nExt], ["やり取り", nContacts]);
  if (meta.seconds != null) items.push(["所要", `${meta.seconds.toFixed(1)} 秒`]);
  if (meta.tier) items.push(["モデル", meta.tier]);
  if (meta.promptVersion && meta.promptVersion !== PROMPT_VERSION) {
    const pv = /^\d+$/.test(meta.promptVersion) ? `v${meta.promptVersion}（今は v${PROMPT_VERSION}）` : meta.promptVersion;
    items.push(["指示文", pv]);
  }
  if (meta.label) items.push(["結果", meta.label]);
  for (const [k, v] of items) {
    const s = el("span");
    s.append(k + " ", el("b", undefined, String(v)));
    m.append(s);
  }
}

// 原文と図の対応（根拠の引用を原文に重ねる）
function quoteRanges(text: string, ir: BusinessFlowIR): { a: number; b: number; id: string }[] {
  const ranges: { a: number; b: number; id: string }[] = [];
  for (const n of ir.nodes) {
    const q = n.sourceQuote.trim();
    if (!q) continue;
    const i = text.indexOf(q);
    if (i >= 0) ranges.push({ a: i, b: i + q.length, id: n.id });
  }
  // やり取り（メッセージフロー）の根拠。重なるときは、選んでいるものを先に、次に先に見つかった長い方を出す
  for (const [xmlId, part] of state.parts) {
    if (part.kind !== "contact") continue;
    const q = part.contact.sourceQuote.trim();
    const i = q ? text.indexOf(q) : -1;
    if (i >= 0) ranges.push({ a: i, b: i + q.length, id: PART + xmlId });
  }
  const sel = ranges.find((r) => r.id === state.selected);
  ranges.sort((x, y) => x.a - y.a || y.b - x.b);
  const out: typeof ranges = [];
  let end = -1;
  for (const r of ranges) {
    if (sel && r !== sel && r.a < sel.b && sel.a < r.b) continue;
    if (r.a >= end) {
      out.push(r);
      end = r.b;
    }
  }
  return out;
}

function renderSrcView(): void {
  const v = $("srcView");
  v.replaceChildren();
  const ir = state.ir;
  const text = ir ? state.sourceText : sourceBox().value;
  if (!ir) {
    v.textContent = text;
    return;
  }
  let pos = 0;
  for (const r of quoteRanges(text, ir)) {
    if (r.a > pos) v.append(text.slice(pos, r.a));
    const s = el("span", "q" + (state.selected === r.id ? " on" : ""), text.slice(r.a, r.b));
    s.tabIndex = 0;
    const part = r.id.startsWith(PART) ? state.parts.get(r.id.slice(PART.length)) : undefined;
    s.title = part?.kind === "contact" ? contactText(part.contact, state.ext?.externals ?? []) : (ir.nodes.find((n) => n.id === r.id)?.name ?? "");
    s.addEventListener("click", () => select(r.id));
    s.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        select(r.id);
      }
    });
    v.append(s);
    pos = r.b;
  }
  if (pos < text.length) v.append(text.slice(pos));
}

function setSrcTab(link: boolean): void {
  $("tab-edit").setAttribute("aria-selected", String(!link));
  $("tab-link").setAttribute("aria-selected", String(link));
  sourceBox().hidden = link;
  $("srcView").hidden = !link;
  if (link) renderSrcView();
}

// ---------- Claude の呼び出し（方式 B） ----------
const ERR_JA: Record<string, string> = {
  not_granted: "Claude の利用が許可されていません。方式 A（JSON の手渡し）を使ってください。",
  sampling_disabled: "このアカウントでは、ページから Claude を使えません。",
  rate_limited: "利用の上限に当たりました。少し時間をおいてから試してください。",
  session_expired: "claude.ai に再度サインインしてください。",
  refused: "Claude がこの入力への回答を断りました。文章を見直してください。",
  prompt_too_large: "文章が長すぎます。短くしてください。",
  empty_completion: "Claude から応答がありませんでした。",
  upstream_error: "通信に失敗しました。もう一度試してください。",
};

/** Claude の呼び出しの失敗を画面の言葉にする。止めたときは null。利用の上限などは、続けても無駄なので stopAll */
function describeError(e: unknown): { message: string; stopAll: boolean } | null {
  if (isSampleError(e) && e.code === "cancelled") return null;
  const message = (isSampleError(e) && ERR_JA[e.code]) || (e instanceof Error ? e.message : "失敗しました。");
  const stopAll = isSampleError(e) && ["not_granted", "sampling_disabled", "rate_limited", "session_expired"].includes(e.code);
  return { message, stopAll };
}

async function runClaude(): Promise<void> {
  const text = sourceBox().value.trim();
  if (!text) {
    setStatus("文章を入れてください。", "bad");
    return;
  }
  const structurer = await env.structurer;
  if (!structurer) {
    setStatus("ここでは Claude を呼べません（claude.ai の Artifact として開いたときだけ使えます）。方式 A を使ってください。", "bad");
    return;
  }
  ctl = new AbortController();
  $<HTMLButtonElement>("run").disabled = true;
  $("stop").hidden = false;
  const tier = $<HTMLSelectElement>("tier").value as ModelTier;
  const t0 = performance.now();
  setStatus("Claude が考えています…（標準のモデルで 10〜60 秒ほど）");
  try {
    const res = await structurer.run(buildPrompt(text), {
      tier,
      signal: ctl.signal,
      onText: (t) => setStatus(`受信中… ${t.length} 文字`),
    });
    const seconds = (performance.now() - t0) / 1000;
    const ir = normalizeIr(extractJson(res.text));
    await render({ ir, sourceText: text, label: structurer.label + (res.truncated ? "・途中で切れた" : ""), tier: res.tier, seconds, promptVersion: PROMPT_VERSION });
    persist();
    const bad = (state.check?.errors.length ?? 0) > 0;
    setStatus(bad ? "構造化しましたが、検証でエラーがありました。" : `構造化して図にしました（${seconds.toFixed(1)} 秒）。`, bad ? "bad" : "ok");
    setSrcTab(true);
  } catch (e) {
    if (isSampleError(e) && e.code === "cancelled") setStatus("止めました。");
    else setStatus((isSampleError(e) && ERR_JA[e.code]) || (e instanceof Error ? e.message : "失敗しました。"), "bad");
  } finally {
    $<HTMLButtonElement>("run").disabled = false;
    $("stop").hidden = true;
    ctl = null;
  }
}

async function copy(text: string, okMsg: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    setStatus(okMsg, "ok");
  } catch {
    setStatus("コピーできませんでした。下の欄から選んでコピーしてください。", "bad");
  }
}

// ---------- 起動 ----------
/**
 * 見出しへ移る（Issue #32）。頁内リンク（#…）は Artifact の枠の中で別の移動になりうるので使わない。
 * フォーカスも見出しへ移し、続けて Tab を押すとその欄の中へ進めるようにする。上に残るメニューの分は CSS の scroll-padding-top で空ける
 */
function jumpTo(headingId: string): void {
  const h = $(headingId);
  h.focus({ preventScroll: true });
  h.scrollIntoView({ block: "start" });
}

function start(): void {
  $("version").textContent = `版 ${__COMMIT__}（${__BUILD_TARGET__}）・指示文 v${PROMPT_VERSION}`;
  sourceBox().value = SAMPLE_TEXT;
  updateCount();
  sourceBox().addEventListener("input", () => {
    updateCount();
    persistSoon();
  });
  for (const b of document.querySelectorAll<HTMLElement>("[data-jump]")) b.addEventListener("click", () => jumpTo(b.dataset.jump ?? ""));
  $("tab-edit").addEventListener("click", () => setSrcTab(false));
  $("tab-link").addEventListener("click", () => setSrcTab(true));
  $("run").addEventListener("click", () => void runClaude());
  $("stop").addEventListener("click", () => ctl?.abort());
  $("loadExample").addEventListener("click", () => {
    sourceBox().value = SAMPLE_TEXT;
    updateCount();
    void render(exampleResult()).then(() => {
      persist();
      setStatus("例の結果を表示しました（Claude は呼んでいません）。");
      setSrcTab(true);
    });
  });
  $("loadPaste").addEventListener("click", () => {
    try {
      const ir = normalizeIr(extractJson($<HTMLTextAreaElement>("paste").value));
      void render({ ir, sourceText: sourceBox().value, label: "貼り付け（方式 A）", tier: "", seconds: null, promptVersion: PROMPT_VERSION }).then(() => {
        persist();
        setStatus("貼った JSON を読み込みました。", state.check?.errors.length ? "bad" : "ok");
        setSrcTab(true);
      });
    } catch (e) {
      setStatus(e instanceof Error ? e.message : String(e), "bad");
    }
  });
  $("copyPrompt").addEventListener("click", () => void copy(buildPrompt(sourceBox().value.trim()), "依頼文をコピーしました。"));
  $("copyOut").addEventListener("click", () => void copy($("out").textContent ?? "", "コピーしました。"));
  for (const k of ["chk", "ir", "xml"] as const) {
    $("t-" + k).addEventListener("click", () => {
      state.outTab = k;
      renderOut();
    });
  }
  $("fit").addEventListener("click", () => {
    if (viewer && state.drawn) viewer.get<Canvas>("canvas").zoom("fit-viewport", "auto");
  });
  $("zoomIn").addEventListener("click", () => stepZoom("in"));
  $("zoomOut").addEventListener("click", () => stepZoom("out"));
  $("dlXml").addEventListener("click", () => {
    void (async () => {
      if (!state.xml) {
        setStatus("保存できる図がありません。", "bad");
        return;
      }
      const dl = await downloadsPromise;
      if (!dl) {
        await copy(state.xml, "BPMN XML をコピーしました（このページでは保存できないため）。");
        return;
      }
      try {
        await dl.save({ filename: "business-flow.bpmn", data: state.xml });
        setStatus("保存しました。", "ok");
      } catch {
        setStatus("保存しませんでした。");
      }
    })();
  });
  void env.structurer.then(async (s) => {
    if (s) {
      // S3：方式の比較は、Claude を呼べるとき（Artifact 版）だけ出す
      setupBench({
        structurer: s,
        runLog: await env.runLog,
        show: async (ev, rec, sourceText) => {
          if (!ev.ir) return;
          // 打ちかけの保存が、比較の記録の内容で走らないようにする
          clearTimeout(timer);
          sourceBox().value = sourceText;
          updateCount();
          const label = `比較：${METHOD_JA[rec.method]}・${tierJa(rec.tierRequested)}`;
          await render({ ir: ev.ir, sourceText, label, tier: rec.tierApplied, seconds: rec.seconds, promptVersion: rec.promptVersion }, rec.method === "xml-di" && ev.xml ? ev.xml : undefined);
          setSrcTab(true);
          setStatus(`比較の記録を表示しました（${label}）。保存はしていません。`);
        },
        setStatus,
        copy,
        save: async (filename, data) => {
          const dl = await downloadsPromise;
          if (!dl) return copy(data, "記録の JSON をコピーしました（このページでは保存できないため）。");
          try {
            await dl.save({ filename, data });
            setStatus("保存しました。", "ok");
          } catch {
            setStatus("保存しませんでした。");
          }
        },
        describeError,
      });
      return;
    }
    // Claude を呼べない環境（Web 版など）では、方式 A を最初から開いておく
    for (const id of ["run", "tier", "tier-label"]) $(id).hidden = true;
    $<HTMLDetailsElement>("modeA").open = true;
  });
  window.addEventListener("error", (e) => setStatus("スクリプトのエラー：" + e.message, "bad"));
  void restore();
}

// ---------- 保存（S2） ----------
let store: StateStore | null = null;
let write: ((data: Record<string, unknown>) => void) | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;

function setSaveState(msg: string, kind?: "bad"): void {
  const s = $("saveState");
  s.textContent = msg;
  s.className = "note" + (kind ? " bad" : "");
}

/** いまの入力と結果を保存先へ書く */
function persist(): void {
  clearTimeout(timer);
  if (!write) return;
  write(toSaved(sourceBox().value, state.result, new Date().toISOString()));
}

/** 打っている間は書かず、止まってから 1 回だけ書く */
function persistSoon(): void {
  clearTimeout(timer);
  timer = setTimeout(persist, 800);
}

async function restore(): Promise<void> {
  store = await env.store;
  const label = `保存先：${store.label}`;
  setSaveState(label);
  let saved = null;
  try {
    saved = parseSaved(await store.load());
  } catch {
    setSaveState(`${label}。保存してある物を読めませんでした。`, "bad");
  }
  // 保存できない環境では書かない（「保存しました」と出さない）
  write = store.kind === "none" ? null : serialWriter(store, (ok) => {
    if (ok) setSaveState(`${label}。${new Date().toLocaleTimeString("ja-JP")} に保存しました。`);
    else setSaveState(`${label}。保存できませんでした。`, "bad");
  });
  try {
    if (saved) {
      sourceBox().value = saved.sourceText;
      updateCount();
      await render(saved.result ?? exampleResult());
      setStatus(`保存してあった入力${saved.result ? "と結果" : ""}を読み込みました。`);
    } else {
      await render(exampleResult());
    }
    // 結果を作った後に文章を書き換えていたときは、続きを書けるよう「編集」を開く（「根拠を見る」は結果を作ったときの文章を出すため）
    const editing = saved != null && (!saved.result || saved.sourceText !== saved.result.sourceText);
    setSrcTab(!editing);
  } catch (e) {
    setStatus("図の表示で問題が起きました：" + (e instanceof Error ? e.message : String(e)), "bad");
  }
}

start();
