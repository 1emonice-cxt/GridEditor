import { colorHex } from './colors';
import { inDocBounds, keyOf, linePoints, parseKey, rectContains, rectsIntersect } from './geometry';
import type {
  AreaAnnotation,
  AreaChange,
  CellText,
  CellTextChange,
  Command,
  GridDoc,
  Rect,
  TextColorMode,
} from './types';

/* ---------- 文字输入校验（Unicode 扩展字素簇） ---------- */

let segmenter: Intl.Segmenter | null | undefined;

export function splitGraphemes(text: string): string[] {
  const SegmenterCtor = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  if (typeof SegmenterCtor === 'function') {
    if (segmenter === undefined) {
      try {
        segmenter = new SegmenterCtor('zh', { granularity: 'grapheme' });
      } catch {
        segmenter = null;
      }
    }
    if (segmenter) {
      const out: string[] = [];
      for (const part of segmenter.segment(text)) out.push(part.segment);
      return out;
    }
  }
  return Array.from(text);
}

/** 单格印章输入校验：恰好一个可见字素簇；空白、换行、多字符与纯不可见字符均拒绝 */
export function validateStampText(
  input: string,
): { ok: true; char: string } | { ok: false; error: string } {
  if (input === '') return { ok: false, error: '请输入一个可见字符（如 ★、中、A）' };
  if (input.trim() === '') return { ok: false, error: '标注字符不能为空白或换行' };
  if (/[\r\n]/.test(input)) return { ok: false, error: '只能输入一个字符，不能包含换行' };
  const graphemes = splitGraphemes(input);
  if (graphemes.length > 1) {
    if (input.trim() !== '' && graphemes.filter((g) => g.trim() !== '').length === 1) {
      return { ok: false, error: '标注字符前后不能包含空格' };
    }
    return { ok: false, error: `只能输入一个字符（当前为 ${graphemes.length} 个）` };
  }
  const g = graphemes[0] ?? '';
  if (g.trim() === '' || /^[\p{Cc}\p{Cf}\p{Z}\s]+$/u.test(g)) {
    return { ok: false, error: '字符不可见，请输入可见字符' };
  }
  return { ok: true, char: g };
}

/**
 * 单格印章输入的最终解析：留空时自动使用默认 ★（可直接盖印），
 * 其余情况按 validateStampText 严格校验。
 */
export function resolveStampInput(
  input: string,
): { ok: true; char: string } | { ok: false; error: string } {
  if (input === '') return { ok: true, char: '★' };
  return validateStampText(input);
}

/* ---------- 标注命中与冲突 ---------- */

export type AnnotationHit = { kind: 'area'; id: string } | { kind: 'cell'; x: number; y: number };

export function sameAnnotationHit(a: AnnotationHit | null, b: AnnotationHit | null): boolean {
  if (!a || !b) return false;
  if (a.kind === 'area' && b.kind === 'area') return a.id === b.id;
  if (a.kind === 'cell' && b.kind === 'cell') return a.x === b.x && a.y === b.y;
  return false;
}

export function findAreaById(doc: GridDoc, id: string): AreaAnnotation | null {
  return doc.areas.find((a) => a.id === id) ?? null;
}

/** 单元格是否落在任一区域标注内（区域优先，用于跳过冲突格） */
export function cellInAnyArea(doc: GridDoc, x: number, y: number): boolean {
  for (const area of doc.areas) {
    if (rectContains(area, x, y)) return true;
  }
  return false;
}

/** 命中标注：区域任一格均算命中；否则检查单格标注 */
export function hitAnnotationAt(doc: GridDoc, x: number, y: number): AnnotationHit | null {
  for (const area of doc.areas) {
    if (rectContains(area, x, y)) return { kind: 'area', id: area.id };
  }
  if (doc.cellTexts.has(keyOf(x, y))) return { kind: 'cell', x, y };
  return null;
}

export type AreaConflict = { kind: 'area'; id: string } | { kind: 'cell'; x: number; y: number } | null;

/** 新区域/改区域冲突检查：与既有区域重叠或覆盖任一单格标注；编辑时排除自身 */
export function areaConflict(doc: GridDoc, rect: Rect, excludeId: string | null = null): AreaConflict {
  for (const area of doc.areas) {
    if (excludeId !== null && area.id === excludeId) continue;
    if (rectsIntersect(area, rect)) return { kind: 'area', id: area.id };
  }
  for (const key of doc.cellTexts.keys()) {
    const [x, y] = parseKey(key);
    if (rectContains(rect, x, y)) return { kind: 'cell', x, y };
  }
  return null;
}

/* ---------- 克隆与比较 ---------- */

export function cloneCellText(t: CellText): CellText {
  return { text: t.text, colorMode: t.colorMode, customColor: t.customColor };
}

export function cloneArea(a: AreaAnnotation): AreaAnnotation {
  return {
    id: a.id,
    x: a.x,
    y: a.y,
    width: a.width,
    height: a.height,
    text: a.text,
    colorMode: a.colorMode,
    customColor: a.customColor,
  };
}

export function cellTextEqual(a: CellText | null, b: CellText | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.text === b.text && a.colorMode === b.colorMode && a.customColor === b.customColor;
}

export function areaEqual(a: AreaAnnotation | null, b: AreaAnnotation | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.x === b.x &&
    a.y === b.y &&
    a.width === b.width &&
    a.height === b.height &&
    a.text === b.text &&
    a.colorMode === b.colorMode &&
    a.customColor === b.customColor
  );
}

/** 生成文档内唯一的区域标注 ID */
export function makeAreaId(doc: GridDoc): string {
  const used = new Set(doc.areas.map((a) => a.id));
  let n = 1;
  while (used.has(`area-${n}`)) n += 1;
  return `area-${n}`;
}

/* ---------- 单格连续盖印 ---------- */

/**
 * 单格标注盖印会话（始终 1×1，不继承笔刷尺寸）。
 * 经过区域标注时跳过冲突格；重复触及同一格记录最初旧值与最终值。
 */
export class StampSession {
  private readonly doc: GridDoc;
  private readonly value: CellText;
  private firstBefore = new Map<string, CellText | null>();
  private lastPoint: [number, number] | null = null;
  private ended = false;

  constructor(doc: GridDoc, value: CellText) {
    this.doc = doc;
    this.value = cloneCellText(value);
  }

  stampAt(x: number, y: number): void {
    if (!inDocBounds(this.doc, x, y)) return;
    if (cellInAnyArea(this.doc, x, y)) return;
    const key = keyOf(x, y);
    if (!this.firstBefore.has(key)) {
      const existing = this.doc.cellTexts.get(key);
      this.firstBefore.set(key, existing ? cloneCellText(existing) : null);
    }
    this.doc.cellTexts.set(key, cloneCellText(this.value));
  }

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
    for (let i = 1; i < pts.length; i += 1) this.stampAt(pts[i][0], pts[i][1]);
  }

  finish(): Command | null {
    if (this.ended) return null;
    this.ended = true;
    this.lastPoint = null;
    const changes: CellTextChange[] = [];
    for (const [key, before] of this.firstBefore) {
      const after = this.doc.cellTexts.get(key) ?? null;
      if (cellTextEqual(before, after)) continue;
      const [x, y] = parseKey(key);
      changes.push({ x, y, before, after: after ? cloneCellText(after) : null });
    }
    if (changes.length === 0) return null;
    return { type: 'cellTexts', changes };
  }
}

/* ---------- 标注命令规划 ---------- */

export function planDeleteAnnotation(doc: GridDoc, hit: AnnotationHit): Command | null {
  if (hit.kind === 'area') {
    const area = findAreaById(doc, hit.id);
    if (!area) return null;
    const change: AreaChange = { id: area.id, before: cloneArea(area), after: null };
    return { type: 'areas', changes: [change] };
  }
  const key = keyOf(hit.x, hit.y);
  const existing = doc.cellTexts.get(key);
  if (!existing) return null;
  return {
    type: 'cellTexts',
    changes: [{ x: hit.x, y: hit.y, before: cloneCellText(existing), after: null }],
  };
}

export function planAreaUpdate(doc: GridDoc, id: string, after: AreaAnnotation): Command | null {
  const before = findAreaById(doc, id);
  if (!before) return null;
  if (areaEqual(before, after)) return null;
  return { type: 'areas', changes: [{ id, before: cloneArea(before), after: cloneArea(after) }] };
}

export function planAreaCreate(after: AreaAnnotation): Command | null {
  if (!after.id || after.width <= 0 || after.height <= 0 || after.text.trim() === '') return null;
  return { type: 'areas', changes: [{ id: after.id, before: null, after: cloneArea(after) }] };
}

/* ---------- 标注文字颜色解析 ---------- */

function lum(hex: string): number {
  const h = hex.replace('#', '');
  if (h.length !== 6) return 0;
  const vals = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lin = vals.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

export function contrastRatio(a: string, b: string): number {
  const l1 = lum(a);
  const l2 = lum(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

export interface AnnotationStyleInput {
  colorMode: TextColorMode;
  customColor: string | null;
}

export interface ResolvedAnnotationColor {
  color: string;
  haloColor: string;
  contrast: number;
  needsHalo: boolean;
}

/**
 * 字体颜色解析：手动色固定；自动色在黑色/白色间选择对全部背景更易读的一种。
 * 多色背景或最小对比度不足时返回轻微描边提示。
 */
export function resolveAnnotationColor(
  style: AnnotationStyleInput,
  backgrounds: string[],
): ResolvedAnnotationColor {
  if (style.colorMode === 'custom' && style.customColor) {
    const c = style.customColor.toUpperCase();
    return { color: c, haloColor: '#FFFFFF', contrast: 21, needsHalo: false };
  }
  const bgs = backgrounds.length > 0 ? [...new Set(backgrounds.map((b) => b.toUpperCase()))] : ['#FFFFFF'];
  const candidates = ['#111111', '#FFFFFF'];
  let best = candidates[0];
  let bestMin = -1;
  let bestAvg = -1;
  for (const cand of candidates) {
    const ratios = bgs.map((bg) => contrastRatio(cand, bg));
    const min = Math.min(...ratios);
    const avg = ratios.reduce((a, b) => a + b, 0) / ratios.length;
    if (min > bestMin + 1e-9 || (Math.abs(min - bestMin) <= 1e-9 && avg > bestAvg)) {
      best = cand;
      bestMin = min;
      bestAvg = avg;
    }
  }
  const haloColor = best === '#FFFFFF' ? '#111111' : '#FFFFFF';
  return { color: best, haloColor, contrast: bestMin, needsHalo: bestMin < 4.5 || bgs.length > 1 };
}

/** 背景颜色上下文：编辑器空白格为白色；导出取决于空白格/背景设置 */
export type BackgroundContext =
  | { mode: 'editor' }
  | { mode: 'export'; showBlank: boolean; background: string };

export function blankBackgroundHex(ctx: BackgroundContext): string {
  if (ctx.mode === 'editor') return '#FFFFFF';
  if (ctx.showBlank) return '#FFFFFF';
  return ctx.background === 'transparent' ? '#FFFFFF' : ctx.background.toUpperCase();
}

export function cellBackgroundHex(
  doc: GridDoc,
  x: number,
  y: number,
  ctx: BackgroundContext,
): string {
  const cid = doc.cells.get(keyOf(x, y));
  if (cid) return colorHex(doc, cid);
  return blankBackgroundHex(ctx);
}

/** 收集区域内出现过的背景颜色（有色格颜色；若存在空白格则包含空白/整体背景） */
export function areaBackgroundHexes(
  doc: GridDoc,
  area: Rect,
  ctx: BackgroundContext,
): string[] {
  const set = new Set<string>();
  let colored = 0;
  for (const [key, colorId] of doc.cells) {
    const [x, y] = parseKey(key);
    if (!rectContains(area, x, y)) continue;
    colored += 1;
    set.add(colorHex(doc, colorId));
  }
  const total = area.width * area.height;
  if (!Number.isFinite(total) || colored < total) set.add(blankBackgroundHex(ctx));
  if (set.size === 0) set.add(blankBackgroundHex(ctx));
  return [...set];
}


