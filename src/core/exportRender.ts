import { colorHex, hexToRgba } from './colors';
import { contextMeasurer, drawAreaAnnotationText, drawSingleAnnotation } from './annotationDraw';
import {
  areaBackgroundHexes,
  cellBackgroundHex,
  type BackgroundContext,
} from './annotations';
import { MARK_RADIUS_RATIO, MARK_RING_RATIO } from './marks';
import { EXPORT_COLORS, EXPORT_FONTS, sceneCells, type ExportScene, type SceneLegendRow } from './exportLayout';
import { keyOf, parseKey, rectsIntersect } from './geometry';
import type { GridDoc } from './types';

/** 绘制圆角矩形路径（不依赖 ctx.roundRect，兼容更多浏览器/测试环境） */
export function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  if (radius > 0) ctx.arcTo(x + w, y, x + w, y + radius, radius);
  ctx.lineTo(x + w, y + h - radius);
  if (radius > 0) ctx.arcTo(x + w, y + h, x + w - radius, y + h, radius);
  ctx.lineTo(x + radius, y + h);
  if (radius > 0) ctx.arcTo(x, y + h, x, y + h - radius, radius);
  ctx.lineTo(x, y + radius);
  if (radius > 0) ctx.arcTo(x, y, x + radius, y, radius);
  ctx.closePath();
}

/** 大规模网格时不再逐格绘制空白的阈值 */
const BLANK_DRAW_LIMIT = 250_000;

function fillAndBorder(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  fill: string,
  border: boolean,
): void {
  roundRectPath(ctx, x, y, w, h, radius);
  ctx.fillStyle = fill;
  ctx.fill();
  if (border) {
    ctx.lineWidth = 1;
    ctx.strokeStyle = EXPORT_COLORS.cellBorder;
    ctx.stroke();
  }
}

/** 把已计算的导出场景绘制到 2D 上下文（按场景坐标系，1 单位 = 1 导出像素） */
export function renderExportScene(ctx: CanvasRenderingContext2D, doc: GridDoc, scene: ExportScene): void {
  ctx.save();
  ctx.imageSmoothingEnabled = false;

  if (scene.background !== 'transparent') {
    ctx.fillStyle = scene.background;
    ctx.fillRect(0, 0, scene.width, scene.height);
  }

  const g = scene.grid;
  const step = g.cellSize + g.gap;
  const total = g.cols * g.rows;
  const r = Math.min(g.radius, g.cellSize / 2);

  // 1. 空白格（含边框）
  if (g.showBlank) {
    if (total <= BLANK_DRAW_LIMIT) {
      for (let row = 0; row < g.rows; row += 1) {
        const y = g.y + row * step;
        for (let col = 0; col < g.cols; col += 1) {
          fillAndBorder(ctx, g.x + col * step, y, g.cellSize, g.cellSize, r, EXPORT_COLORS.blankFill, g.showBorder);
        }
      }
    } else {
      // 超大网格性能回退：先整体填充底色，再按格线补充边框（间距在回退路径下不显示）
      roundRectPath(ctx, g.x, g.y, g.width, g.height, r);
      ctx.fillStyle = EXPORT_COLORS.blankFill;
      ctx.fill();
      if (g.showBorder) {
        ctx.strokeStyle = EXPORT_COLORS.cellBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (g.gap === 0) {
          for (let col = 0; col <= g.cols; col += 1) {
            const x = g.x + col * g.cellSize;
            ctx.moveTo(x, g.y);
            ctx.lineTo(x, g.y + g.height);
          }
          for (let row = 0; row <= g.rows; row += 1) {
            const y = g.y + row * g.cellSize;
            ctx.moveTo(g.x, y);
            ctx.lineTo(g.x + g.width, y);
          }
        } else {
          ctx.rect(g.x, g.y, g.width, g.height);
        }
        ctx.stroke();
      }
    }
  }

  // 2. 有色格（只绘导出范围内的格子）
  const cells = sceneCells(doc, scene.range);
  for (const c of cells) {
    const x = g.x + c.cx * step;
    const y = g.y + c.cy * step;
    fillAndBorder(ctx, x, y, g.cellSize, g.cellSize, r, colorHex(doc, c.colorId), g.showBorder);
  }

  // 2.5 标注：区域弱化网格与文字、单格文字（与隐藏空白/背景设置无关，始终显示）
  drawExportAnnotations(ctx, doc, scene, r);

  // 3. 文本块：标题、注释、署名（按各自对齐方式）
  ctx.textBaseline = 'top';
  for (const block of scene.blocks) {
    ctx.textAlign = block.align;
    ctx.font = block.font;
    ctx.fillStyle = block.color;
    for (const line of block.lines) {
      ctx.fillText(line.text, line.x, line.y);
    }
  }

  // 4. 图例（左对齐）：颜色图例（方块）与标记图例（圆点）
  if (scene.legend) drawLegendRows(ctx, scene.legend.rows);
  if (scene.markLegend) drawLegendRows(ctx, scene.markLegend.rows);

  ctx.restore();
}

/** 绘制一组图例行：circle 行使用实心圆点色块（标记图例），其余为圆角方块（颜色图例） */
function drawLegendRows(ctx: CanvasRenderingContext2D, rows: SceneLegendRow[]): void {
  ctx.textAlign = 'left';
  for (const row of rows) {
    if (row.circle) {
      const cx = row.swatch.x + row.swatch.size / 2;
      const cy = row.swatch.y + row.swatch.size / 2;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(1, row.swatch.size / 2 - 0.5), 0, Math.PI * 2);
      ctx.fillStyle = row.swatch.hex;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = EXPORT_COLORS.cellBorder;
      ctx.stroke();
    } else {
      fillAndBorder(
        ctx,
        row.swatch.x,
        row.swatch.y,
        row.swatch.size,
        row.swatch.size,
        Math.min(4, row.swatch.size / 2),
        row.swatch.hex,
        true,
      );
    }
    ctx.font = EXPORT_FONTS.legend;
    ctx.fillStyle = EXPORT_COLORS.legend;
    for (const line of row.labelLines) {
      ctx.fillText(line.text, line.x, line.y);
    }
    if (row.count) {
      ctx.font = EXPORT_FONTS.count;
      ctx.fillStyle = EXPORT_COLORS.count;
      ctx.fillText(row.count.text, row.count.x, row.count.y);
    }
  }
}

/**
 * 导出中区域标注边界的线型参数（随导出格边长缩放）：
 * 深墨色虚线，上方叠加略宽的白色衬底，使边界在浅色、深色与多色背景上都清晰可辨。
 */
export function areaOutlineStyle(cellSize: number): {
  lineWidth: number;
  haloWidth: number;
  dash: number;
  gap: number;
} {
  const lineWidth = Math.max(1, Math.min(4, cellSize * 0.11));
  const haloWidth = lineWidth + Math.max(1, Math.min(2.5, cellSize * 0.1));
  const dash = Math.max(2.5, Math.min(12, cellSize * 0.4));
  const gap = Math.max(1.5, Math.min(8, cellSize * 0.28));
  return { lineWidth, haloWidth, dash, gap };
}

/** 绘制区域标注边界：虚线框（白色衬底 + 深墨色线），线段整体收在区域像素范围内，避免被导出范围裁切变细 */
function drawAreaOutline(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  cellSize: number,
): void {
  if (w <= 0 || h <= 0) return;
  const s = areaOutlineStyle(cellSize);
  const inset = s.lineWidth / 2;
  const rx = x + inset;
  const ry = y + inset;
  const rw = Math.max(0, w - s.lineWidth);
  const rh = Math.max(0, h - s.lineWidth);
  ctx.save();
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'miter';
  ctx.setLineDash([s.dash, s.gap]);
  // 白色衬底（与虚线同相位）
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
  ctx.lineWidth = s.haloWidth;
  ctx.strokeRect(rx, ry, rw, rh);
  // 深墨色虚线
  ctx.strokeStyle = hexToRgba(EXPORT_COLORS.areaOutline, 0.92);
  ctx.lineWidth = s.lineWidth;
  ctx.strokeRect(rx, ry, rw, rh);
  ctx.restore();
}

/** 导出画布中的标注绘制：区域边界虚线、区域弱化网格、区域文字、单格文字 */
function drawExportAnnotations(
  ctx: CanvasRenderingContext2D,
  doc: GridDoc,
  scene: ExportScene,
  radius: number,
): void {
  const g = scene.grid;
  const range = scene.range;
  const step = g.cellSize + g.gap;
  const bgCtx: BackgroundContext = {
    mode: 'export',
    showBlank: g.showBlank,
    background: scene.background,
  };
  const measurer = contextMeasurer(ctx);
  const weakBorder = hexToRgba(EXPORT_COLORS.cellBorder, 0.25);

  const areaPixelRect = (a: { x: number; y: number; width: number; height: number }): {
    x: number;
    y: number;
    width: number;
    height: number;
  } => ({
    x: g.x + (a.x - range.x) * step,
    y: g.y + (a.y - range.y) * step,
    width: a.width * step - g.gap,
    height: a.height * step - g.gap,
  });

  ctx.save();
  ctx.beginPath();
  ctx.rect(g.x, g.y, g.width, g.height);
  ctx.clip();

  // 1. 区域弱化内部网格（仅原本显示边框时；保留外围边界）
  if (g.showBorder) {
    for (const area of doc.areas) {
      if (!rectsIntersect(area, range)) continue;
      const ax0 = Math.max(area.x, range.x);
      const ay0 = Math.max(area.y, range.y);
      const ax1 = Math.min(area.x + area.width, range.x + g.cols);
      const ay1 = Math.min(area.y + area.height, range.y + g.rows);
      if (ax1 <= ax0 || ay1 <= ay0) continue;
      const p = areaPixelRect(area);
      const clipX0 = Math.max(p.x, g.x);
      const clipY0 = Math.max(p.y, g.y);
      const clipX1 = Math.min(p.x + p.width, g.x + g.width);
      const clipY1 = Math.min(p.y + p.height, g.y + g.height);
      if (clipX1 <= clipX0 || clipY1 <= clipY0) continue;
      ctx.save();
      ctx.beginPath();
      ctx.rect(clipX0, clipY0, clipX1 - clipX0, clipY1 - clipY0);
      ctx.clip();
      // 超大区域性能回退：跳过逐格重绘，避免阻塞导出
      if ((ax1 - ax0) * (ay1 - ay0) <= 250_000) {
        for (let gy = ay0; gy < ay1; gy += 1) {
          for (let gx = ax0; gx < ax1; gx += 1) {
            const colorId = doc.cells.get(keyOf(gx, gy));
            if (!colorId && !g.showBlank) continue;
            const px = g.x + (gx - range.x) * step;
            const py = g.y + (gy - range.y) * step;
            roundRectPath(ctx, px, py, g.cellSize, g.cellSize, radius);
            ctx.fillStyle = colorId ? colorHex(doc, colorId) : EXPORT_COLORS.blankFill;
            ctx.fill();
            ctx.strokeStyle = weakBorder;
            ctx.lineWidth = 1;
            ctx.stroke();
          }
        }
      }
      // 外围边界恢复为正常边框
      ctx.strokeStyle = EXPORT_COLORS.cellBorder;
      ctx.lineWidth = 1;
      ctx.beginPath();
      const left = p.x;
      const right = p.x + p.width;
      const top = p.y;
      const bottom = p.y + p.height;
      ctx.moveTo(left, top);
      ctx.lineTo(right, top);
      ctx.moveTo(left, bottom);
      ctx.lineTo(right, bottom);
      ctx.moveTo(left, top);
      ctx.lineTo(left, bottom);
      ctx.moveTo(right, top);
      ctx.lineTo(right, bottom);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 1.5 区域标注边界虚线：明确标出区域文字覆盖的格子范围（与是否显示格边框无关，不遮盖色块）
  for (const area of doc.areas) {
    if (!rectsIntersect(area, range)) continue;
    const p = areaPixelRect(area);
    drawAreaOutline(ctx, p.x, p.y, p.width, p.height, g.cellSize);
  }

  // 2. 区域文字
  for (const area of doc.areas) {
    if (!rectsIntersect(area, range) || area.text.trim() === '') continue;
    const p = areaPixelRect(area);
    const clipX0 = Math.max(p.x, g.x);
    const clipY0 = Math.max(p.y, g.y);
    const clipX1 = Math.min(p.x + p.width, g.x + g.width);
    const clipY1 = Math.min(p.y + p.height, g.y + g.height);
    if (clipX1 <= clipX0 || clipY1 <= clipY0) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(clipX0, clipY0, clipX1 - clipX0, clipY1 - clipY0);
    ctx.clip();
    drawAreaAnnotationText(ctx, {
      x: p.x,
      y: p.y,
      width: p.width,
      height: p.height,
      cellUnitPx: g.cellSize,
      areaWidthCells: area.width,
      areaHeightCells: area.height,
      text: area.text,
      style: { colorMode: area.colorMode, customColor: area.customColor },
      backgrounds: areaBackgroundHexes(doc, area, bgCtx),
      measurer,
    });
    ctx.restore();
  }

  // 3. 单格文字
  for (const [key, t] of doc.cellTexts) {
    const [x, y] = parseKey(key);
    const cx = x - range.x;
    const cy = y - range.y;
    if (cx < 0 || cy < 0 || cx >= g.cols || cy >= g.rows) continue;
    const centerX = g.x + cx * step + g.cellSize / 2;
    const centerY = g.y + cy * step + g.cellSize / 2;
    drawSingleAnnotation(ctx, {
      centerX,
      centerY,
      cellPx: g.cellSize,
      text: t.text,
      style: { colorMode: t.colorMode, customColor: t.customColor },
      backgrounds: [cellBackgroundHex(doc, x, y, bgCtx)],
      measurer,
    });
  }

  ctx.restore();

  // 4. 标记：方格交叉点上的实心圆点（可在导出范围边界外的内边距中显示边界顶点上的圆点）
  if (doc.marks.size > 0) {
    const radius = g.cellSize * MARK_RADIUS_RATIO;
    const ring = Math.max(0.8, Math.min(2, g.cellSize * MARK_RING_RATIO));
    const margin = radius + g.gap / 2 + 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(g.x - margin, g.y - margin, g.width + margin * 2, g.height + margin * 2);
    ctx.clip();
    for (const [key, colorId] of doc.marks) {
      const [vx, vy] = parseKey(key);
      const px = g.x + (vx - range.x) * step - g.gap / 2;
      const py = g.y + (vy - range.y) * step - g.gap / 2;
      if (
        px < g.x - margin ||
        py < g.y - margin ||
        px > g.x + g.width + margin ||
        py > g.y + g.height + margin
      ) {
        continue;
      }
      ctx.beginPath();
      ctx.arc(px, py, Math.max(0.35, radius), 0, Math.PI * 2);
      ctx.fillStyle = colorHex(doc, colorId);
      ctx.fill();
      ctx.lineWidth = ring;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
      ctx.stroke();
    }
    ctx.restore();
  }
}
