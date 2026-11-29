import type { BusinessFlowIR } from "./ir";
import { extractJson } from "./extractJson";
import { normalizeIr } from "./normalize";
import { quoteExists, validate } from "./validate";
import { layout } from "./layout";
import { toBpmnXml } from "./bpmnXml";
import { checkDiagram, issueCount, layoutToDiagram, type LayoutIssues } from "./layoutCheck";
import { extractXml, xmlToIr } from "./xmlImport";
import { METHOD_JA, METHODS, type Method } from "./prompt";
import type { Expectation } from "./samples";

// S3：構造化の方式を比べる。1 回の実行の応答を、どの方式でも同じ物差しで測り（evaluate）、まとめる（summarize）。
// 環境に依存しない。Claude を呼ぶのも保存するのも画面（src/main.ts）と差し替え口の役目。

/** 1 回の実行の記録（保存する形）。format が変わったら版を上げる */
export type RunRecord = {
  format: 1;
  id: string;
  /** 実行した日時（ISO 8601） */
  at: string;
  sampleId: string;
  method: Method;
  tierRequested: string;
  /** 答えたモデルの区分 */
  tierApplied: string;
  seconds: number;
  truncated: boolean;
  promptVersion: string;
  /** 応答を IR として読めたか（JSON・XML として読めない、XML にプロセスが無い、など） */
  parsed: boolean;
  /** 読めなかった理由・Claude の呼び出しの失敗 */
  failure: string;
  errors: string[];
  warnings: string[];
  /** 根拠の引用が原文に無い要素の数（創作の疑い） */
  quoteMismatch: number;
  /** 根拠の引用が空の要素の数（開始・終了イベントを除く） */
  quoteMissing: number;
  nodes: number;
  flows: number;
  gateways: number;
  inferred: number;
  uncertainties: number;
  structure: { branch: boolean; merge: boolean; loop: boolean };
  /** 期待した構造（分岐・合流・差し戻しのうち、そのサンプルで必要な物）がすべて出たか */
  expectMet: boolean;
  /** 図の崩れ。図を描けなかったときは null */
  layout: LayoutIssues | null;
  /** 応答の全文（あとで見直すため） */
  responseText: string;
};

export type Evaluation = {
  record: Omit<RunRecord, "format" | "id" | "at" | "sampleId" | "method" | "tierRequested" | "tierApplied" | "seconds" | "truncated" | "promptVersion" | "responseText">;
  /** 画面で図を見るための IR と XML（読めなかったときは null） */
  ir: BusinessFlowIR | null;
  xml: string | null;
};

/** 構造の特徴：分岐（XOR）、合流（2 本以上入る要素）、差し戻し（流れの輪） */
export function structureOf(ir: BusinessFlowIR): RunRecord["structure"] {
  const incoming = new Map<string, number>();
  const out = new Map<string, string[]>();
  for (const f of ir.flows) {
    incoming.set(f.to, (incoming.get(f.to) ?? 0) + 1);
    out.set(f.from, [...(out.get(f.from) ?? []), f.to]);
  }
  // 輪の有無（深さ優先で、たどっている途中の要素へ戻る線があるか）
  const state = new Map<string, 1 | 2>();
  let loop = false;
  const visit = (id: string): void => {
    state.set(id, 1);
    for (const t of out.get(id) ?? []) {
      if (state.get(t) === 1) loop = true;
      else if (!state.has(t)) visit(t);
    }
    state.set(id, 2);
  };
  for (const n of ir.nodes) if (!state.has(n.id)) visit(n.id);
  return {
    branch: ir.nodes.some((n) => n.kind === "xorGateway"),
    merge: [...incoming.values()].some((c) => c >= 2),
    loop,
  };
}

const met = (s: RunRecord["structure"], e: Expectation): boolean => (!e.branch || s.branch) && (!e.merge || s.merge) && (!e.loop || s.loop);

export async function evaluate(method: Method, responseText: string, sourceText: string, expect: Expectation): Promise<Evaluation> {
  let ir: BusinessFlowIR;
  let rawXml: string | null = null;
  let di = null;
  const importWarnings: string[] = [];
  try {
    if (method === "ir") {
      ir = normalizeIr(extractJson(responseText));
    } else {
      rawXml = extractXml(responseText);
      const r = await xmlToIr(rawXml);
      ir = r.ir;
      di = r.di;
      importWarnings.push(...r.warnings);
    }
  } catch (e) {
    return { record: failed(e instanceof Error ? e.message : String(e)), ir: null, xml: null };
  }
  const check = validate(ir, sourceText);
  const quoteNodes = ir.nodes.filter((n) => n.kind !== "start" && n.kind !== "end");
  const structure = structureOf(ir);
  let layoutIssues: LayoutIssues | null = null;
  let xml: string | null = null;
  if (!check.errors.length) {
    if (method === "xml-di") {
      // 座標つき：Claude が書いた座標をそのまま測り、そのまま描く
      layoutIssues = di ? checkDiagram(ir, di) : { overlaps: 0, outsideLane: 0, missing: ir.nodes.length + ir.flows.length + ir.actors.length };
      xml = rawXml;
    } else {
      const lay = layout(ir);
      layoutIssues = checkDiagram(ir, layoutToDiagram(lay));
      xml = toBpmnXml(ir, lay).xml;
    }
  }
  return {
    record: {
      parsed: true,
      failure: "",
      errors: check.errors,
      warnings: [...importWarnings.map((w) => "XML の読み込み：" + w), ...check.warnings],
      quoteMismatch: quoteNodes.filter((n) => n.sourceQuote.trim() && !quoteExists(n.sourceQuote, sourceText)).length,
      quoteMissing: quoteNodes.filter((n) => !n.sourceQuote.trim()).length,
      nodes: ir.nodes.length,
      flows: ir.flows.length,
      gateways: ir.nodes.filter((n) => n.kind === "xorGateway").length,
      inferred: ir.nodes.filter((n) => n.inferred).length,
      uncertainties: ir.uncertainties.length,
      structure,
      expectMet: met(structure, expect),
      layout: layoutIssues,
    },
    ir,
    xml,
  };
}

/** 読めなかった・呼び出しに失敗したときの記録 */
export function failed(failure: string): Evaluation["record"] {
  return {
    parsed: false,
    failure,
    errors: [],
    warnings: [],
    quoteMismatch: 0,
    quoteMissing: 0,
    nodes: 0,
    flows: 0,
    gateways: 0,
    inferred: 0,
    uncertainties: 0,
    structure: { branch: false, merge: false, loop: false },
    expectMet: false,
    layout: null,
  };
}

/** 記録として正しい形か（保存先から読んだ物を確かめる） */
export function isRunRecord(v: unknown): v is RunRecord {
  if (typeof v !== "object" || v === null) return false;
  const r = v as Record<string, unknown>;
  return r.format === 1 && typeof r.id === "string" && typeof r.sampleId === "string" && (METHODS as readonly unknown[]).includes(r.method) && typeof r.parsed === "boolean";
}

// ---------- まとめ ----------

export type SummaryRow = {
  method: Method;
  tier: string;
  runs: number;
  /** 応答を読めた回数 */
  parsed: number;
  /** 検証でエラーなし（＝図を描けた）回数 */
  passed: number;
  /** 期待した構造が出た回数 */
  expectMet: number;
  /** 引用不一致の合計と、1 件以上あった回数 */
  quoteMismatch: number;
  quoteMismatchRuns: number;
  quoteMissing: number;
  /** 図が崩れた（重なり・はみ出し・座標なしが 1 つ以上）回数。図を描けた回の中で数える */
  layoutBroken: number;
  /** 所要時間の平均と最大（秒） */
  secondsAvg: number;
  secondsMax: number;
  /** 要素の数の最小と最大（ぶれの目安） */
  nodesMin: number;
  nodesMax: number;
  /** 答えたモデルの区分（重複なし） */
  tiersApplied: string[];
};

export function summarize(records: RunRecord[]): SummaryRow[] {
  const groups = new Map<string, RunRecord[]>();
  for (const r of records) {
    const k = `${r.method}|${r.tierRequested}`;
    groups.set(k, [...(groups.get(k) ?? []), r]);
  }
  const order = (k: string): number => METHODS.indexOf(k.split("|")[0] as Method) * 10 + (k.endsWith("|quick") ? 0 : k.endsWith("|default") ? 1 : 2);
  return [...groups.keys()]
    .sort((a, b) => order(a) - order(b) || a.localeCompare(b))
    .map((k) => {
      const rs = groups.get(k)!;
      const ok = rs.filter((r) => r.parsed);
      const secs = rs.map((r) => r.seconds);
      return {
        method: rs[0].method,
        tier: rs[0].tierRequested,
        runs: rs.length,
        parsed: ok.length,
        passed: ok.filter((r) => !r.errors.length).length,
        expectMet: ok.filter((r) => r.expectMet).length,
        quoteMismatch: ok.reduce((s, r) => s + r.quoteMismatch, 0),
        quoteMismatchRuns: ok.filter((r) => r.quoteMismatch > 0).length,
        quoteMissing: ok.reduce((s, r) => s + r.quoteMissing, 0),
        layoutBroken: ok.filter((r) => r.layout && issueCount(r.layout) > 0).length,
        secondsAvg: secs.reduce((s, x) => s + x, 0) / Math.max(1, secs.length),
        secondsMax: Math.max(0, ...secs),
        nodesMin: ok.length ? Math.min(...ok.map((r) => r.nodes)) : 0,
        nodesMax: ok.length ? Math.max(...ok.map((r) => r.nodes)) : 0,
        tiersApplied: [...new Set(rs.map((r) => r.tierApplied).filter(Boolean))].sort(),
      };
    });
}

const TIER_JA: Record<string, string> = { quick: "速い", default: "標準", complex: "高性能" };
export const tierJa = (t: string): string => TIER_JA[t] ?? t;

/** まとめの表を Markdown にする（Issue に貼るため） */
export function toMarkdown(rows: SummaryRow[], records: RunRecord[]): string {
  const L: string[] = [];
  L.push("| 方式 | 区分 | 回数 | 検証の通過 | 期待した構造 | 引用不一致（件／回） | 引用なし | 図の崩れ | 所要（平均／最大） | 要素の数 | 答えたモデル |");
  L.push("|---|---|---|---|---|---|---|---|---|---|---|");
  for (const r of rows) {
    L.push(
      `| ${METHOD_JA[r.method]} | ${tierJa(r.tier)} | ${r.runs} | ${r.passed}/${r.runs} | ${r.expectMet}/${r.runs} | ${r.quoteMismatch}／${r.quoteMismatchRuns} | ${r.quoteMissing} | ${r.layoutBroken}/${r.passed} | ${r.secondsAvg.toFixed(1)}／${r.secondsMax.toFixed(1)} 秒 | ${r.nodesMin}〜${r.nodesMax} | ${r.tiersApplied.map(tierJa).join("、") || "不明"} |`,
    );
  }
  L.push("");
  L.push(`記録 ${records.length} 件（${records.length ? `${records[0].at} 〜 ${records[records.length - 1].at}` : "なし"}）。`);
  return L.join("\n");
}
