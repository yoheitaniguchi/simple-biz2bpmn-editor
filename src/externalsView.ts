// S4（V-8）：外部の相手の表し方を、3 案の図で並べる欄。
// 配置と XML は src/core/externals.ts と src/core/bpmnXml.ts。ここは画面と Claude の呼び出しだけ。
import NavigatedViewer from "bpmn-js/lib/NavigatedViewer";
import type { BusinessFlowIR } from "./core/ir";
import { extractJson } from "./core/extractJson";
import { normalizeIr } from "./core/normalize";
import { validate } from "./core/validate";
import { toBpmnXml } from "./core/bpmnXml";
import { checkExternals, contactText, EXTERNAL_STYLES, layoutWithExternals, type ExternalStyle } from "./core/externals";
import { buildExternalsPrompt } from "./core/prompt";
import { EXAMPLE_EXT_IR, SAMPLE_TEXT } from "./core/example";
import type { Structurer } from "./app/ai";
import type { ModelTier } from "./app/claude";

type Canvas = { zoom(v: string, c?: string): void; resized(): void };

export type ExternalsDeps = {
  /** Claude を呼べないとき（Web 版）は null。そのときは例だけを描く */
  structurer: Structurer | null;
  getSource(): string;
  getTier(): ModelTier;
  describeError(e: unknown): { message: string; stopAll: boolean } | null;
};

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, cls?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

export function setupExternals(d: ExternalsDeps): void {
  const viewers = new Map<ExternalStyle, NavigatedViewer>();
  const viewerOf = (s: ExternalStyle): NavigatedViewer => {
    let v = viewers.get(s);
    if (!v) {
      v = new NavigatedViewer({ container: $(`x-c-${s}`) });
      viewers.set(s, v);
    }
    return v;
  };
  let ctl: AbortController | null = null;

  const setStatus = (msg: string, kind?: "ok" | "bad"): void => {
    const s = $("x-status");
    s.textContent = msg;
    s.className = "status" + (kind ? " " + kind : "");
  };

  function showList(id: string, items: string[], cls: string): void {
    const box = $(id);
    box.replaceChildren();
    if (!items.length) return;
    const ul = el("ul", undefined, "list " + cls);
    for (const t of items) ul.append(el("li", t));
    box.append(ul);
  }

  async function draw(ir: BusinessFlowIR, sourceText: string, label: string): Promise<boolean> {
    const v = validate(ir, sourceText);
    if (v.errors.length) {
      $("x-list").replaceChildren();
      for (const s of EXTERNAL_STYLES) viewers.get(s)?.clear();
      showList("x-warn", v.errors, "errs");
      setStatus(`${label}：社内の流れの検証でエラーがあったため、描けませんでした。`, "bad");
      return false;
    }
    const chk = checkExternals(ir, sourceText);
    showList("x-warn", chk.warnings, "warns");
    // 取り出した外部の相手とやり取りの一覧（描いた内容を文字でも確かめられるように）
    const list = $("x-list");
    list.replaceChildren();
    if (!chk.externals.length) list.append(el("p", "外部の相手は取り出されませんでした。", "empty"));
    for (const e of chk.externals) {
      const p = el("p");
      p.append(el("b", e.name || e.id), el("span", "　" + (chk.contacts.filter((c) => c.externalId === e.id).map((c) => {
        const n = ir.nodes.find((x) => x.id === c.nodeId);
        return `${n?.name ?? c.nodeId}（${contactText(c, chk.externals)}）`;
      }).join("、") || "やり取りなし")));
      list.append(p);
    }
    const failed: string[] = [];
    for (const s of EXTERNAL_STYLES) {
      const { lay, ext } = layoutWithExternals(ir, s, chk);
      const { xml } = toBpmnXml(ir, lay, ext);
      try {
        const viewer = viewerOf(s);
        await viewer.importXML(xml);
        viewer.get<Canvas>("canvas").zoom("fit-viewport", "auto");
      } catch (e) {
        failed.push(s);
        viewers.get(s)?.clear();
        console.error(e);
      }
    }
    if (failed.length) setStatus(`${label}：描けなかった案があります（${failed.join("、")}）。`, "bad");
    else setStatus(`${label}を 3 つの描き方で表示しました（外部の相手 ${chk.externals.length}、やり取り ${chk.contacts.length}）。`, "ok");
    return !failed.length;
  }

  const showExample = (): void => {
    // 下の JSON の欄も、いま描いている物にそろえる
    $("x-json").textContent = JSON.stringify({ externals: EXAMPLE_EXT_IR.externals, contacts: EXAMPLE_EXT_IR.contacts }, null, 2);
    void draw(EXAMPLE_EXT_IR, SAMPLE_TEXT, "手で作った例");
  };
  $("x-example").addEventListener("click", showExample);
  for (const s of EXTERNAL_STYLES) {
    $(`x-fit-${s}`).addEventListener("click", () => viewers.get(s)?.get<Canvas>("canvas").zoom("fit-viewport", "auto"));
  }
  $("x-wide").addEventListener("change", () => {
    $("x-grid").classList.toggle("stack", $<HTMLInputElement>("x-wide").checked);
    // 枠の大きさが変わってから、図を枠に合わせ直す
    requestAnimationFrame(() => {
      for (const v of viewers.values()) {
        const c = v.get<Canvas>("canvas");
        c.resized();
        c.zoom("fit-viewport", "auto");
      }
    });
  });

  // 開いたときに例を描いておく（空の欄にしない）
  showExample();

  const run = $<HTMLButtonElement>("x-run");
  if (!d.structurer) return;
  const structurer = d.structurer;
  run.hidden = false;
  $("x-stop").addEventListener("click", () => ctl?.abort());
  run.addEventListener("click", () => {
    void (async () => {
      const text = d.getSource().trim();
      if (!text) {
        setStatus("上の「業務の文章」に文章を入れてください。", "bad");
        return;
      }
      ctl = new AbortController();
      run.disabled = true;
      $("x-stop").hidden = false;
      const t0 = performance.now();
      setStatus("Claude が外部の相手も含めて構造化しています…");
      try {
        const res = await structurer.run(buildExternalsPrompt(text), {
          tier: d.getTier(),
          signal: ctl.signal,
          onText: (t) => setStatus(`受信中… ${t.length} 文字`),
        });
        const sec = ((performance.now() - t0) / 1000).toFixed(1);
        const ir = normalizeIr(extractJson(res.text));
        $("x-json").textContent = JSON.stringify({ externals: ir.externals ?? null, contacts: ir.contacts ?? null }, null, 2);
        await draw(ir, text, `Claude の結果（${sec} 秒・${res.tier}${res.truncated ? "・途中で切れた" : ""}）`);
      } catch (e) {
        const err = d.describeError(e);
        setStatus(err ? err.message : "止めました。", err ? "bad" : undefined);
      } finally {
        run.disabled = false;
        $("x-stop").hidden = true;
        ctl = null;
      }
    })();
  });
}
