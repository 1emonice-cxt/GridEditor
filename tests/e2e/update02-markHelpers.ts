import { expect, type Page } from '@playwright/test';
import { clickCell, sampleCanvasRgb, viewInfo, CELL } from './helpers';
import { rightClickCell } from './updateHelpers';
import { pngRegionRgba } from './updatePixelHelpers';

/** 顶点 (vx,vy) 的画布屏幕坐标（标记工具悬停/放置位置） */
export async function vertexPoint(page: Page, vx: number, vy: number): Promise<{ x: number; y: number }> {
  const v = await viewInfo(page);
  const cell = CELL * v.zoom;
  return { x: v.box.x + v.offsetX + vx * cell, y: v.box.y + v.offsetY + vy * cell };
}

export async function enableMark(page: Page): Promise<void> {
  await page.getByTestId('tool-mark').click();
  await expect(page.getByTestId('tool-mark')).toHaveAttribute('aria-pressed', 'true');
}

/** 用 cellPoint 的公式：cell(gx,gy) 中心 = 顶点 (gx+0.5, gy+0.5) */
export async function clickVertex(page: Page, vx: number, vy: number): Promise<void> {
  await clickCell(page, vx - 0.5, vy - 0.5);
}

export async function dragVertices(
  page: Page,
  from: [number, number],
  to: [number, number],
  steps = 5,
): Promise<void> {
  const a = await vertexPoint(page, from[0], from[1]);
  const b = await vertexPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up();
}

export async function rightClickVertex(page: Page, vx: number, vy: number): Promise<void> {
  await rightClickCell(page, vx - 0.5, vy - 0.5);
}

/** 采样画布上某交叉点颜色（先把指针移出画布以隐藏悬停预览） */
export async function nearVertexColor(
  page: Page,
  vx: number,
  vy: number,
  hex: [number, number, number],
  tolerance = 30,
): Promise<void> {
  await page.mouse.move(4, 4);
  const p = await vertexPoint(page, vx, vy);
  await expect
    .poll(
      async () => {
        const [r, g, b] = await sampleCanvasRgb(page, p.x, p.y);
        return (
          Math.abs(r - hex[0]) <= tolerance &&
          Math.abs(g - hex[1]) <= tolerance &&
          Math.abs(b - hex[2]) <= tolerance
        );
      },
      { timeout: 5000, intervals: [120, 200, 300], message: `顶点 (${vx}, ${vy}) 应显示标记颜色` },
    )
    .toBe(true);
}

/** 解码导出 PNG 并读取单个像素 RGBA */
export async function pngPixel(
  page: Page,
  buffer: Buffer,
  x: number,
  y: number,
): Promise<[number, number, number, number]> {
  const rows = await pngRegionRgba(page, buffer, { x, y, w: 1, h: 1 });
  const p = rows[0]?.[0] ?? [0, 0, 0, 0];
  return [p[0], p[1], p[2], p[3]];
}

export function expectColorNear(
  actual: [number, number, number, number],
  expected: [number, number, number],
  tolerance = 24,
): void {
  expect(Math.abs(actual[0] - expected[0])).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual[1] - expected[1])).toBeLessThanOrEqual(tolerance);
  expect(Math.abs(actual[2] - expected[2])).toBeLessThanOrEqual(tolerance);
  expect(actual[3]).toBe(255);
}
