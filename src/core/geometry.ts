import type { GridDoc, Rect } from './types';

export function keyOf(x: number, y: number): string {
  return `${x},${y}`;
}

export function parseKey(key: string): [number, number] {
  const idx = key.indexOf(',');
  return [Number(key.slice(0, idx)), Number(key.slice(idx + 1))];
}

export function clamp(n: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, n));
}

/** 坐标是否位于图纸内：固定模式限制在 0..width-1 / 0..height-1，无限模式任意安全整数 */
export function inDocBounds(doc: GridDoc, x: number, y: number): boolean {
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return false;
  if (doc.mode === 'infinite') return true;
  return x >= 0 && y >= 0 && x < doc.width && y < doc.height;
}

export interface BrushSpec {
  /** 1 | 2 | 3 */
  size: number;
  /** 实际落笔颜色；null 表示橡皮擦 */
  value: string | null;
}

/**
 * 计算笔刷覆盖的格子（未做图纸边界裁剪）。
 * 1×1 命中指针所在格；2×2 以该格为左上角；3×3 以该格为中心。
 */
export function brushCells(x: number, y: number, size: number): Array<[number, number]> {
  if (size <= 1) return [[x, y]];
  if (size === 2) {
    return [
      [x, y],
      [x + 1, y],
      [x, y + 1],
      [x + 1, y + 1],
    ];
  }
  const out: Array<[number, number]> = [];
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      out.push([x + dx, y + dy]);
    }
  }
  return out;
}

/** Bresenham 整数线段：返回包含起止点的全部网格坐标 */
export function linePoints(x0: number, y0: number, x1: number, y1: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  // 防御异常距离（坐标均为安全整数时步数有限）
  for (let guard = 0; guard <= dx + dy + 1; guard += 1) {
    pts.push([x, y]);
    if (x === x1 && y === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x += sx;
    }
    if (e2 < dx) {
      err += dx;
      y += sy;
    }
  }
  return pts;
}

/** 规范化矩形（支持反向拖动）：包含起止格，宽高至少为 1 */
export function normalizeRect(ax: number, ay: number, bx: number, by: number): Rect {
  const x = Math.min(ax, bx);
  const y = Math.min(ay, by);
  return {
    x,
    y,
    width: Math.abs(bx - ax) + 1,
    height: Math.abs(by - ay) + 1,
  };
}

/** 把矩形裁剪到固定图纸边界内；无限模式直接返回；完全越界返回 null */
export function clampRectToDoc(doc: GridDoc, rect: Rect): Rect | null {
  if (doc.mode === 'infinite') return { ...rect };
  const x0 = Math.max(0, rect.x);
  const y0 = Math.max(0, rect.y);
  const x1 = Math.min(doc.width, rect.x + rect.width);
  const y1 = Math.min(doc.height, rect.y + rect.height);
  if (x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export function clampPointToDoc(doc: GridDoc, x: number, y: number): [number, number] {
  if (doc.mode === 'infinite') return [x, y];
  return [clamp(x, 0, doc.width - 1), clamp(y, 0, doc.height - 1)];
}

export function rectContains(rect: Rect, x: number, y: number): boolean {
  return x >= rect.x && y >= rect.y && x < rect.x + rect.width && y < rect.y + rect.height;
}

export function rectsEqual(a: Rect | null, b: Rect | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
