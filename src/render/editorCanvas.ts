import { colorHex, hexToRgba } from '../core/colors';
import { brushCells, inDocBounds, keyOf, parseKey } from '../core/geometry';
import type { Rect } from '../core/types';
import type { EditorState } from '../store/state';
import { BASE_CELL } from '../store/EditorStore';

export const EDITOR_COLORS = {
  workspace: '#EDF2EF',
  paper: '#FFFDF8',
  blankCell: '#FFFFFF',
  gridLine: '#D3DED9',
  gridLineStrong: '#BACAC2',
  guide: '#2E9E70',
  selectionFill: 'rgba(66, 184, 131, 0.20)',
  selectionStroke: '#2E9E70',
  pickFill: 'rgba(56, 117, 190, 0.16)',
  pickStroke: '#3875BE',
  eraserFill: 'rgba(227, 77, 89, 0.18)',
  eraserStroke: '#D94855',
  labelBg: 'rgba(36, 59, 53, 0.86)',
  labelText: '#FFFFFF',
} as const;

const LABEL_FONT =
  '600 12px "Microsoft YaHei", "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", sans-serif';

function drawSizeLabel(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  vw: number,
  vh: number,
): void {
  ctx.save();
  ctx.font = LABEL_FONT;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'left';
  const padX = 6;
  const h = 20;
  const w = ctx.measureText(text).width + padX * 2;
  let bx = x;
  let by = y;
  if (bx + w > vw - 4) bx = vw - 4 - w;
  if (bx < 4) bx = 4;
  if (by < 4) by = 4;
  if (by + h > vh - 4) by = vh - 4 - h;
  ctx.fillStyle = EDITOR_COLORS.labelBg;
  const r = 4;
  ctx.beginPath();
  ctx.moveTo(bx + r, by);
  ctx.lineTo(bx + w - r, by);
  ctx.quadraticCurveTo(bx + w, by, bx + w, by + r);
  ctx.lineTo(bx + w, by + h - r);
  ctx.quadraticCurveTo(bx + w, by + h, bx + w - r, by + h);
  ctx.lineTo(bx + r, by + h);
  ctx.quadraticCurveTo(bx, by + h, bx, by + h - r);
  ctx.lineTo(bx, by + r);
  ctx.quadraticCurveTo(bx, by, bx + r, by);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = EDITOR_COLORS.labelText;
  ctx.fillText(text, bx + padX, by + 4);
  ctx.restore();
}

function drawRectOverlay(
  ctx: CanvasRenderingContext2D,
  rect: Rect,
  x0: number,
  y0: number,
  cell: number,
  fill: string,
  stroke: string,
  dashed: boolean,
  label: boolean,
  vw: number,
  vh: number,
): void {
  const rx = x0 + rect.x * cell;
  const ry = y0 + rect.y * cell;
  const rw = rect.width * cell;
  const rh = rect.height * cell;
  ctx.save();
  ctx.fillStyle = fill;
  ctx.fillRect(rx, ry, rw, rh);
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 2;
  if (dashed) ctx.setLineDash([6, 4]);
  ctx.strokeRect(rx + 1, ry + 1, Math.max(0, rw - 2), Math.max(0, rh - 2));
  ctx.restore();
  if (label) drawSizeLabel(ctx, `${rect.width} × ${rect.height}`, rx, ry - 24, vw, vh);
}

/** 绘制编辑器画布：只绘制视口内内容，包含网格、色块、选区、辅助线与笔刷预览 */
export function drawEditorCanvas(canvas: HTMLCanvasElement, state: EditorState): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const dpr = window.devicePixelRatio || 1;
  const vw = canvas.width / dpr;
  const vh = canvas.height / dpr;
  if (vw <= 0 || vh <= 0) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, vw, vh);

  const { doc, view } = state;
  const { zoom, offsetX, offsetY } = view;
  const cell = BASE_CELL * zoom;
  const x0 = offsetX;
  const y0 = offsetY;

  ctx.fillStyle = EDITOR_COLORS.workspace;
  ctx.fillRect(0, 0, vw, vh);

  if (doc.mode === 'fixed') {
    drawFixedGrid(ctx, state, vw, vh, cell, x0, y0);
  } else {
    drawInfiniteGrid(ctx, state, vw, vh, cell, x0, y0);
  }
  drawEditorOverlays(ctx, state, vw, vh, cell, x0, y0);
}

function drawFixedGrid(
  ctx: CanvasRenderingContext2D,
  state: EditorState,
  vw: number,
  vh: number,
  cell: number,
  x0: number,
  y0: number,
): void {
  const { doc } = state;
  const pw = doc.width * cell;
  const ph = doc.height * cell;
  ctx.save();
  ctx.shadowColor = 'rgba(36, 59, 53, 0.18)';
  ctx.shadowBlur = 18;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = EDITOR_COLORS.paper;
  ctx.fillRect(x0, y0, pw, ph);
  ctx.restore();

  if (cell >= 5) {
    const c0 = Math.max(0, Math.floor((0 - x0) / cell));
    const c1 = Math.min(doc.width, Math.ceil((vw - x0) / cell));
    const r0 = Math.max(0, Math.floor((0 - y0) / cell));
    const r1 = Math.min(doc.height, Math.ceil((vh - y0) / cell));
    if (c1 > c0 && r1 > r0) {
      for (let ry = r0; ry < r1; ry += 1) {
        const py = y0 + ry * cell;
        for (let cx = c0; cx < c1; cx += 1) {
          const px = x0 + cx * cell;
          const colorId = doc.cells.get(keyOf(cx, ry));
          ctx.fillStyle = colorId ? colorHex(doc, colorId) : EDITOR_COLORS.blankCell;
          ctx.fillRect(px, py, cell + 0.5, cell + 0.5);
        }
      }
      const yTop = y0 + r0 * cell;
      const yBot = y0 + r1 * cell;
      const xLeft = x0 + c0 * cell;
      const xRight = x0 + c1 * cell;
      ctx.beginPath();
      ctx.strokeStyle = EDITOR_COLORS.gridLine;
      ctx.lineWidth = 1;
      for (let cx = c0; cx <= c1; cx += 1) {
        const px = Math.round(x0 + cx * cell) + 0.5;
        ctx.moveTo(px, yTop);
        ctx.lineTo(px, yBot);
      }
      for (let ry = r0; ry <= r1; ry += 1) {
        const py = Math.round(y0 + ry * cell) + 0.5;
        ctx.moveTo(xLeft, py);
        ctx.lineTo(xRight, py);
      }
      ctx.stroke();
    }
  } else {
    for (const [key, colorId] of doc.cells) {
      const [gx, gy] = parseKey(key);
      const px = x0 + gx * cell;
      const py = y0 + gy * cell;
      if (px > vw || py > vh || px + cell < 0 || py + cell < 0) continue;
      ctx.fillStyle = colorHex(doc, colorId);
      ctx.fillRect(px, py, Math.max(1, cell), Math.max(1, cell));
    }
  }

  ctx.strokeStyle = EDITOR_COLORS.gridLineStrong;
  ctx.lineWidth = Math.max(1, Math.min(1.5, cell * 0.05));
  ctx.strokeRect(x0 - 0.5, y0 - 0.5, pw + 1, ph + 1);
}

function drawInfiniteGrid(
  ctx: CanvasRenderingContext2D,
  state: EditorState,
  vw: number,
  vh: number,
  cell: number,
  x0: number,
  y0: number,
): void {
  const { doc } = state;
  ctx.fillStyle = '#F7FAF8';
  ctx.fillRect(0, 0, vw, vh);
  if (cell >= 5) {
    const c0 = Math.floor((0 - x0) / cell);
    const c1 = Math.ceil((vw - x0) / cell);
    const r0 = Math.floor((0 - y0) / cell);
    const r1 = Math.ceil((vh - y0) / cell);
    ctx.beginPath();
    ctx.strokeStyle = EDITOR_COLORS.gridLine;
    ctx.lineWidth = 1;
    for (let cx = c0; cx <= c1; cx += 1) {
      const px = Math.round(x0 + cx * cell) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, vh);
    }
    for (let ry = r0; ry <= r1; ry += 1) {
      const py = Math.round(y0 + ry * cell) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(vw, py);
    }
    ctx.stroke();
    ctx.strokeStyle = EDITOR_COLORS.gridLineStrong;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x0 + 0.5, y0 + 0.5, cell - 1, cell - 1);
  }
  for (const [key, colorId] of doc.cells) {
    const [gx, gy] = parseKey(key);
    const px = x0 + gx * cell;
    const py = y0 + gy * cell;
    if (px > vw || py > vh || px + cell < 0 || py + cell < 0) continue;
    ctx.fillStyle = colorHex(doc, colorId);
    ctx.fillRect(px, py, Math.max(1, cell), Math.max(1, cell));
  }
}

function drawEditorOverlays(
  ctx: CanvasRenderingContext2D,
  state: EditorState,
  vw: number,
  vh: number,
  cell: number,
  x0: number,
  y0: number,
): void {
  const { doc } = state;

  // 中心辅助线（半透明虚线，不写入图纸）
  if (state.showGuideV || state.showGuideH) {
    ctx.save();
    ctx.strokeStyle = hexToRgba(EDITOR_COLORS.guide, 0.78);
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    if (state.showGuideV) {
      const gxPx = doc.mode === 'fixed' ? x0 + (doc.width / 2) * cell : x0 + 0.5 * cell;
      ctx.moveTo(gxPx, 0);
      ctx.lineTo(gxPx, vh);
    }
    if (state.showGuideH) {
      const gyPx = doc.mode === 'fixed' ? y0 + (doc.height / 2) * cell : y0 + 0.5 * cell;
      ctx.moveTo(0, gyPx);
      ctx.lineTo(vw, gyPx);
    }
    ctx.stroke();
    ctx.restore();
  }

  // 选区（拖动中的预览优先）
  const activeSel = state.dragSelection ?? state.selection;
  if (activeSel) {
    drawRectOverlay(
      ctx,
      activeSel,
      x0,
      y0,
      cell,
      EDITOR_COLORS.selectionFill,
      EDITOR_COLORS.selectionStroke,
      false,
      true,
      vw,
      vh,
    );
  }

  // 自定义导出范围框选
  if (state.pickArea.active && state.pickArea.rect) {
    drawRectOverlay(
      ctx,
      state.pickArea.rect,
      x0,
      y0,
      cell,
      EDITOR_COLORS.pickFill,
      EDITOR_COLORS.pickStroke,
      true,
      true,
      vw,
      vh,
    );
  }

  // 笔刷 / 橡皮悬停预览
  if (!state.pickArea.active && state.pointer && (state.tool === 'brush' || state.tool === 'eraser')) {
    const { x, y } = state.pointer;
    for (const [cx, cy] of brushCells(x, y, state.brushSize)) {
      if (!inDocBounds(doc, cx, cy)) continue;
      const px = x0 + cx * cell;
      const py = y0 + cy * cell;
      if (state.tool === 'eraser') {
        ctx.save();
        ctx.fillStyle = EDITOR_COLORS.eraserFill;
        ctx.fillRect(px, py, cell, cell);
        ctx.strokeStyle = EDITOR_COLORS.eraserStroke;
        ctx.lineWidth = cell >= 10 ? 1.5 : 1;
        ctx.setLineDash([4, 3]);
        ctx.strokeRect(px + 1, py + 1, Math.max(0, cell - 2), Math.max(0, cell - 2));
        ctx.restore();
      } else {
        const hex = colorHex(doc, state.colorId);
        ctx.fillStyle = hexToRgba(hex, 0.5);
        ctx.fillRect(px, py, cell, cell);
        ctx.strokeStyle = hexToRgba('#243B35', 0.55);
        ctx.lineWidth = cell >= 10 ? 1.5 : 1;
        ctx.strokeRect(px + 0.75, py + 0.75, Math.max(0, cell - 1.5), Math.max(0, cell - 1.5));
      }
    }
  }
}
