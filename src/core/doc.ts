import { nextPresetPalette } from './colors';
import { keyOf, parseKey, rectContains } from './geometry';
import type {
  CanvasMode,
  CellText,
  ExportArea,
  ExportSettings,
  GridDoc,
  LegendEntry,
  PaletteColor,
  Rect,
} from './types';

export function defaultExportSettings(areaMode: 'full' | 'bounds' = 'full'): ExportSettings {
  return {
    title: '',
    description: '',
    signature: '',
    area: { mode: areaMode },
    cellSize: 18,
    gap: 3,
    radius: 4,
    showBorder: true,
    showBlank: true,
    background: '#FAFAF2',
    showLegend: true,
    showCounts: false,
    // 默认图左文右的横向版式，避免纵向堆叠把图片拉得过长
    layout: 'horizontal',
    // 默认 2× 清晰度重绘，放大查看时文字与线条更锐利
    scale: 2,
  };
}

function legendFromPalette(palette: PaletteColor[]): LegendEntry[] {
  return palette.map((c) => ({
    colorId: c.id,
    label: '',
    visible: true,
    markLabel: '',
    markVisible: true,
  }));
}

/** 创建新工程：完整 16 色预设 + 每色一条空说明图例 */
export function createDoc(mode: CanvasMode, width = 0, height = 0): GridDoc {
  const palette = nextPresetPalette();
  return {
    mode,
    width: mode === 'fixed' ? width : 0,
    height: mode === 'fixed' ? height : 0,
    palette,
    cells: new Map<string, string>(),
    cellTexts: new Map<string, CellText>(),
    areas: [],
    marks: new Map<string, string>(),
    legend: legendFromPalette(palette),
    // 无限图纸默认自动裁剪有色格外接矩形；固定图纸默认完整图纸
    export: defaultExportSettings(mode === 'infinite' ? 'bounds' : 'full'),
  };
}

/** 深拷贝文档（用于保存基准或测试；cells 逐个复制） */
export function cloneDoc(doc: GridDoc): GridDoc {
  return {
    mode: doc.mode,
    width: doc.width,
    height: doc.height,
    palette: doc.palette.map((c) => ({ ...c })),
    cells: new Map(doc.cells),
    cellTexts: new Map([...doc.cellTexts].map(([k, v]) => [k, { ...v }])),
    areas: doc.areas.map((a) => ({ ...a })),
    marks: new Map(doc.marks),
    legend: doc.legend.map((l) => ({ ...l })),
    export: { ...doc.export, area: { ...doc.export.area } },
  };
}

export function getCell(doc: GridDoc, x: number, y: number): string | null {
  return doc.cells.get(keyOf(x, y)) ?? null;
}

export function setCell(doc: GridDoc, x: number, y: number, colorId: string | null): void {
  const key = keyOf(x, y);
  if (colorId === null) doc.cells.delete(key);
  else doc.cells.set(key, colorId);
}

export function coloredCount(doc: GridDoc): number {
  return doc.cells.size;
}

/** 所有有色格的最小外接矩形；空图返回 null */
export function computeBounds(doc: GridDoc): Rect | null {
  if (doc.cells.size === 0) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const key of doc.cells.keys()) {
    const [x, y] = parseKey(key);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/**
 * 导出自动裁剪使用的内容外接矩形：有色格、单格标注、完整区域矩形三者的并集。
 * 没有任何内容时返回 null。
 */
export function computeContentBounds(doc: GridDoc): Rect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  const include = (x0: number, y0: number, x1: number, y1: number): void => {
    if (x0 < minX) minX = x0;
    if (y0 < minY) minY = y0;
    if (x1 > maxX) maxX = x1;
    if (y1 > maxY) maxY = y1;
  };
  for (const key of doc.cells.keys()) {
    const [x, y] = parseKey(key);
    include(x, y, x, y);
  }
  for (const key of doc.cellTexts.keys()) {
    const [x, y] = parseKey(key);
    include(x, y, x, y);
  }
  for (const area of doc.areas) {
    include(area.x, area.y, area.x + area.width - 1, area.y + area.height - 1);
  }
  // 标记位于交叉点：其圆形约覆盖相邻 4 格，因此把周围格纳入外接矩形
  for (const key of doc.marks.keys()) {
    const [vx, vy] = parseKey(key);
    let x0 = vx - 1;
    let y0 = vy - 1;
    let x1 = vx;
    let y1 = vy;
    if (doc.mode === 'fixed') {
      x0 = Math.max(0, x0);
      y0 = Math.max(0, y0);
      x1 = Math.min(doc.width - 1, x1);
      y1 = Math.min(doc.height - 1, y1);
      if (x0 > x1 || y0 > y1) continue;
    }
    include(x0, y0, x1, y1);
  }
  if (minX === Infinity) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/** 统计某一范围内各颜色使用数量（只有实际出现的颜色才有键） */
export function countColorsInRange(doc: GridDoc, range: Rect): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [key, colorId] of doc.cells) {
    const [x, y] = parseKey(key);
    if (rectContains(range, x, y)) counts.set(colorId, (counts.get(colorId) ?? 0) + 1);
  }
  return counts;
}

/**
 * 统计导出范围内各颜色标记数量：顶点包含范围的边界顶点（与导出时实际绘制的边界圆点一致）。
 */
export function countMarkColorsInRange(doc: GridDoc, range: Rect): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [key, colorId] of doc.marks) {
    const [vx, vy] = parseKey(key);
    if (vx < range.x || vy < range.y) continue;
    if (vx > range.x + range.width || vy > range.y + range.height) continue;
    counts.set(colorId, (counts.get(colorId) ?? 0) + 1);
  }
  return counts;
}

/** 统计给定范围内（或全图）的匹配数量，用于颜色替换预览 */
export function countColorInRange(doc: GridDoc, colorId: string, range: Rect | null): number {
  let n = 0;
  for (const [key, value] of doc.cells) {
    if (value !== colorId) continue;
    if (range) {
      const [x, y] = parseKey(key);
      if (!rectContains(range, x, y)) continue;
    }
    n += 1;
  }
  return n;
}

/** 全图某颜色使用数量 */
export function countColor(doc: GridDoc, colorId: string): number {
  return countColorInRange(doc, colorId, null);
}

/** 文档中实际出现过的颜色 ID（按调色盘顺序，便于选择源色） */
export function usedColorIds(doc: GridDoc): string[] {
  const used = new Set(doc.cells.values());
  return doc.palette.filter((c) => used.has(c.id)).map((c) => c.id);
}

/** 确保每个调色盘颜色都有一条图例（用于导入数据归一化） */
export function ensureLegendEntries(palette: PaletteColor[], legend: LegendEntry[]): LegendEntry[] {
  const out: LegendEntry[] = legend.map((l) => ({
    colorId: l.colorId,
    label: l.label,
    visible: l.visible,
    markLabel: l.markLabel ?? '',
    markVisible: l.markVisible ?? true,
  }));
  for (const c of palette) {
    if (!out.some((l) => l.colorId === c.id)) {
      out.push({ colorId: c.id, label: '', visible: true, markLabel: '', markVisible: true });
    }
  }
  return out;
}

/** 自定义范围在无限模式也须为有效整数矩形 */
export function isValidRect(rect: Rect): boolean {
  return (
    Number.isSafeInteger(rect.x) &&
    Number.isSafeInteger(rect.y) &&
    Number.isSafeInteger(rect.width) &&
    Number.isSafeInteger(rect.height) &&
    rect.width > 0 &&
    rect.height > 0
  );
}

/** 根据导出范围设置解析实际导出矩形；无法解析时返回 null（例如空图自动裁剪） */
export function resolveGeneralArea(doc: GridDoc, area: ExportArea): Rect | null {
  if (area.mode === 'full') {
    if (doc.mode !== 'fixed') return null;
    return { x: 0, y: 0, width: doc.width, height: doc.height };
  }
  if (area.mode === 'bounds') {
    return computeContentBounds(doc);
  }
  if (!isValidRect(area)) return null;
  return { x: area.x, y: area.y, width: area.width, height: area.height };
}

/** 将矩形与固定图纸求交；无限模式原样返回 */
export function intersectWithDoc(doc: GridDoc, rect: Rect): Rect {
  if (doc.mode === 'infinite') return rect;
  return {
    x: Math.max(0, rect.x),
    y: Math.max(0, rect.y),
    width: Math.max(0, Math.min(doc.width, rect.x + rect.width) - Math.max(0, rect.x)),
    height: Math.max(0, Math.min(doc.height, rect.y + rect.height) - Math.max(0, rect.y)),
  };
}
