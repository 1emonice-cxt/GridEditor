import { renderExportScene } from './exportRender';
import type { ExportScene, TextMeasurer } from './exportLayout';
import type { GridDoc } from './types';

/** 使用离屏画布测量文本宽度 */
export function createCanvasMeasurer(): TextMeasurer {
  const canvas = document.createElement('canvas');
  canvas.width = 8;
  canvas.height = 8;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    // 极端环境回退：按字符估算
    return { measure: (text, font) => text.length * (font.includes('42px') ? 42 : 20) * 0.62 };
  }
  return {
    measure: (text: string, font: string) => {
      ctx.font = font;
      return ctx.measureText(text).width;
    },
  };
}

/**
 * 把导出场景绘制到指定画布：scale 为 CSS 缩放，dpr 为设备像素比。
 * 预览时 scale < 1，正式导出时 scale = 1；布局算法完全一致。
 */
export function drawSceneToCanvas(
  canvas: HTMLCanvasElement,
  doc: GridDoc,
  scene: ExportScene,
  scale = 1,
  dpr = 1,
): void {
  const deviceScale = scale * dpr;
  const w = Math.max(1, Math.round(scene.width * deviceScale));
  const h = Math.max(1, Math.round(scene.height * deviceScale));
  canvas.width = w;
  canvas.height = h;
  canvas.style.width = `${Math.round(scene.width * scale)}px`;
  canvas.style.height = `${Math.round(scene.height * scale)}px`;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 2D 绘制上下文');
  ctx.setTransform(deviceScale, 0, 0, deviceScale, 0, 0);
  renderExportScene(ctx, doc, scene);
}

/**
 * 正式导出：按逻辑布局 × 清晰度倍率创建画布并重绘编码 PNG。
 * 倍率是矢量级重绘（文字/线条在目标像素下重新栅格化），不是放大位图。
 * 编码失败时抛出错误但不影响编辑状态。
 */
export async function exportSceneToPngBlob(
  doc: GridDoc,
  scene: ExportScene,
  scale = 1,
): Promise<Blob> {
  const s = scale === 2 || scale === 3 ? scale : 1;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(scene.width * s);
  canvas.height = Math.round(scene.height * s);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建 2D 绘制上下文');
  ctx.setTransform(s, 0, 0, s, 0, 0);
  renderExportScene(ctx, doc, scene);
  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob(resolve, 'image/png');
    } catch {
      resolve(null);
    }
  });
  if (!blob) throw new Error('PNG 编码失败，请重试或缩小导出尺寸/清晰度');
  // 释放画布内存
  canvas.width = 0;
  canvas.height = 0;
  return blob;
}
