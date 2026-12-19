import { brushCells, inDocBounds, keyOf, linePoints, parseKey } from './geometry';
import type { CellChange, Command, GridDoc } from './types';

/**
 * 一次按下到释放的笔画会话。
 * 逐格实时写入文档，同时记录每格“第一次被触及前”的旧值，
 * 重复经过同一格时保留最初旧值；结束时生成一条 cells 命令。
 */
export class StrokeSession {
  private readonly doc: GridDoc;
  private readonly size: number;
  private readonly value: string | null;
  private firstBefore = new Map<string, string | null>();
  private lastPoint: [number, number] | null = null;
  private touchedAny = false;
  private ended = false;

  constructor(doc: GridDoc, size: number, value: string | null) {
    this.doc = doc;
    this.size = size;
    this.value = value;
  }

  get active(): boolean {
    return this.touchedAny && !this.ended;
  }

  /** 在指定格落笔（盖一次笔刷），自动裁掉固定图纸边界外的部分 */
  stampAt(x: number, y: number): void {
    this.touchedAny = true;
    for (const [cx, cy] of brushCells(x, y, this.size)) {
      if (!inDocBounds(this.doc, cx, cy)) continue;
      const key = keyOf(cx, cy);
      if (!this.firstBefore.has(key)) {
        this.firstBefore.set(key, this.doc.cells.get(key) ?? null);
      }
      if (this.value === null) this.doc.cells.delete(key);
      else this.doc.cells.set(key, this.value);
    }
  }

  /** 从上一采样点补齐整数线段路径后落笔 */
  strokeTo(x: number, y: number): void {
    if (this.ended) return;
    if (!this.lastPoint) {
      this.lastPoint = [x, y];
      this.stampAt(x, y);
      return;
    }
    const [lx, ly] = this.lastPoint;
    this.lastPoint = [x, y];
    if (lx === x && ly === y) return;
    const pts = linePoints(lx, ly, x, y);
    for (let i = 1; i < pts.length; i += 1) {
      this.stampAt(pts[i][0], pts[i][1]);
    }
  }

  /** 结束笔画，返回有实际变化的 cells 命令；无变化返回 null */
  finish(): Command | null {
    if (this.ended) return null;
    this.ended = true;
    this.lastPoint = null;
    const changes: CellChange[] = [];
    for (const [key, before] of this.firstBefore) {
      const after = this.doc.cells.get(key) ?? null;
      if (before === after) continue;
      const [x, y] = parseKey(key);
      changes.push({ x, y, before, after });
    }
    if (changes.length === 0) return null;
    return { type: 'cells', changes };
  }
}
