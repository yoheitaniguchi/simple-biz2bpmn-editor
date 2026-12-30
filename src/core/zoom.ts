// 図の拡大・縮小の倍率の計算（Issue #30）。実際に図を動かすのは画面側（bpmn-js の canvas.zoom）。

/** 倍率の下限と上限。bpmn-js のホイール操作（diagram-js の ZoomScroll の RANGE）と同じ値にする */
export const ZOOM_MIN = 0.2;
export const ZOOM_MAX = 4;

/** ボタン 1 回の刻み（約 1.35 倍）。diagram-js の ZoomScroll と同じく、下限から上限までを等比で 10 段に分ける */
export const ZOOM_STEP = (ZOOM_MAX / ZOOM_MIN) ** (1 / 10);

export type ZoomDirection = "in" | "out";

/**
 * ボタンを 1 回押した後の倍率。それ以上動かせないときは null。
 * 大きな図の「全体を表示」は下限より小さくなることがある。そこで「−」を押しても、下限へ戻して拡大してしまわないようにする
 */
export function nextZoom(current: number, direction: ZoomDirection): number | null {
  if (direction === "in") return current >= ZOOM_MAX ? null : Math.min(ZOOM_MAX, current * ZOOM_STEP);
  return current <= ZOOM_MIN ? null : Math.max(ZOOM_MIN, current / ZOOM_STEP);
}

/** 画面に出す倍率（例：135%） */
export const zoomText = (scale: number): string => `${Math.round(scale * 100)}%`;
