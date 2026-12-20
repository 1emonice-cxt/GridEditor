import { contextMeasurer, drawAreaAnnotationText, drawSingleAnnotation } from '../core/annotationDraw';
import {
  areaBackgroundHexes,
  areaConflict,
  cellBackgroundHex,
  cellInAnyArea,
  type BackgroundContext,
} from '../core/annotations';
import { colorHex, hexToRgba } from '../core/colors';
import { brushCells, inDocBounds, keyOf, parseKey } from '../core/geometry';
import {
  MARK_RADIUS_RATIO,
  MARK_RING_RATIO,
  inVertexBounds,
  resolveMarkColorId,
} from '../core/marks';
import type { GridDoc, Rect } from '../core/types';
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
  drawEditorAnnotations(ctx, state, vw, vh, cell, x0, y0);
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

/** 编辑器中的区域弱化网格：重绘区域格底色为原色，再以 25% 不透明度重画内部网格线，外围边界保持正常 */
function drawEditorWeakGrid(
  ctx: CanvasRenderingContext2D,
  doc: GridDoc,
  rect: Rect,
  cell: number,
  x0: number,
  y0: number,
  vw: number,
  vh: number,
): void {
  if (cell < 5 || rect.width <= 0 || rect.height <= 0) return;
  let c0 = Math.max(rect.x, Math.floor((0 - x0) / cell) - 1);
  let c1 = Math.min(rect.x + rect.width, Math.ceil((vw - x0) / cell) + 1);
  let r0 = Math.max(rect.y, Math.floor((0 - y0) / cell) - 1);
  let r1 = Math.min(rect.y + rect.height, Math.ceil((vh - y0) / cell) + 1);
  if (doc.mode === 'fixed') {
    c0 = Math.max(c0, 0);
    c1 = Math.min(c1, doc.width);
    r0 = Math.max(r0, 0);
    r1 = Math.min(r1, doc.height);
  }
  if (c1 <= c0 || r1 <= r0) return;
  const ax = x0 + rect.x * cell;
  const ay = y0 + rect.y * cell;
  const aw = rect.width * cell;
  const ah = rect.height * cell;
  const blankBg = doc.mode === 'fixed' ? EDITOR_COLORS.blankCell : '#F7FAF8';

  ctx.save();
  ctx.beginPath();
  ctx.rect(ax, ay, aw, ah);
  ctx.clip();
  for (let gy = r0; gy < r1; gy += 1) {
    const py = y0 + gy * cell;
    for (let gx = c0; gx < c1; gx += 1) {
      const px = x0 + gx * cell;
      const colorId = doc.cells.get(keyOf(gx, gy));
      ctx.fillStyle = colorId ? colorHex(doc, colorId) : blankBg;
      ctx.fillRect(px - 1, py - 1, cell + 2, cell + 2);
    }
  }
  ctx.strokeStyle = hexToRgba(EDITOR_COLORS.gridLine, 0.25);
  ctx.lineWidth = 1;
  ctx.beginPath();
  const vTop = Math.max(ay, 0);
  const vBottom = Math.min(ay + ah, vh);
  for (let gx = Math.max(c0, rect.x + 1); gx <= Math.min(rect.x + rect.width - 1, c1 - 1); gx += 1) {
    const px = Math.round(x0 + gx * cell) + 0.5;
    ctx.moveTo(px, vTop);
    ctx.lineTo(px, vBottom);
  }
  const hLeft = Math.max(ax, 0);
  const hRight = Math.min(ax + aw, vw);
  for (let gy = Math.max(r0, rect.y + 1); gy <= Math.min(rect.y + rect.height - 1, r1 - 1); gy += 1) {
    const py = Math.round(y0 + gy * cell) + 0.5;
    ctx.moveTo(hLeft, py);
    ctx.lineTo(hRight, py);
  }
  ctx.stroke();
  ctx.restore();

  // 外围边界恢复正常网格线
  const left = Math.round(ax) + 0.5;
  const right = Math.round(ax + aw) + 0.5;
  const top = Math.round(ay) + 0.5;
  const bottom = Math.round(ay + ah) + 0.5;
  ctx.save();
  ctx.strokeStyle = EDITOR_COLORS.gridLine;
  ctx.lineWidth = 1;
  ctx.beginPath();
  if (right >= 0 && left <= vw) {
    if (top >= 0 && top <= vh) {
      ctx.moveTo(Math.max(left, 0), top);
      ctx.lineTo(Math.min(right, vw), top);
    }
    if (bottom >= 0 && bottom <= vh) {
      ctx.moveTo(Math.max(left, 0), bottom);
      ctx.lineTo(Math.min(right, vw), bottom);
    }
  }
  if (bottom >= 0 && top <= vh) {
    if (left >= 0 && left <= vw) {
      ctx.moveTo(left, Math.max(top, 0));
      ctx.lineTo(left, Math.min(bottom, vh));
    }
    if (right >= 0 && right <= vw) {
      ctx.moveTo(right, Math.max(top, 0));
      ctx.lineTo(right, Math.min(bottom, vh));
    }
  }
  ctx.stroke();
  ctx.restore();
}

function drawEditorAnnotations(
  ctx: CanvasRenderingContext2D,
  state: EditorState,
  vw: number,
  vh: number,
  cell: number,
  x0: number,
  y0: number,
): void {
  const { doc } = state;
  const measurer = contextMeasurer(ctx);
  const bgCtx: BackgroundContext = { mode: 'editor' };
  const draft = state.areaDraft;
  const visible = (x: number, y: number, w: number, h: number): boolean =>
    x + w >= 0 && y + h >= 0 && x <= vw && y <= vh;

  // 1. 区域弱化网格
  for (const area of doc.areas) {
    const ax = x0 + area.x * cell;
    const ay = y0 + area.y * cell;
    if (!visible(ax, ay, area.width * cell, area.height * cell)) continue;
    drawEditorWeakGrid(ctx, doc, area, cell, x0, y0, vw, vh);
  }
  if (draft && draft.id === null) {
    const ax = x0 + draft.rect.x * cell;
    const ay = y0 + draft.rect.y * cell;
    if (visible(ax, ay, draft.rect.width * cell, draft.rect.height * cell)) {
      drawEditorWeakGrid(ctx, doc, draft.rect, cell, x0, y0, vw, vh);
    }
  }

  // 2. 区域边界清晰提示（编辑辅助显示，不写入图纸与 PNG）
  for (const area of doc.areas) {
    if (draft && draft.id === area.id) continue;
    const ax = x0 + area.x * cell;
    const ay = y0 + area.y * cell;
    const aw = area.width * cell;
    const ah = area.height * cell;
    if (!visible(ax, ay, aw, ah)) continue;
    ctx.save();
    // 白色衬底 + 薄荷绿实线，保证在任意底色与网格上都能明确辨认区域边界
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 4;
    ctx.strokeRect(ax, ay, aw, ah);
    ctx.strokeStyle = hexToRgba(EDITOR_COLORS.guide, 0.9);
    ctx.lineWidth = 2;
    ctx.strokeRect(ax, ay, aw, ah);
    ctx.restore();
  }

  // 3. 区域文字（编辑中的原标注由草稿预览替代）
  for (const area of doc.areas) {
    if (draft && draft.id === area.id) continue;
    const ax = x0 + area.x * cell;
    const ay = y0 + area.y * cell;
    const aw = area.width * cell;
    const ah = area.height * cell;
    if (!visible(ax, ay, aw, ah)) continue;
    ctx.save();
    ctx.beginPath();
    ctx.rect(ax, ay, aw, ah);
    ctx.clip();
    drawAreaAnnotationText(ctx, {
      x: ax,
      y: ay,
      width: aw,
      height: ah,
      cellUnitPx: cell,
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
    const [gx, gy] = parseKey(key);
    const px = x0 + gx * cell;
    const py = y0 + gy * cell;
    if (!visible(px, py, cell, cell)) continue;
    drawSingleAnnotation(ctx, {
      centerX: px + cell / 2,
      centerY: py + cell / 2,
      cellPx: cell,
      text: t.text,
      style: { colorMode: t.colorMode, customColor: t.customColor },
      backgrounds: [cellBackgroundHex(doc, gx, gy, bgCtx)],
      measurer,
    });
  }

  // 3.5 标记（方格交叉点上的实心圆点；覆盖在格子上方，不影响格色与文字）
  drawEditorMarks(ctx, doc, vw, vh, cell, x0, y0);

  // 4. 区域草稿实时预览（新建或编辑）
  if (draft) {
    const conflict = areaConflict(doc, draft.rect, draft.id);
    const rx = x0 + draft.rect.x * cell;
    const ry = y0 + draft.rect.y * cell;
    drawRectOverlay(
      ctx,
      draft.rect,
      x0,
      y0,
      cell,
      conflict ? 'rgba(227, 77, 89, 0.16)' : 'rgba(66, 184, 131, 0.14)',
      conflict ? '#D94855' : EDITOR_COLORS.selectionStroke,
      conflict !== null,
      true,
      vw,
      vh,
    );
    if (draft.text.trim() !== '') {
      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, draft.rect.width * cell, draft.rect.height * cell);
      ctx.clip();
      drawAreaAnnotationText(ctx, {
        x: rx,
        y: ry,
        width: draft.rect.width * cell,
        height: draft.rect.height * cell,
        cellUnitPx: cell,
        areaWidthCells: draft.rect.width,
        areaHeightCells: draft.rect.height,
        text: draft.text,
        style: { colorMode: draft.colorMode, customColor: draft.customColor },
        backgrounds: areaBackgroundHexes(doc, draft.rect, bgCtx),
        measurer,
      });
      ctx.restore();
    }
  }

  // 5. 单格盖印悬停预览（始终 1×1）
  if (
    state.tool === 'annotate' &&
    state.annotateMode === 'cell' &&
    state.stampChar &&
    !draft &&
    !state.pickArea.active &&
    state.pointer &&
    inDocBounds(doc, state.pointer.x, state.pointer.y)
  ) {
    const { x, y } = state.pointer;
    const px = x0 + x * cell;
    const py = y0 + y * cell;
    if (visible(px, py, cell, cell)) {
      const blocked = cellInAnyArea(doc, x, y);
      ctx.save();
      ctx.fillStyle = blocked ? 'rgba(227, 77, 89, 0.18)' : 'rgba(66, 184, 131, 0.20)';
      ctx.fillRect(px, py, cell, cell);
      ctx.strokeStyle = blocked ? '#D94855' : EDITOR_COLORS.selectionStroke;
      ctx.lineWidth = cell >= 10 ? 1.5 : 1;
      if (blocked) ctx.setLineDash([4, 3]);
      ctx.strokeRect(px + 1, py + 1, Math.max(0, cell - 2), Math.max(0, cell - 2));
      ctx.restore();
      if (!blocked) {
        drawSingleAnnotation(ctx, {
          centerX: px + cell / 2,
          centerY: py + cell / 2,
          cellPx: cell,
          text: state.stampChar,
          style: {
            colorMode: state.annotationColorMode,
            customColor: state.annotationCustomColor,
          },
          backgrounds: [cellBackgroundHex(doc, x, y, bgCtx)],
          measurer,
        });
      }
    }
  }

  // 6. 标记悬停预览：在最近交叉点显示半透明圆点与虚线定位环
  if (
    state.tool === 'mark' &&
    state.markHover &&
    !state.pickArea.active &&
    inVertexBounds(doc, state.markHover.x, state.markHover.y)
  ) {
    const colorId = resolveMarkColorId(doc, state.markColorId);
    if (colorId) {
      const px = x0 + state.markHover.x * cell;
      const py = y0 + state.markHover.y * cell;
      const radius = Math.max(2, cell * MARK_RADIUS_RATIO);
      if (visible(px - radius, py - radius, radius * 2, radius * 2)) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(px, py, radius, 0, Math.PI * 2);
        ctx.fillStyle = hexToRgba(colorHex(doc, colorId), 0.55);
        ctx.fill();
        ctx.lineWidth = Math.max(1, Math.min(2.5, cell * MARK_RING_RATIO));
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(px, py, radius + Math.max(2.5, radius * 0.35), 0, Math.PI * 2);
        ctx.setLineDash([3, 3]);
        ctx.lineWidth = 1;
        ctx.strokeStyle = hexToRgba('#243B35', 0.42);
        ctx.stroke();
        ctx.restore();
      }
    }
  }
}

/** 绘制编辑画布中的标记：交叉点处的实心圆点 + 白色描边（同色格上也能分辨） */
function drawEditorMarks(
  ctx: CanvasRenderingContext2D,
  doc: GridDoc,
  vw: number,
  vh: number,
  cell: number,
  x0: number,
  y0: number,
): void {
  if (doc.marks.size === 0) return;
  const radius = Math.max(2, cell * MARK_RADIUS_RATIO);
  const ring = Math.max(1, Math.min(2.5, cell * MARK_RING_RATIO));
  for (const [key, colorId] of doc.marks) {
    const [gx, gy] = parseKey(key);
    const px = x0 + gx * cell;
    const py = y0 + gy * cell;
    if (px + radius < 0 || py + radius < 0 || px - radius > vw || py - radius > vh) continue;
    ctx.beginPath();
    ctx.arc(px, py, radius, 0, Math.PI * 2);
    ctx.fillStyle = colorHex(doc, colorId);
    ctx.fill();
    ctx.lineWidth = ring;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)';
    ctx.stroke();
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
