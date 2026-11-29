// AI の呼び出し口の差し替え口（S2）。
// Artifact 版は方式 B（ページから Claude を呼ぶ）。Web 版はページから AI を呼ばず、方式 A（依頼文のコピーと JSON の貼り付け）だけにする。
import type { ModelTier, SampleFn } from "./claude";

export type StructureOptions = { tier: ModelTier; signal: AbortSignal; onText: (text: string) => void };
export type StructureResult = { text: string; truncated: boolean; tier: string };

export interface Structurer {
  /** 画面に出す呼び出し方の名前 */
  label: string;
  run(prompt: string, options: StructureOptions): Promise<StructureResult>;
}

/** 方式 B：Artifact の sample で Claude を呼ぶ */
export function sampleStructurer(sample: SampleFn): Structurer {
  return {
    label: "Claude（方式 B）",
    run: async (prompt, { tier, signal, onText }) => {
      const res = await sample(prompt, { modelTier: tier, cache: false, signal, onText: ({ text }) => onText(text) });
      return { text: res.text, truncated: res.truncated, tier: res.modelTierApplied ?? tier };
    },
  };
}
