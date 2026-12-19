import { expect, type Page } from '@playwright/test';
import path from 'node:path';

export const CELL = 28;

export const FIXTURES = {
  example: path.resolve(process.cwd(), 'tests/fixtures/example.grid'),
  corrupt: path.resolve(process.cwd(), 'tests/fixtures/corrupt.grid'),
  unsupported: path.resolve(process.cwd(), 'tests/fixtures/unsupported-version.grid'),
  outOfBounds: path.resolve(process.cwd(), 'tests/fixtures/out-of-bounds.grid'),
  infiniteFar: path.resolve(process.cwd(), 'tests/fixtures/infinite-far.grid'),
};

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

export async function gotoStart(page: Page): Promise<void> {
  // 使用相对路径：同时兼容本地根路径与 GitHub Pages 子路径（/GridEditor/）
  await page.goto('./');
  await expect(page.getByTestId('new-fixed')).toBeVisible();
}

export async function newFixed(page: Page, w: number, h: number): Promise<void> {
  await page.getByTestId('new-fixed').click();
  await page.getByTestId('new-fixed-width').fill(String(w));
  await page.getByTestId('new-fixed-height').fill(String(h));
  await page.getByTestId('new-fixed-create').click();
  await expect(page.getByTestId('editor-canvas')).toBeVisible();
}

export async function newInfinite(page: Page): Promise<void> {
  await page.getByTestId('new-infinite').click();
  await expect(page.getByTestId('editor-canvas')).toBeVisible();
}

export interface ViewInfo {
  box: { x: number; y: number; width: number; height: number };
  zoom: number;
  offsetX: number;
  offsetY: number;
}

export async function viewInfo(page: Page): Promise<ViewInfo> {
  const wrap = page.getByTestId('canvas-wrap');
  const canvas = page.getByTestId('editor-canvas');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('canvas 不可见');
  const zoom = Number(await wrap.getAttribute('data-zoom'));
  const offsetX = Number(await wrap.getAttribute('data-offset-x'));
  const offsetY = Number(await wrap.getAttribute('data-offset-y'));
  return { box, zoom, offsetX, offsetY };
}

export async function cellPoint(page: Page, gx: number, gy: number): Promise<{ x: number; y: number }> {
  const v = await viewInfo(page);
  const cell = CELL * v.zoom;
  return {
    x: v.box.x + v.offsetX + (gx + 0.5) * cell,
    y: v.box.y + v.offsetY + (gy + 0.5) * cell,
  };
}

export async function hoverCell(page: Page, gx: number, gy: number): Promise<void> {
  const p = await cellPoint(page, gx, gy);
  await page.mouse.move(p.x, p.y);
}

export async function clickCell(page: Page, gx: number, gy: number): Promise<void> {
  const p = await cellPoint(page, gx, gy);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.up();
}

export async function dragCells(
  page: Page,
  from: [number, number],
  to: [number, number],
  steps = 6,
): Promise<void> {
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}

export async function chooseColor(page: Page, id: string): Promise<void> {
  await page.getByTestId(`swatch-${id}`).click();
}

export async function sampleCanvasRgb(
  page: Page,
  clientX: number,
  clientY: number,
): Promise<[number, number, number, number]> {
  return page.evaluate(
    ({ x, y }) => {
      const c = document.querySelector('[data-testid="editor-canvas"]') as HTMLCanvasElement;
      const rect = c.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const ctx = c.getContext('2d');
      if (!ctx) return [0, 0, 0, 0];
      const px = Math.max(0, Math.floor((x - rect.left) * dpr));
      const py = Math.max(0, Math.floor((y - rect.top) * dpr));
      const d = ctx.getImageData(px, py, 1, 1).data;
      return [d[0], d[1], d[2], d[3]] as [number, number, number, number];
    },
    { x: clientX, y: clientY },
  );
}

export async function cellRgb(
  page: Page,
  gx: number,
  gy: number,
): Promise<[number, number, number, number]> {
  const p = await cellPoint(page, gx, gy);
  return sampleCanvasRgb(page, p.x, p.y);
}

export async function expectCellColor(
  page: Page,
  gx: number,
  gy: number,
  hex: string,
  tolerance = 26,
): Promise<void> {
  const [r, g, b] = hexToRgb(hex);
  // 把指针移到画布外，避免笔刷/橡皮悬停预览叠在采样格上
  await page.mouse.move(4, 4);
  await expect
    .poll(
      async () => {
        const [pr, pg, pb] = await cellRgb(page, gx, gy);
        return Math.abs(pr - r) <= tolerance && Math.abs(pg - g) <= tolerance && Math.abs(pb - b) <= tolerance;
      },
      { timeout: 5000, intervals: [120, 200, 300], message: `格子 (${gx}, ${gy}) 应接近 ${hex}` },
    )
    .toBe(true);
}
