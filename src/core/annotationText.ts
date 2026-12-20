import { FONT_STACK, wrapText, type TextMeasurer } from './exportLayout';

/** 以 1 格 = 100 设计单位进行与缩放无关的排版；实际绘制时按 cellPx/100 缩放 */
export const AREA_LAYOUT_CELL = 100;
export const AREA_FONT_WEIGHT = 600;
export const AREA_MAX_FONT = 72;
export const AREA_MIN_FONT = 24;
export const AREA_PADDING_X = 12;
export const AREA_PADDING_Y = 10;
export const AREA_LINE_HEIGHT_RATIO = 1.22;

export interface AreaTextLayout {
  /** 规范字号（1 格 = 100 单位） */
  fontSize: number;
  lineHeight: number;
  lines: string[];
}

export type AreaTextLayoutResult =
  | { ok: true; layout: AreaTextLayout }
  | { ok: false; code: 'empty' | 'too-long'; message: string };

export function areaFont(fontSize: number): string {
  return `${AREA_FONT_WEIGHT} ${fontSize}px ${FONT_STACK}`;
}

/**
 * 按选区逻辑尺寸排版区域文字：每行水平居中、整段垂直居中由绘制端处理；
 * 自动适配字号（72→24），最小可读字号仍放不下时返回 too-long，不静默截断。
 * 排版只依赖逻辑格数与文本，与视图缩放无关，保证断行稳定。
 */
export function layoutAreaText(
  text: string,
  widthCells: number,
  heightCells: number,
  measurer: TextMeasurer,
): AreaTextLayoutResult {
  if (text.trim() === '') {
    return { ok: false, code: 'empty', message: '请输入标注文字（不能为纯空白）' };
  }
  const innerW = Math.max(1, widthCells * AREA_LAYOUT_CELL - AREA_PADDING_X * 2);
  const innerH = Math.max(1, heightCells * AREA_LAYOUT_CELL - AREA_PADDING_Y * 2);
  for (let fs = AREA_MAX_FONT; fs >= AREA_MIN_FONT; fs -= 2) {
    const font = areaFont(fs);
    const lines = wrapText(text, font, innerW, measurer);
    const lineHeight = fs * AREA_LINE_HEIGHT_RATIO;
    const fitsHeight = lines.length * lineHeight <= innerH + 0.01;
    const fitsWidth = lines.every((line) => measurer.measure(line, font) <= innerW + 0.01);
    if (fitsHeight && fitsWidth) {
      return { ok: true, layout: { fontSize: fs, lineHeight, lines } };
    }
  }
  // 回退布局仅用于绘制被外部文件装载的极端文本；导出布局会先报错阻止
  return {
    ok: false,
    code: 'too-long',
    message: '文字过长，最小可读字号仍放不下：请减少文字或扩大选区',
  };
}

/** 用于绘制时的兜底排版（最小字号，由调用方裁切） */
export function layoutAreaTextFallback(
  text: string,
  widthCells: number,
  measurer: TextMeasurer,
): AreaTextLayout {
  const innerW = Math.max(1, widthCells * AREA_LAYOUT_CELL - AREA_PADDING_X * 2);
  const font = areaFont(AREA_MIN_FONT);
  return {
    fontSize: AREA_MIN_FONT,
    lineHeight: AREA_MIN_FONT * AREA_LINE_HEIGHT_RATIO,
    lines: wrapText(text, font, innerW, measurer),
  };
}

/** 单格字符自适应：以 1 格 = 100 单位测量宽度，保证复杂字素不溢出单格 */
export function layoutSingleGlyph(
  text: string,
  measurer: TextMeasurer,
): { fontSize: number; font: string } {
  const baseFont = areaFont(100);
  const width100 = Math.max(1, measurer.measure(text, baseFont));
  const ratio = Math.min(0.78, 0.86 / (width100 / 100));
  const fontSize = 100 * ratio;
  return { fontSize, font: areaFont(fontSize) };
}
