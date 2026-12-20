import type { Page } from '@playwright/test';
import { viewInfo } from './helpers';

export interface CellPixelStats {
  dark: number;
  bright: number;
  red: number;
  blue: number;
  samples: number;
}

/** 统计某格内部（避开边框与网格线）的像素亮度分布，用于验证文字渲染颜色 */
export async function cellPixelStats(page: Page, gx: number, gy: number): Promise<CellPixelStats> {
  await page.mouse.move(4, 4);
  return page.evaluate(
    ({ gx: x, gy: y }) => {
      const c = document.querySelector('[data-testid="editor-canvas"]') as HTMLCanvasElement;
      const wrap = document.querySelector('[data-testid="canvas-wrap"]') as HTMLElement;
      const zoom = Number(wrap.dataset.zoom);
      const offX = Number(wrap.dataset.offsetX);
      const offY = Number(wrap.dataset.offsetY);
      const dpr = window.devicePixelRatio || 1;
      const cell = 28 * zoom;
      const ctx = c.getContext('2d');
      if (!ctx) return { dark: 0, bright: 0, red: 0, blue: 0, samples: 0 };
      const inset = cell * 0.16;
      const sx = Math.max(0, Math.floor((offX + x * cell + inset) * dpr));
      const sy = Math.max(0, Math.floor((offY + y * cell + inset) * dpr));
      const sw = Math.max(1, Math.floor((cell - inset * 2) * dpr));
      const sh = Math.max(1, Math.floor((cell - inset * 2) * dpr));
      const data = ctx.getImageData(sx, sy, sw, sh).data;
      let dark = 0;
      let bright = 0;
      let red = 0;
      let blue = 0;
      let samples = 0;
      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const l = 0.299 * r + 0.587 * g + 0.114 * b;
        samples += 1;
        if (l < 80) dark += 1;
        if (l > 215) bright += 1;
        if (r > 190 && g < 120 && b < 130) red += 1;
        if (b > 180 && r < 120 && g > 90) blue += 1;
      }
      return { dark, bright, red, blue, samples };
    },
    { gx, gy },
  );
}

/** 采样画布上某竖直线（格边界）的像素 RGB；用于验证区域弱化网格 */
export async function verticalGridLineRgb(
  page: Page,
  colBoundary: number,
  row: number,
  fracY = 0.2,
): Promise<[number, number, number, number]> {
  const v = await viewInfo(page);
  const cell = 28 * v.zoom;
  const clientX = v.box.x + Math.round(v.offsetX + colBoundary * cell) + 0.5;
  const clientY = v.box.y + v.offsetY + (row + fracY) * cell;
  return page.evaluate(
    ({ x, y }) => {
      const c = document.querySelector('[data-testid="editor-canvas"]') as HTMLCanvasElement;
      const rect = c.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const ctx = c.getContext('2d');
      if (!ctx) return [0, 0, 0, 0];
      const px = Math.max(0, Math.floor((x - rect.left) * dpr));
      const py = Math.max(2, Math.floor((y - rect.top) * dpr));
      const d = ctx.getImageData(px, py, 1, 1).data;
      return [d[0], d[1], d[2], d[3]] as [number, number, number, number];
    },
    { x: clientX, y: clientY },
  );
}

export function luminance(rgb: number[]): number {
  return 0.299 * rgb[0] + 0.587 * rgb[1] + 0.114 * rgb[2];
}

/** 解码导出 PNG 并读取指定区域每个像素的 RGBA（rows[y][x] = [r,g,b,a]） */
export async function pngRegionRgba(
  page: Page,
  buffer: Buffer,
  region: { x: number; y: number; w: number; h: number },
): Promise<number[][][]> {
  const dataUrl = `data:image/png;base64,${buffer.toString('base64')}`;
  return page.evaluate(
    async ({ url, region: r }) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      if (!ctx) return [];
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(r.x, r.y, r.w, r.h).data;
      const rows: number[][][] = [];
      for (let y = 0; y < r.h; y += 1) {
        const row: number[][] = [];
        for (let x = 0; x < r.w; x += 1) {
          const i = (y * r.w + x) * 4;
          row.push([data[i], data[i + 1], data[i + 2], data[i + 3]]);
        }
        rows.push(row);
      }
      return rows;
    },
    { url: dataUrl, region },
  );
}

export interface PngRegionStats {
  w: number;
  h: number;
  nonBg: number;
  nonTransparent: number;
}

/** 解码导出 PNG 并统计指定区域中与背景不同的像素数 / 非透明像素数 */
export async function pngRegionStats(
  page: Page,
  buffer: Buffer,
  region: { x: number; y: number; w: number; h: number },
  bg: [number, number, number] = [250, 250, 242],
): Promise<PngRegionStats> {
  const dataUrl = `data:image/png;base64,${buffer.toString('base64')}`;
  return page.evaluate(
    async ({ url, region: r, bg: b }) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      if (!ctx) return { w: img.width, h: img.height, nonBg: 0, nonTransparent: 0 };
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(r.x, r.y, r.w, r.h).data;
      let nonBg = 0;
      let nonTransparent = 0;
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        if (a > 0) nonTransparent += 1;
        const diff = Math.abs(data[i] - b[0]) + Math.abs(data[i + 1] - b[1]) + Math.abs(data[i + 2] - b[2]);
        if (a > 0 && diff > 12) nonBg += 1;
      }
      return { w: img.width, h: img.height, nonBg, nonTransparent };
    },
    { url: dataUrl, region, bg },
  );
}
