// S3：方式の比較の画面。サンプル × 方式 × 区分 × 回数を順に実行し、記録して表にまとめる。
// 測り方（evaluate、summarize）は src/core/bench.ts、Claude の呼び出しと記録の置き場所は差し替え口（src/app/）。
import { evaluate, externalsCell, failed, isRunRecord, methodLabel, summarize, tierJa, toMarkdown, type Evaluation, type RunRecord } from "./core/bench";
import { issueCount } from "./core/layoutCheck";
import { buildPrompt, METHOD_JA, METHODS, promptVersionOf, type Method } from "./core/prompt";
import { BENCH_SAMPLES } from "./core/samples";
import type { Structurer } from "./app/ai";
import type { RunLog } from "./app/runlog";
import type { ModelTier } from "./app/claude";

export type BenchDeps = {
  structurer: Structurer;
  runLog: RunLog;
  /** 1 回の結果を、上の図と検証の欄に出す */
  show(ev: Evaluation, record: RunRecord, sourceText: string): Promise<void>;
  setStatus(msg: string, kind?: "ok" | "bad"): void;
  copy(text: string, okMsg: string): Promise<void>;
  save(filename: string, data: string): Promise<void>;
  /** Claude の呼び出しの失敗を、画面の言葉にする。null なら「止めた」 */
  describeError(e: unknown): { message: string; stopAll: boolean } | null;
};

const TIERS: ModelTier[] = ["quick", "default", "complex"];
const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const checked = (name: string): string[] => [...document.querySelectorAll<HTMLInputElement>(`input[name="${name}"]:checked`)].map((i) => i.value);

let seq = 0;
const newId = (): string => `${Date.now().toString(36)}-${(seq++).toString(36)}`;

/** 1 回の記録の「外部の相手」の欄（Issue #18）。S3 の記録には無いので「—」 */
const extText = (r: RunRecord): string =>
  r.externals == null ? "—" : `${r.externals}・やり取り ${r.contacts ?? 0}${r.contactIssues ? `（根拠の問題 ${r.contactIssues}）` : ""}${r.externalsMet === false ? "・期待と違う" : ""}`;

export function setupBench(d: BenchDeps): void {
  let records: RunRecord[] = [];
  let ctl: AbortController | null = null;

  const planned = (): number => checked("b-sample").length * checked("b-method").length * checked("b-tier").length * Math.max(1, Number($<HTMLInputElement>("b-reps").value) || 1);
  const updatePlan = (): void => {
    $("b-run").textContent = `比較を実行（${planned()} 回）`;
  };

  function renderTables(): void {
    const rows = summarize(records);
    const sum = $("b-summary");
    sum.replaceChildren();
    if (!rows.length) {
      sum.append(el("p", "まだ記録はありません。", "empty"));
    } else {
      const t = el("table", undefined, "bench");
      const head = el("tr");
      for (const h of ["方式", "区分", "回数", "検証の通過", "期待した構造", "外部の相手", "やり取りの根拠の問題", "引用不一致（件／回）", "引用なし", "図の崩れ", "所要（平均／最大）", "要素の数", "答えたモデル"]) head.append(el("th", h));
      t.append(head);
      for (const r of rows) {
        const tr = el("tr");
        for (const v of [
          methodLabel(r),
          tierJa(r.tier),
          String(r.runs),
          `${r.passed}/${r.runs}`,
          `${r.expectMet}/${r.runs}`,
          externalsCell(r),
          String(r.contactIssues),
          `${r.quoteMismatch}／${r.quoteMismatchRuns}`,
          String(r.quoteMissing),
          `${r.layoutBroken}/${r.passed}`,
          `${r.secondsAvg.toFixed(1)}／${r.secondsMax.toFixed(1)} 秒`,
          `${r.nodesMin}〜${r.nodesMax}`,
          r.tiersApplied.map(tierJa).join("、") || "不明",
        ])
          tr.append(el("td", v));
        t.append(tr);
      }
      sum.append(t);
    }
    const list = $("b-runs");
    list.replaceChildren();
    const t = el("table", undefined, "bench");
    const head = el("tr");
    for (const h of ["日時", "サンプル", "方式", "区分（答え）", "所要", "結果", "外部の相手", "引用不一致", "図の崩れ", ""]) head.append(el("th", h));
    t.append(head);
    for (const r of [...records].reverse()) {
      const tr = el("tr");
      const sample = BENCH_SAMPLES.find((s) => s.id === r.sampleId);
      const result = !r.parsed ? `読めない：${r.failure}` : r.errors.length ? `エラー ${r.errors.length}` : `通過${r.expectMet ? "" : "（構造が不足）"}・警告 ${r.warnings.length}`;
      const lay = r.layout
        ? `重なり ${r.layout.overlaps}・はみ出し ${r.layout.outsideLane}・座標なし ${r.layout.missing}` +
          (r.layout.crossings != null ? `・横切り ${r.layout.crossings}・名前の重なり ${r.layout.labelOverlaps ?? 0}` : "")
        : "—";
      for (const v of [new Date(r.at).toLocaleString("ja-JP"), sample?.name ?? r.sampleId, methodLabel(r), `${tierJa(r.tierRequested)}（${tierJa(r.tierApplied) || "不明"}）`, `${r.seconds.toFixed(1)} 秒`, result, extText(r), String(r.quoteMismatch), lay])
        tr.append(el("td", v));
      if (r.layout && issueCount(r.layout) > 0) tr.className = "warn";
      const td = el("td");
      if (r.parsed && sample) {
        const b = el("button", "図を見る");
        b.addEventListener("click", () => void showRecord(r));
        td.append(b);
      }
      tr.append(td);
      t.append(tr);
    }
    list.append(t);
    $("b-count").textContent = `記録 ${records.length} 件・置き場所：${d.runLog.label}`;
  }

  async function showRecord(r: RunRecord): Promise<void> {
    const sample = BENCH_SAMPLES.find((s) => s.id === r.sampleId);
    if (!sample) return;
    const ev = await evaluate(r.method, r.responseText, sample.text, sample.expect);
    await d.show(ev, r, sample.text);
    document.getElementById("h-fig")?.scrollIntoView({ behavior: "smooth" });
  }

  async function runAll(): Promise<void> {
    const samples = BENCH_SAMPLES.filter((s) => checked("b-sample").includes(s.id));
    const methods = METHODS.filter((m) => checked("b-method").includes(m));
    const tiers = TIERS.filter((t) => checked("b-tier").includes(t));
    const reps = Math.max(1, Math.min(10, Number($<HTMLInputElement>("b-reps").value) || 1));
    const plan: { sample: (typeof samples)[number]; method: Method; tier: ModelTier; rep: number }[] = [];
    // 回数を外側に回し、同じ組み合わせが続けて並ばないようにする（時間帯による偏りを減らす）
    for (let rep = 1; rep <= reps; rep++) for (const sample of samples) for (const method of methods) for (const tier of tiers) plan.push({ sample, method, tier, rep });
    if (!plan.length) {
      d.setStatus("サンプル・方式・区分を 1 つ以上選んでください。", "bad");
      return;
    }
    ctl = new AbortController();
    $<HTMLButtonElement>("b-run").disabled = true;
    $("b-stop").hidden = false;
    let done = 0;
    try {
      for (const p of plan) {
        if (ctl.signal.aborted) break;
        $("b-progress").textContent = `${done + 1}/${plan.length}：${p.sample.name}・${METHOD_JA[p.method]}・${tierJa(p.tier)}（${p.rep} 回目）`;
        const t0 = performance.now();
        let ev: Evaluation;
        let text = "";
        let tierApplied = "";
        let truncated = false;
        try {
          const res = await d.structurer.run(buildPrompt(p.sample.text, p.method), { tier: p.tier, signal: ctl.signal, onText: () => {} });
          text = res.text;
          tierApplied = res.tier;
          truncated = res.truncated;
          ev = await evaluate(p.method, text, p.sample.text, p.sample.expect);
        } catch (e) {
          const err = d.describeError(e);
          if (!err) break; // 止めた
          ev = { record: failed(err.message), ir: null, xml: null };
          if (err.stopAll) {
            await keep(ev, p, t0, text, tierApplied, truncated);
            d.setStatus(`比較を中断しました：${err.message}`, "bad");
            return;
          }
        }
        await keep(ev, p, t0, text, tierApplied, truncated);
        done++;
      }
      d.setStatus(ctl.signal.aborted ? `比較を止めました（${done} 回）。` : `比較を終えました（${done} 回）。`, "ok");
    } finally {
      ctl = null;
      $<HTMLButtonElement>("b-run").disabled = false;
      $("b-stop").hidden = true;
      $("b-progress").textContent = "";
    }
  }

  async function keep(ev: Evaluation, p: { sample: { id: string }; method: Method; tier: ModelTier }, t0: number, text: string, tierApplied: string, truncated: boolean): Promise<void> {
    const record: RunRecord = {
      format: 1,
      id: newId(),
      at: new Date().toISOString(),
      sampleId: p.sample.id,
      method: p.method,
      tierRequested: p.tier,
      tierApplied,
      seconds: (performance.now() - t0) / 1000,
      truncated,
      promptVersion: promptVersionOf(p.method),
      responseText: text,
      ...ev.record,
    };
    records.push(record);
    renderTables();
    try {
      await d.runLog.add(record);
    } catch {
      d.setStatus("記録を保存できませんでした（画面には残っています）。", "bad");
    }
  }

  let clearArmed: ReturnType<typeof setTimeout> | undefined;
  $("b-clear").addEventListener("click", () => {
    const b = $("b-clear");
    if (!clearArmed) {
      // 確認のダイアログは使わず、もう一度押してもらう
      b.textContent = "もう一度押すと消します";
      clearArmed = setTimeout(() => {
        clearArmed = undefined;
        b.textContent = "記録を消す";
      }, 4000);
      return;
    }
    clearTimeout(clearArmed);
    clearArmed = undefined;
    b.textContent = "記録を消す";
    void d.runLog.clear().then(
      () => {
        records = [];
        renderTables();
        d.setStatus("比較の記録を消しました。", "ok");
      },
      () => d.setStatus("記録を消せませんでした。", "bad"),
    );
  });
  $("b-run").addEventListener("click", () => void runAll());
  $("b-stop").addEventListener("click", () => ctl?.abort());
  $("b-copy").addEventListener("click", () => void d.copy(toMarkdown(summarize(records), records), "表を Markdown でコピーしました。"));
  $("b-save").addEventListener("click", () => void d.save("bench-runs.json", JSON.stringify(records, null, 2)));
  for (const i of document.querySelectorAll<HTMLInputElement>("#bench input")) i.addEventListener("change", updatePlan);

  // サンプルの選択肢
  const box = $("b-samples");
  for (const s of BENCH_SAMPLES) {
    const l = el("label");
    const i = el("input");
    i.type = "checkbox";
    i.name = "b-sample";
    i.value = s.id;
    i.checked = true;
    i.addEventListener("change", updatePlan);
    l.append(i, " " + s.name);
    l.title = s.text;
    box.append(l);
  }
  updatePlan();
  $("bench").hidden = false;
  void d.runLog.list().then(
    (all) => {
      records = all.filter(isRunRecord).sort((a, b) => a.at.localeCompare(b.at));
      renderTables();
    },
    () => renderTables(),
  );
}
