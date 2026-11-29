import { describe, expect, it } from "vitest";
import { sampleStructurer } from "./ai";
import type { SampleFn } from "./claude";

describe("AI の呼び出し口：方式 B（sample）", () => {
  it("区分を渡し、毎回呼び直し（cache: false）、答えたモデルの区分を返す", async () => {
    const calls: unknown[] = [];
    const sample: SampleFn = async (input, options) => {
      calls.push({ input, tier: options?.modelTier, cache: options?.cache });
      options?.onText?.({ text: "{}", delta: "{}" });
      return { text: "{}", truncated: false, modelTierApplied: "quick" };
    };
    const seen: string[] = [];
    const r = await sampleStructurer(sample).run("依頼文", { tier: "default", signal: new AbortController().signal, onText: (t) => seen.push(t) });
    expect(calls).toEqual([{ input: "依頼文", tier: "default", cache: false }]);
    expect(seen).toEqual(["{}"]);
    expect(r).toEqual({ text: "{}", truncated: false, tier: "quick" });
  });
  it("答えたモデルの区分が分からないときは、頼んだ区分を返す", async () => {
    const sample: SampleFn = async () => ({ text: "x", truncated: true });
    const r = await sampleStructurer(sample).run("p", { tier: "complex", signal: new AbortController().signal, onText: () => {} });
    expect(r.tier).toBe("complex");
  });
});
