import { keyOf, linePoints } from './geometry';
import { MAX_MARKS, type Command, type GridDoc, type MarkChange } from './types';

/** 标记圆点半径相对格边长的比例（编辑与导出共用） */
export const MARK_RADIUS_RATIO = 0.32;
/** 白色描边宽度相对格边长的比例 */
export const MARK_RING_RATIO = 0.07;

/** 顶点（方格交叉点）是否落在图纸范围内：固定图纸为 (0..W, 0..H) 含两端 */
export function inVertexBounds(doc: GridDoc, x: number, y: number): boolean {
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) return false;
  if (doc.mode === 'infinite') return true;
  return x >= 0 && y >= 0 && x <= doc.width && y <= doc.height;
}

/** 取顶点上的标记颜色 ID */
export function getMark(doc: GridDoc, x: number, y: number): string | null {
  return doc.marks.get(keyOf(x, y)) ?? null;
}

/** 当前可用的标记颜色：优先使用所选颜色，否则退回调色盘第一个颜色 */
export function resolveMarkColorId(doc: GridDoc, preferred: string): string | null {
  if (doc.palette.some((c) => c.id === preferred)) return preferred;
  return doc.palette[0]?.id ?? null;
}

/** 像素/格坐标到最近交叉点（四舍五入） */
export function nearestVertex(gx: number, gy: number): [number, number] {
  return [Math.round(gx), Math.round(gy)];
}

/**
 * 连续放置标记会话：一次按下至释放为一步历史。
 * 重复经过同一交叉点记录最初旧值与最终值；超过数量上限的新增会被跳过并标记 limitReached。
 */
export class MarkSession {
  private readonly doc: GridDoc;
  private readonly colorId: string;
  private firstBefore = new Map<string, string | null>();
  private lastPoint: [number, number] | null = null;
  private ended = false;
  limitReached = false;

  constructor(doc: GridDoc, colorId: string) {
    this.doc = doc;
    this.colorId = colorId;
  }

  placeAt(x: number, y: number): void {
    if (this.ended) return;
    if (!inVertexBounds(this.doc, x, y)) return;
    const key = keyOf(x, y);
    if (!this.firstBefore.has(key)) {
      const before = this.doc.marks.get(key) ?? null;
      if (before === null && this.doc.marks.size >= MAX_MARKS) {
        this.limitReached = true;
        return;
      }
      this.firstBefore.set(key, before);
    }
    this.doc.marks.set(key, this.colorId);
  }

  strokeTo(x: number, y: number): void {
    if (this.ended) return;
    if (!this.lastPoint) {
      this.lastPoint = [x, y];
      this.placeAt(x, y);
      return;
    }
    const [lx, ly] = this.lastPoint;
    this.lastPoint = [x, y];
    if (lx === x && ly === y) return;
    const pts = linePoints(lx, ly, x, y);
    for (let i = 1; i < pts.length; i += 1) this.placeAt(pts[i][0], pts[i][1]);
  }

  finish(): Command | null {
    if (this.ended) return null;
    this.ended = true;
    this.lastPoint = null;
    const changes: MarkChange[] = [];
    for (const [key, before] of this.firstBefore) {
      const after = this.doc.marks.get(key) ?? null;
      if (before === after) continue;
      const [x, y] = key.split(',').map(Number);
      changes.push({ x, y, before, after });
    }
    if (changes.length === 0) return null;
    changes.sort((a, b) => a.y - b.y || a.x - b.x);
    return { type: 'marks', changes };
  }
}

/** 在指定交叉点放置/替换一个标记（单步命令）；与现有颜色相同或超限时返回 null */
export function planSetMark(doc: GridDoc, x: number, y: number, colorId: string): Command | null {
  if (!inVertexBounds(doc, x, y)) return null;
  if (!doc.palette.some((c) => c.id === colorId)) return null;
  const key = keyOf(x, y);
  const before = doc.marks.get(key) ?? null;
  if (before === colorId) return null;
  if (before === null && doc.marks.size >= MAX_MARKS) return null;
  return { type: 'marks', changes: [{ x, y, before, after: colorId }] };
}

/** 删除指定交叉点上的标记（单步命令） */
export function planDeleteMark(doc: GridDoc, x: number, y: number): Command | null {
  const before = doc.marks.get(keyOf(x, y));
  if (before === undefined) return null;
  return { type: 'marks', changes: [{ x, y, before, after: null }] };
}
