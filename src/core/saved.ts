import type { BusinessFlowIR } from "./ir";
import { normalizeIr } from "./normalize";

// 保存する中身（入力の文章と、最後の結果）。環境に依存しない部分（S2、要件資料 V-4・FR-10）。
// 保存先（Artifact の db か localStorage か）は src/app/ の差し替え口が受け持つ。ここは形と検証だけ。
// 読み込むときも、AI の出力と同じ normalizeIr を通す（保存した物も信用しない）。

export const SAVED_FORMAT = 1;

export type SavedResult = {
  ir: BusinessFlowIR;
  /** 結果を作ったときの文章（根拠の検証はこの文章に対して行う） */
  sourceText: string;
  /** 結果の出どころ（「手で作った例」「Claude（方式 B）」「貼り付け（方式 A）」など） */
  label: string;
  /** 答えたモデルの区分（分かるときだけ） */
  tier: string;
  /** 所要時間（秒。分かるときだけ） */
  seconds: number | null;
  /** 使った指示文の版 */
  promptVersion: string;
};

export type SavedState = {
  format: typeof SAVED_FORMAT;
  /** 入力欄の文章 */
  sourceText: string;
  result: SavedResult | null;
  /** 保存した日時（ISO 8601）。表示用 */
  savedAt: string;
};

/** 保存先へ渡す、JSON にできる形 */
export function toSaved(sourceText: string, result: SavedResult | null, savedAt: string): SavedState {
  return { format: SAVED_FORMAT, sourceText, result, savedAt };
}

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** 保存先から読んだ物を確かめて戻す。形が違う・版が違うときは null（使わずに、例から始める） */
export function parseSaved(raw: unknown): SavedState | null {
  if (!isRec(raw) || raw.format !== SAVED_FORMAT || typeof raw.sourceText !== "string") return null;
  let result: SavedResult | null = null;
  if (isRec(raw.result) && isRec(raw.result.ir)) {
    const r = raw.result;
    result = {
      ir: normalizeIr(r.ir),
      sourceText: str(r.sourceText),
      label: str(r.label),
      tier: str(r.tier),
      seconds: typeof r.seconds === "number" && Number.isFinite(r.seconds) ? r.seconds : null,
      promptVersion: str(r.promptVersion),
    };
  }
  return { format: SAVED_FORMAT, sourceText: raw.sourceText, result, savedAt: str(raw.savedAt) };
}
