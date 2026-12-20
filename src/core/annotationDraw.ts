import {
  layoutAreaText,
  layoutAreaTextFallback,
  layoutSingleGlyph,
  areaFont,
} from './annotationText';
import { resolveAnnotationColor, type AnnotationStyleInput } from './annotations';
import type { TextMeasurer } from './exportLayout';

/** 使用绘制上下文实现 TextMeasurer（字体为规范字体串） */
export function contextMeasurer(ctx: CanvasRenderingContext2D): TextMeasurer {
  return {
    measure: (text: string, font: string): number => {
      const prev = ctx.font;
      ctx.font = font;
      const w = ctx.measureText(text).width;
      ctx.font = prev;
      return w;
    },
  };
}

interface TextDrawOptions {
  color: string;
  haloColor: string;
  needsHalo: boolean;
  fontPx: number;
  text: string;
  x: number;
  y: number;
}

function drawCenteredLine(ctx: CanvasRenderingContext2D, o: TextDrawOptions): void {
  ctx.font = areaFont(o.fontPx);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (o.needsHalo && o.fontPx >= 4) {
    ctx.save();
    ctx.globalAlpha = 0.78;
    ctx.strokeStyle = o.haloColor;
    ctx.lineWidth = Math.max(1, o.fontPx * 0.1);
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    ctx.strokeText(o.text, o.x, o.y);
    ctx.restore();
  }
  ctx.fillStyle = o.color;
  ctx.fillText(o.text, o.x, o.y);
}

export interface SingleAnnotationDrawOptions {
  centerX: number;
  centerY: number;
  cellPx: number;
  text: string;
  style: AnnotationStyleInput;
  backgrounds: string[];
  measurer: TextMeasurer;
}

/** 绘制单格标注（水平垂直居中、自适应单格、必要时轻微描边） */
export function drawSingleAnnotation(
  ctx: CanvasRenderingContext2D,
  o: SingleAnnotationDrawOptions,
): void {
  if (!o.text) return;
  const resolved = resolveAnnotationColor(o.style, o.backgrounds);
  const glyph = layoutSingleGlyph(o.text, o.measurer);
  const fontPx = (glyph.fontSize * o.cellPx) / 100;
  if (fontPx < 1.5) return;
  ctx.save();
  drawCenteredLine(ctx, {
    color: resolved.color,
    haloColor: resolved.haloColor,
    needsHalo: resolved.needsHalo,
    fontPx,
    text: o.text,
    x: o.centerX,
    y: o.centerY,
  });
  ctx.restore();
}

export interface AreaAnnotationDrawOptions {
  /** 区域完整逻辑矩形对应的绘制像素矩形 */
  x: number;
  y: number;
  width: number;
  height: number;
  /** 单格逻辑单位对应的像素（编辑器为 cellPx；导出为格边长） */
  cellUnitPx: number;
  areaWidthCells: number;
  areaHeightCells: number;
  text: string;
  style: AnnotationStyleInput;
  backgrounds: string[];
  measurer: TextMeasurer;
}

/**
 * 绘制区域文字：每行水平居中、整段垂直居中；按完整区域逻辑尺寸排版。
 * 调用方负责裁切到区域/网格范围。返回布局是否成功（过长时为 false 并使用兜底排版）。
 */
export function drawAreaAnnotationText(
  ctx: CanvasRenderingContext2D,
  o: AreaAnnotationDrawOptions,
): boolean {
  if (!o.text.trim()) return false;
  const resolved = resolveAnnotationColor(o.style, o.backgrounds);
  const result = layoutAreaText(o.text, o.areaWidthCells, o.areaHeightCells, o.measurer);
  const layout = result.ok ? result.layout : layoutAreaTextFallback(o.text, o.areaWidthCells, o.measurer);
  const scale = o.cellUnitPx / 100;
  const fontPx = layout.fontSize * scale;
  if (fontPx < 1) return result.ok;
  const lineHeightPx = layout.lineHeight * scale;
  const totalH = layout.lines.length * lineHeightPx;
  const centerX = o.x + o.width / 2;
  const top = o.y + o.height / 2 - totalH / 2;
  ctx.save();
  layout.lines.forEach((line, i) => {
    if (line === '') return;
    drawCenteredLine(ctx, {
      color: resolved.color,
      haloColor: resolved.haloColor,
      needsHalo: resolved.needsHalo,
      fontPx,
      text: line,
      x: centerX,
      y: top + (i + 0.5) * lineHeightPx,
    });
  });
  ctx.restore();
  return result.ok;
}
