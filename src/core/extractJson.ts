// AI の応答の文字列から JSON を 1 つ取り出す。
// そのままの JSON → コードブロックの中身 → 最初の { から最後の } の順に試す。

export function extractJson(text: string): unknown {
  const t = text.trim();
  const tryParse = (s: string): { ok: true; value: unknown } | { ok: false } => {
    try {
      return { ok: true, value: JSON.parse(s) as unknown };
    } catch {
      return { ok: false };
    }
  };
  const whole = tryParse(t);
  if (whole.ok) return whole.value;
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) {
    const r = tryParse(fence[1]);
    if (r.ok) return r.value;
  }
  const a = t.indexOf("{");
  const b = t.lastIndexOf("}");
  if (a >= 0 && b > a) {
    const r = tryParse(t.slice(a, b + 1));
    if (r.ok) return r.value;
  }
  throw new Error("応答から JSON を読み取れませんでした。");
}
