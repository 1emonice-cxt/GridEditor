import { colorHex } from './colors';
import { EXPORT_COLORS, EXPORT_FONTS, sceneCells, type ExportScene } from './exportLayout';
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

  // 3. 文本块：标题、注释、署名
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  for (const block of scene.blocks) {
    ctx.font = block.font;
    ctx.fillStyle = block.color;
    for (const line of block.lines) {
      ctx.fillText(line.text, line.x, line.y);
    }
  }

  // 4. 图例（左对齐）
  if (scene.legend) {
    ctx.textAlign = 'left';
    for (const row of scene.legend.rows) {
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

  ctx.restore();
}
