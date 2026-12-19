import {
  clampRectToDoc,
  keyOf,
  parseKey,
  rectContains,
} from './geometry';
import { coloredInRect } from './history';
import {
  MAX_BATCH_CELLS,
  MAX_CELLS,
  MAX_CANVAS_AREA,
  MAX_CANVAS_DIM,
  type CellChange,
  type Command,
  type ExportArea,
  type GridDoc,
  type LegendChange,
  type Rect,
} from './types';

export { StrokeSession } from './stroke';

export interface OpOk {
  ok: true;
  /** 无实际变化时为 null，不写历史 */
  command: Command | null;
}

export interface OpErr {
  ok: false;
  error: string;
}

export type OpResult = OpOk | OpErr;

/** 填充选区：全部选中格覆盖为 colorId */
export function planFillRect(doc: GridDoc, rect: Rect, colorId: string): OpResult {
  const clipped = clampRectToDoc(doc, rect);
  if (!clipped) return { ok: false, error: '选区超出图纸范围' };
  const area = clipped.width * clipped.height;
  if (!Number.isSafeInteger(area) || area > MAX_BATCH_CELLS) {
    return { ok: false, error: `选区过大（超过 ${MAX_BATCH_CELLS.toLocaleString()} 格），请缩小选区` };
  }
  const existingColoredInRect = coloredInRect(doc, clipped);
  const blanksToFill = area - existingColoredInRect;
  if (doc.cells.size + blanksToFill > MAX_CELLS) {
    return { ok: false, error: `有色格总数将超过上限 ${MAX_CELLS.toLocaleString()}` };
  }
  if (!doc.palette.some((c) => c.id === colorId)) {
    return { ok: false, error: '所选颜色不存在' };
  }
  const changes: CellChange[] = [];
  for (let y = clipped.y; y < clipped.y + clipped.height; y += 1) {
    for (let x = clipped.x; x < clipped.x + clipped.width; x += 1) {
      const before = doc.cells.get(keyOf(x, y)) ?? null;
      if (before === colorId) continue;
      changes.push({ x, y, before, after: colorId });
    }
  }
  if (changes.length === 0) return { ok: true, command: null };
  return { ok: true, command: { type: 'cells', changes } };
}

/** 清空选区：擦除范围内所有有色格 */
export function planClearRect(doc: GridDoc, rect: Rect): OpResult {
  const clipped = clampRectToDoc(doc, rect);
  if (!clipped) return { ok: false, error: '选区超出图纸范围' };
  const changes: CellChange[] = [];
  for (const [key, colorId] of doc.cells) {
    const [x, y] = parseKey(key);
    if (!rectContains(clipped, x, y)) continue;
    changes.push({ x, y, before: colorId, after: null });
  }
  if (changes.length === 0) return { ok: true, command: null };
  return { ok: true, command: { type: 'cells', changes } };
}

/** 在范围内执行颜色替换（含图例说明继承规则） */
export function planReplaceColor(
  doc: GridDoc,
  range: Rect,
  sourceId: string,
  targetId: string,
): OpResult {
  if (sourceId === targetId) return { ok: false, error: '源色与目标色相同' };
  const source = doc.palette.find((c) => c.id === sourceId);
  const target = doc.palette.find((c) => c.id === targetId);
  if (!source || !target) return { ok: false, error: '颜色不存在' };
  const changes: CellChange[] = [];
  for (const [key, colorId] of doc.cells) {
    if (colorId !== sourceId) continue;
    const [x, y] = parseKey(key);
    if (!rectContains(range, x, y)) continue;
    changes.push({ x, y, before: sourceId, after: targetId });
  }
  if (changes.length === 0) return { ok: false, error: '所选范围内没有该颜色的格子' };

  const commands: Command[] = [{ type: 'cells', changes }];

  // 源色在全图消失且目标色没有说明时，复制源色说明给目标色
  const sourceTotalBefore = countColorTotal(doc, sourceId);
  const sourceRemaining = sourceTotalBefore - changes.length;
  if (sourceRemaining === 0) {
    const sourceLegend = doc.legend.find((l) => l.colorId === sourceId);
    const targetLegend = doc.legend.find((l) => l.colorId === targetId);
    if (
      sourceLegend &&
      targetLegend &&
      sourceLegend.label.trim() !== '' &&
      targetLegend.label.trim() === ''
    ) {
      const change: LegendChange = {
        colorId: targetId,
        before: targetLegend.label,
        after: sourceLegend.label,
        lenient: true,
      };
      commands.push({ type: 'legend', changes: [change] });
    }
  }
  return { ok: true, command: commands.length === 1 ? commands[0] : { type: 'composite', commands } };
}

function countColorTotal(doc: GridDoc, colorId: string): number {
  let n = 0;
  for (const value of doc.cells.values()) if (value === colorId) n += 1;
  return n;
}

export interface ExtendDeltas {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface ExtendPreview {
  newWidth: number;
  newHeight: number;
}

export function validateExtend(
  doc: GridDoc,
  deltas: ExtendDeltas,
): { ok: true; preview: ExtendPreview } | OpErr {
  if (doc.mode !== 'fixed') return { ok: false, error: '仅固定图纸支持扩展' };
  const keys: Array<keyof ExtendDeltas> = ['top', 'right', 'bottom', 'left'];
  for (const k of keys) {
    const v = deltas[k];
    if (!Number.isInteger(v) || v < 0) return { ok: false, error: '扩展量必须为非负整数' };
    if (v > MAX_CANVAS_DIM) return { ok: false, error: `单方向扩展量不能超过 ${MAX_CANVAS_DIM}` };
  }
  const sum = deltas.top + deltas.right + deltas.bottom + deltas.left;
  if (sum <= 0) return { ok: false, error: '至少一个方向的扩展量必须大于 0' };
  const newWidth = doc.width + deltas.left + deltas.right;
  const newHeight = doc.height + deltas.top + deltas.bottom;
  if (!Number.isSafeInteger(newWidth) || !Number.isSafeInteger(newHeight)) {
    return { ok: false, error: '尺寸超出安全整数范围' };
  }
  if (newWidth > MAX_CANVAS_DIM || newHeight > MAX_CANVAS_DIM) {
    return { ok: false, error: `新尺寸不能超过 ${MAX_CANVAS_DIM} 格` };
  }
  if (newWidth * newHeight > MAX_CANVAS_AREA) {
    return { ok: false, error: '新图纸总格数超过上限' };
  }
  return { ok: true, preview: { newWidth, newHeight } };
}

/**
 * 规划扩展操作：原图整体右移 left、下移 top；自定义导出范围和选区同步移动。
 * 返回待执行命令（由 applyCommand 在文档上应用与撤销）。
 */
export function planExtend(
  doc: GridDoc,
  selection: Rect | null,
  deltas: ExtendDeltas,
): OpResult {
  const check = validateExtend(doc, deltas);
  if (!check.ok) return check;
  const dx = deltas.left;
  const dy = deltas.top;
  const beforeArea: ExportArea = { ...doc.export.area };
  let afterArea: ExportArea = { ...doc.export.area };
  if (doc.export.area.mode === 'custom') {
    afterArea = {
      mode: 'custom',
      x: doc.export.area.x + dx,
      y: doc.export.area.y + dy,
      width: doc.export.area.width,
      height: doc.export.area.height,
    };
  }
  const afterSelection = selection ? { ...selection, x: selection.x + dx, y: selection.y + dy } : null;
  return {
    ok: true,
    command: {
      type: 'extend',
      dx,
      dy,
      oldWidth: doc.width,
      oldHeight: doc.height,
      newWidth: check.preview.newWidth,
      newHeight: check.preview.newHeight,
      beforeArea,
      afterArea,
      beforeSelection: selection ? { ...selection } : null,
      afterSelection,
    },
  };
}
