import { layoutAreaText } from './annotationText';
import { computeContentBounds, countColorsInRange, countMarkColorsInRange, isValidRect, intersectWithDoc } from './doc';
import { parseKey, rectsIntersect } from './geometry';
import {
  MAX_EXPORT_PIXELS,
  MAX_EXPORT_SIDE,
  type ExportSettings,
  type GridDoc,
  type Rect,
} from './types';

export const FONT_STACK =
  '"Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Source Han Sans SC", "Segoe UI", sans-serif';

export const EXPORT_FONTS = {
  title: `700 42px ${FONT_STACK}`,
  description: `400 20px ${FONT_STACK}`,
  legend: `400 20px ${FONT_STACK}`,
  count: `400 18px ${FONT_STACK}`,
  signature: `400 22px ${FONT_STACK}`,
} as const;

export const EXPORT_COLORS = {
  title: '#243B35',
  description: '#5B6B66',
  legend: '#243B35',
  count: '#66756F',
  signature: '#5B6B66',
  cellBorder: '#C9D2CE',
  blankFill: '#FFFFFF',
  areaOutline: '#243B35',
} as const;

export const EXPORT_METRICS = {
  paddingX: 48,
  paddingY: 40,
  titleLineHeight: 52,
  descLineHeight: 30,
  legendLineHeight: 28,
  legendRowGap: 10,
  /** 颜色图例与标记图例两组之间的间距 */
  markLegendGap: 14,
  swatchSize: 22,
  swatchGap: 14,
  countGap: 16,
  titleDescGap: 8,
  gridGap: 28,
  legendGap: 26,
  signatureGap: 34,
  signatureLineHeight: 32,
  minContentWidth: 320,
  /** 横向（图左文右）版式：右侧文字列的换行宽度 */
  sideTextMaxWidth: 320,
  /** 横向版式：标题与注释之间 */
  sideTextGap: 8,
  /** 横向版式：文字块/图例/署名之间 */
  sideBlockGap: 24,
} as const;

export interface TextMeasurer {
  measure(text: string, font: string): number;
}

/** 把文本按宽度折行：支持中英文、数字、常用符号、显式换行；CJK 按字断行，拉丁按词断行 */
export function wrapText(
  text: string,
  font: string,
  maxWidth: number,
  measurer: TextMeasurer,
): string[] {
  const measure = (s: string): number => measurer.measure(s, font);
  const out: string[] = [];
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n');
  const tokensRe =
    /[\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]|[^\S\n]+|[^\s\u2E80-\u9FFF\uF900-\uFAFF\uFF00-\uFFEF]+/g;

  for (const para of paragraphs) {
    if (para === '') {
      out.push('');
      continue;
    }
    const tokens = para.match(tokensRe) ?? [];
    let current = '';
    const flush = (): void => {
      out.push(current.replace(/\s+$/, ''));
      current = '';
    };
    for (const tok of tokens) {
      if (/^[^\S\n]+$/.test(tok)) {
        if (current === '') continue;
        if (measure(current + tok) <= maxWidth) current += tok;
        else flush();
        continue;
      }
      if (measure(current + tok) <= maxWidth) {
        current += tok;
        continue;
      }
      if (measure(tok) > maxWidth) {
        if (current !== '') flush();
        let part = '';
        for (const ch of tok) {
          if (part !== '' && measure(part + ch) > maxWidth) {
            out.push(part);
            part = '';
          }
          part += ch;
        }
        current = part;
        continue;
      }
      flush();
      current = tok;
    }
    flush();
  }
  return out;
}

export type RangeResult = { ok: true; range: Rect } | { ok: false; message: string };

/** 根据导出范围设置解析实际导出矩形，并给出中文原因 */
export function resolveExportRange(doc: GridDoc, settings: ExportSettings): RangeResult {
  const area = settings.area;
  if (area.mode === 'full') {
    if (doc.mode !== 'fixed') {
      return { ok: false, message: '无限图纸不支持完整图纸范围，请选择有色格外接矩形或自定义范围' };
    }
    return { ok: true, range: { x: 0, y: 0, width: doc.width, height: doc.height } };
  }
  if (area.mode === 'bounds') {
    const bounds = computeContentBounds(doc);
    if (!bounds) {
      return {
        ok: false,
        message: '当前图纸没有可导出的内容（有色格或标注），自动裁剪范围为空，请先绘制/添加标注或选择明确的导出范围',
      };
    }
    return { ok: true, range: bounds };
  }
  if (!isValidRect(area)) {
    return { ok: false, message: '自定义导出范围无效' };
  }
  let range: Rect = { x: area.x, y: area.y, width: area.width, height: area.height };
  if (doc.mode === 'fixed') {
    range = intersectWithDoc(doc, range);
    if (range.width <= 0 || range.height <= 0) {
      return { ok: false, message: '自定义导出范围超出图纸' };
    }
  }
  return { ok: true, range };
}

export interface SceneLine {
  text: string;
  x: number;
  y: number;
}

export interface SceneTextBlock {
  kind: 'title' | 'description' | 'signature';
  font: string;
  color: string;
  lineHeight: number;
  /** 文本对齐：纵向版式居中；横向版式右列左对齐 */
  align: 'center' | 'left';
  lines: SceneLine[];
}

export interface SceneLegendRow {
  swatch: { x: number; y: number; size: number; hex: string };
  labelLines: SceneLine[];
  count: { text: string; x: number; y: number } | null;
  /** 标记图例使用实心圆点色块；普通颜色图例为圆角方块 */
  circle?: boolean;
}

export interface SceneGrid {
  x: number;
  y: number;
  width: number;
  height: number;
  cols: number;
  rows: number;
  cellSize: number;
  gap: number;
  radius: number;
  showBorder: boolean;
  showBlank: boolean;
}

export interface ExportScene {
  width: number;
  height: number;
  background: string;
  range: Rect;
  grid: SceneGrid;
  blocks: SceneTextBlock[];
  legend: { x: number; y: number; rows: SceneLegendRow[] } | null;
  /** 标记图例（交叉点圆点）：仅当范围内存在已填写说明且显示的文字标记时非空 */
  markLegend: { x: number; y: number; rows: SceneLegendRow[] } | null;
  usedCounts: Map<string, number>;
}

export type LayoutResult =
  | { ok: true; scene: ExportScene }
  | { ok: false; code: 'range' | 'too-large' | 'annotation'; message: string };

/** 计算网格区域宽高：列数 × 格边长 + (列数 − 1) × 间距 */
export function gridPixelSize(cols: number, rows: number, cellSize: number, gap: number): { width: number; height: number } {
  return {
    width: cols * cellSize + Math.max(0, cols - 1) * gap,
    height: rows * cellSize + Math.max(0, rows - 1) * gap,
  };
}

interface PendingBlock {
  kind: 'title' | 'description' | 'signature';
  font: string;
  color: string;
  lineHeight: number;
  lines: string[];
  width: number;
  height: number;
}

interface PendingRow {
  hex: string;
  labelLines: string[];
  countText: string | null;
  countWidth: number;
  width: number;
  height: number;
}

/**
 * 导出布局：只做几何与文本测量，不分配位图。
 * 预览与正式导出共用此布局结果。
 */
export function layoutExport(doc: GridDoc, settings: ExportSettings, measurer: TextMeasurer): LayoutResult {
  const rr = resolveExportRange(doc, settings);
  if (!rr.ok) return { ok: false, code: 'range', message: rr.message };
  const range = rr.range;
  const M = EXPORT_METRICS;
  const { cellSize, gap, radius, showBorder, showBlank } = settings;
  // 区域标注文字必须可在其完整逻辑区域内排下（自定义范围只裁切，不重新排版）
  for (const area of doc.areas) {
    if (!rectsIntersect(area, range)) continue;
    const lay = layoutAreaText(area.text, area.width, area.height, measurer);
    if (!lay.ok) {
      const preview = area.text.replace(/\s+/g, ' ').slice(0, 12);
      return {
        ok: false,
        code: 'annotation',
        message: `区域标注「${preview}${area.text.length > 12 ? '…' : ''}」${lay.message}`,
      };
    }
  }
  const gridSize = gridPixelSize(range.width, range.height, cellSize, gap);
  if (!Number.isFinite(gridSize.width) || !Number.isFinite(gridSize.height)) {
    return { ok: false, code: 'too-large', message: '导出范围过大，无法计算尺寸' };
  }
  const scale = settings.scale;
  const horizontal = settings.layout === 'horizontal';
  // 文字换行宽度：纵向版式为网格宽度（至少 320）；横向版式为右侧文字列宽度
  const wrapWidth = horizontal ? M.sideTextMaxWidth : Math.max(gridSize.width, M.minContentWidth);

  const makeBlock = (
    kind: PendingBlock['kind'],
    text: string,
    font: string,
    color: string,
    lineHeight: number,
  ): PendingBlock | null => {
    if (text.trim() === '') return null;
    const lines = wrapText(text, font, wrapWidth, measurer);
    const widths = lines.map((l) => measurer.measure(l, font));
    const width = widths.length > 0 ? Math.ceil(Math.max(...widths)) : 0;
    return { kind, font, color, lineHeight, lines, width, height: lines.length * lineHeight };
  };

  const titleBlock = makeBlock('title', settings.title, EXPORT_FONTS.title, EXPORT_COLORS.title, M.titleLineHeight);
  const descBlock = makeBlock(
    'description',
    settings.description,
    EXPORT_FONTS.description,
    EXPORT_COLORS.description,
    M.descLineHeight,
  );
  const sigBlock = makeBlock(
    'signature',
    settings.signature,
    EXPORT_FONTS.signature,
    EXPORT_COLORS.signature,
    M.signatureLineHeight,
  );

  const usedCounts = countColorsInRange(doc, range);
  const pendingRows: PendingRow[] = [];
  if (settings.showLegend) {
    for (const entry of doc.legend) {
      if (!entry.visible) continue;
      if (entry.label.trim() === '') continue;
      const count = usedCounts.get(entry.colorId);
      if (count === undefined) continue;
      const color = doc.palette.find((c) => c.id === entry.colorId);
      if (!color) continue;
      const countText = settings.showCounts ? `× ${count}` : null;
      const countWidth = countText ? Math.ceil(measurer.measure(countText, EXPORT_FONTS.count)) : 0;
      const reserve = countText ? M.countGap + countWidth : 0;
      const labelMax = Math.max(80, wrapWidth - M.swatchSize - M.swatchGap - reserve);
      const labelLines = wrapText(entry.label, EXPORT_FONTS.legend, labelMax, measurer);
      const labelWidths = labelLines.map((l) => measurer.measure(l, EXPORT_FONTS.legend));
      const maxLabelWidth = labelWidths.length > 0 ? Math.ceil(Math.max(...labelWidths)) : 0;
      const width = M.swatchSize + M.swatchGap + maxLabelWidth + reserve;
      const height = Math.max(M.swatchSize, labelLines.length * M.legendLineHeight);
      pendingRows.push({ hex: color.hex, labelLines, countText, countWidth, width, height });
    }
  }
  const legendWidth = pendingRows.reduce((m, r) => Math.max(m, r.width), 0);
  const legendHeight = pendingRows.length
    ? pendingRows.reduce((s, r) => s + r.height, 0) + (pendingRows.length - 1) * M.legendRowGap
    : 0;

  // 标记图例：与颜色图例同一套过滤规则（显示开关、非空说明、范围内实际使用），顺序沿用图例顺序
  const markCounts = countMarkColorsInRange(doc, range);
  const pendingMarkRows: PendingRow[] = [];
  if (settings.showLegend) {
    for (const entry of doc.legend) {
      if (!entry.markVisible) continue;
      if ((entry.markLabel ?? '').trim() === '') continue;
      const count = markCounts.get(entry.colorId);
      if (count === undefined) continue;
      const color = doc.palette.find((c) => c.id === entry.colorId);
      if (!color) continue;
      const countText = settings.showCounts ? `× ${count}` : null;
      const countWidth = countText ? Math.ceil(measurer.measure(countText, EXPORT_FONTS.count)) : 0;
      const reserve = countText ? M.countGap + countWidth : 0;
      const labelMax = Math.max(80, wrapWidth - M.swatchSize - M.swatchGap - reserve);
      const labelLines = wrapText(entry.markLabel, EXPORT_FONTS.legend, labelMax, measurer);
      const labelWidths = labelLines.map((l) => measurer.measure(l, EXPORT_FONTS.legend));
      const maxLabelWidth = labelWidths.length > 0 ? Math.ceil(Math.max(...labelWidths)) : 0;
      const width = M.swatchSize + M.swatchGap + maxLabelWidth + reserve;
      const height = Math.max(M.swatchSize, labelLines.length * M.legendLineHeight);
      pendingMarkRows.push({ hex: color.hex, labelLines, countText, countWidth, width, height });
    }
  }
  const markLegendWidth = pendingMarkRows.reduce((m, r) => Math.max(m, r.width), 0);
  const markLegendHeight = pendingMarkRows.length
    ? pendingMarkRows.reduce((s, r) => s + r.height, 0) + (pendingMarkRows.length - 1) * M.legendRowGap
    : 0;
  // 颜色图例与标记图例共用同一数量右对齐列，避免两组数量左右参差
  const legendValueWidth = Math.max(legendWidth, markLegendWidth);

  let width: number;
  let height: number;
  let gridX: number;
  let gridY: number;
  const blocks: SceneTextBlock[] = [];
  let legendOut: ExportScene['legend'] = null;
  let markLegendOut: ExportScene['markLegend'] = null;

  if (horizontal) {
    // 横向版式：网格在左，标题/注释/图例/署名在右，宽度随内容收紧，避免纵向堆叠把图片拉得过长
    const sideWidth = Math.max(
      titleBlock?.width ?? 0,
      descBlock?.width ?? 0,
      sigBlock?.width ?? 0,
      legendWidth,
      markLegendWidth,
    );
    gridX = M.paddingX;
    gridY = M.paddingY;
    const sideX = M.paddingX + gridSize.width + M.gridGap;
    width = Math.ceil(M.paddingX * 2 + gridSize.width + (sideWidth > 0 ? M.gridGap + sideWidth : 0));
    const gridBottom = M.paddingY + gridSize.height;
    const pushLeft = (b: PendingBlock, top: number): void => {
      blocks.push({
        kind: b.kind,
        font: b.font,
        color: b.color,
        lineHeight: b.lineHeight,
        align: 'left',
        lines: b.lines.map((text, i) => ({ text, x: sideX, y: top + i * b.lineHeight })),
      });
    };
    let cursor = M.paddingY;
    let placed = false;
    if (titleBlock) {
      pushLeft(titleBlock, cursor);
      cursor += titleBlock.height;
      placed = true;
    }
    if (descBlock) {
      if (placed) cursor += M.sideTextGap;
      pushLeft(descBlock, cursor);
      cursor += descBlock.height;
      placed = true;
    }
    if (pendingRows.length > 0) {
      if (placed) cursor += M.sideBlockGap;
      const legendY = cursor;
      const rows: SceneLegendRow[] = [];
      let rowY = legendY;
      for (const r of pendingRows) {
        rows.push({
          swatch: {
            x: sideX,
            y: rowY + (M.legendLineHeight - M.swatchSize) / 2,
            size: M.swatchSize,
            hex: r.hex,
          },
          labelLines: r.labelLines.map((text, i) => ({
            text,
            x: sideX + M.swatchSize + M.swatchGap,
            y: rowY + i * M.legendLineHeight,
          })),
          count: r.countText
            ? {
                text: r.countText,
                x: sideX + legendValueWidth - r.countWidth,
                y: rowY + (M.legendLineHeight - 18) / 2,
              }
            : null,
        });
        rowY += r.height + M.legendRowGap;
      }
      legendOut = { x: sideX, y: legendY, rows };
      cursor += legendHeight;
      placed = true;
    }
    if (pendingMarkRows.length > 0) {
      if (placed) cursor += M.markLegendGap;
      const markLegendY = cursor;
      const rows: SceneLegendRow[] = [];
      let rowY = markLegendY;
      for (const r of pendingMarkRows) {
        rows.push({
          swatch: {
            x: sideX,
            y: rowY + (M.legendLineHeight - M.swatchSize) / 2,
            size: M.swatchSize,
            hex: r.hex,
          },
          labelLines: r.labelLines.map((text, i) => ({
            text,
            x: sideX + M.swatchSize + M.swatchGap,
            y: rowY + i * M.legendLineHeight,
          })),
          count: r.countText
            ? {
                text: r.countText,
                x: sideX + legendValueWidth - r.countWidth,
                y: rowY + (M.legendLineHeight - 18) / 2,
              }
            : null,
          circle: true,
        });
        rowY += r.height + M.legendRowGap;
      }
      markLegendOut = { x: sideX, y: markLegendY, rows };
      cursor += markLegendHeight;
      placed = true;
    }
    if (sigBlock) {
      const seqTop = cursor + (placed ? M.sideBlockGap : 0);
      // 右侧内容不超过网格高度时，把署名对齐到网格底边，版面更整齐
      const sigTop = seqTop + sigBlock.height <= gridBottom ? gridBottom - sigBlock.height : seqTop;
      pushLeft(sigBlock, sigTop);
      cursor = sigTop + sigBlock.height;
      placed = true;
    }
    const sideHeight = placed ? cursor - M.paddingY : 0;
    height = Math.ceil(M.paddingY * 2 + Math.max(gridSize.height, sideHeight));
  } else {
    const innerMax = wrapWidth;
    const contentWidth = Math.max(innerMax, legendWidth, markLegendWidth);
    width = Math.ceil(contentWidth + M.paddingX * 2);
    const centerX = width / 2;
    gridX = M.paddingX + (contentWidth - gridSize.width) / 2;

    let y = M.paddingY;
    const pushBlock = (b: PendingBlock | null): void => {
      if (!b) return;
      blocks.push({
        kind: b.kind,
        font: b.font,
        color: b.color,
        lineHeight: b.lineHeight,
        align: 'center',
        lines: b.lines.map((text, i) => ({ text, x: centerX, y: y + i * b.lineHeight })),
      });
      y += b.height;
    };

    pushBlock(titleBlock);
    if (titleBlock && descBlock) y += M.titleDescGap;
    pushBlock(descBlock);
    if (titleBlock || descBlock) y += M.gridGap;

    gridY = y;
    y += gridSize.height;

    const legendX = M.paddingX;
    if (pendingRows.length > 0) {
      y += M.legendGap;
      const legendY = y;
      const rows: SceneLegendRow[] = [];
      let rowY = legendY;
      for (const r of pendingRows) {
        rows.push({
          swatch: {
            x: legendX,
            y: rowY + (M.legendLineHeight - M.swatchSize) / 2,
            size: M.swatchSize,
            hex: r.hex,
          },
          labelLines: r.labelLines.map((text, i) => ({
            text,
            x: legendX + M.swatchSize + M.swatchGap,
            y: rowY + i * M.legendLineHeight,
          })),
          count: r.countText
            ? {
                text: r.countText,
                x: legendX + legendValueWidth - r.countWidth,
                y: rowY + (M.legendLineHeight - 18) / 2,
              }
            : null,
        });
        rowY += r.height + M.legendRowGap;
      }
      legendOut = { x: legendX, y: legendY, rows };
      y += legendHeight;
    }

    if (pendingMarkRows.length > 0) {
      y += pendingRows.length > 0 ? M.markLegendGap : M.legendGap;
      const markLegendY = y;
      const rows: SceneLegendRow[] = [];
      let rowY = markLegendY;
      for (const r of pendingMarkRows) {
        rows.push({
          swatch: {
            x: legendX,
            y: rowY + (M.legendLineHeight - M.swatchSize) / 2,
            size: M.swatchSize,
            hex: r.hex,
          },
          labelLines: r.labelLines.map((text, i) => ({
            text,
            x: legendX + M.swatchSize + M.swatchGap,
            y: rowY + i * M.legendLineHeight,
          })),
          count: r.countText
            ? {
                text: r.countText,
                x: legendX + legendValueWidth - r.countWidth,
                y: rowY + (M.legendLineHeight - 18) / 2,
              }
            : null,
          circle: true,
        });
        rowY += r.height + M.legendRowGap;
      }
      markLegendOut = { x: legendX, y: markLegendY, rows };
      y += markLegendHeight;
    }

    if (sigBlock) {
      y += M.signatureGap;
      pushBlock(sigBlock);
    }

    height = Math.ceil(y + M.paddingY);
  }

  const outWidth = width * scale;
  const outHeight = height * scale;
  if (
    outWidth > MAX_EXPORT_SIDE ||
    outHeight > MAX_EXPORT_SIDE ||
    outWidth * outHeight > MAX_EXPORT_PIXELS
  ) {
    return {
      ok: false,
      code: 'too-large',
      message: `预计导出 ${outWidth} × ${outHeight} px（清晰度 ${scale}×），超出上限（单边 ${MAX_EXPORT_SIDE} px、总计 ${MAX_EXPORT_PIXELS.toLocaleString()} px）。请缩小导出范围、格尺寸或清晰度。`,
    };
  }

  const scene: ExportScene = {
    width,
    height,
    background: settings.background,
    range,
    grid: {
      x: gridX,
      y: gridY,
      width: gridSize.width,
      height: gridSize.height,
      cols: range.width,
      rows: range.height,
      cellSize,
      gap,
      radius,
      showBorder,
      showBlank,
    },
    blocks,
    legend: legendOut,
    markLegend: markLegendOut,
    usedCounts,
  };

  return { ok: true, scene };
}

/** 返回场景中会被绘制到网格里的有色格坐标（供渲染与测试使用） */
export function sceneCells(doc: GridDoc, range: Rect): Array<{ cx: number; cy: number; colorId: string }> {
  const out: Array<{ cx: number; cy: number; colorId: string }> = [];
  for (const [key, colorId] of doc.cells) {
    const [x, y] = parseKey(key);
    const cx = x - range.x;
    const cy = y - range.y;
    if (cx < 0 || cy < 0 || cx >= range.width || cy >= range.height) continue;
    out.push({ cx, cy, colorId });
  }
  return out;
}

