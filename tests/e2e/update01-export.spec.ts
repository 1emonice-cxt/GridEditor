import { expect, test } from '@playwright/test';
import { enableAnnotate, setAnnotateMode, setStampChar } from './updateHelpers';
import { pngRegionStats } from './updatePixelHelpers';
import { cellPoint, clickCell, dragCells, gotoStart, newFixed, newInfinite } from './helpers';
import { exportPngViaDownload, parsePixelText } from './io';

test('U10 纯文字自动裁剪（含负坐标）、隐藏空白仍显示标注、透明背景与自定义范围只裁切', async ({ page }) => {
  // 无限图纸纯文字（无任何有色格、负坐标）
  await gotoStart(page);
  await newInfinite(page);
  await enableAnnotate(page);
  await setStampChar(page, '★');
  await clickCell(page, -1, -1);
  await setAnnotateMode(page, 'area');
  await dragCells(page, [-3, -2], [-2, -1]);
  await page.getByTestId('area-text-input').fill('负坐标区域');
  await page.getByTestId('area-confirm').click();
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('export-preview-canvas')).toBeVisible();
  await expect(page.getByTestId('export-range-info')).toContainText('x -3，y -2，3 × 2 格');
  // 默认横向版式（无右侧文字时宽度随网格收紧）与 2× 清晰度：逻辑 156×119 → 312×238
  await expect(page.getByTestId('export-pixel-size')).toHaveText('预计像素：312 × 238 px');
  const p1 = await exportPngViaDownload(page);
  expect(p1.width).toBe(312);
  expect(p1.height).toBe(238);
  const s1 = await pngRegionStats(page, p1.buffer, { x: 96, y: 80, w: 120, h: 78 });
  expect(s1.nonBg).toBeGreaterThan(10);
  await page.getByTestId('export-back').click();

  // 固定图纸：隐藏空白 / 透明背景（逻辑 114×98 → 2× 228×196）
  await page.getByTestId('btn-close-project').click();
  await expect(page.getByTestId('dialog-unsaved')).toBeVisible();
  await page.getByTestId('dialog-discard').click();
  await newFixed(page, 6, 2);
  await enableAnnotate(page);
  await setStampChar(page, '★');
  await clickCell(page, 0, 1);
  await page.getByTestId('btn-export').click();
  await page.getByTestId('export-area-mode').selectOption('bounds');
  await expect(page.getByTestId('export-range-info')).toContainText('x 0，y 1，1 × 1 格');
  await page.getByTestId('export-show-blank').uncheck();
  await page.getByTestId('export-show-border').uncheck();
  await page.getByTestId('export-bg-transparent').check();
  const p2 = await exportPngViaDownload(page);
  const s2 = await pngRegionStats(page, p2.buffer, { x: 96, y: 80, w: 36, h: 36 });
  expect(s2.nonBg).toBeGreaterThan(6);
  const corner = await pngRegionStats(page, p2.buffer, { x: 0, y: 0, w: 4, h: 4 });
  expect(corner.nonTransparent).toBe(0);
  await page.getByTestId('export-back').click();

  // 区域文字位于 4×1 区域 (1,0)-(4,0)，自定义范围只裁切最左一格（不重排/不重新居中）
  await setAnnotateMode(page, 'area');
  await dragCells(page, [1, 0], [4, 0]);
  await page.getByTestId('area-text-input').fill('A');
  await page.getByTestId('area-confirm').click();
  await page.getByTestId('btn-export').click();
  await page.getByTestId('export-area-mode').selectOption('custom');
  await page.getByTestId('export-pick-area').click();
  await expect(page.getByTestId('pick-banner')).toBeVisible();
  const a = await cellPoint(page, 1, 0);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.getByTestId('pick-banner')).toContainText('1 × 1');
  await page.getByTestId('pick-confirm').click();
  await expect(page.getByTestId('export-custom-rect')).toContainText('x 1，y 0，宽 1 × 高 1');
  await page.getByTestId('export-show-blank').uncheck();
  await page.getByTestId('export-show-border').uncheck();
  await page.getByTestId('export-show-legend').uncheck();
  const cropSize = parsePixelText(await page.getByTestId('export-pixel-size').innerText());
  expect(cropSize).toEqual({ width: 228, height: 196 });
  const p3 = await exportPngViaDownload(page);
  expect([p3.width, p3.height]).toEqual([228, 196]);
  // 裁切后单元格内部保持空白（文字按完整 4×1 区域居中排版，被裁到范围外）
  const s3 = await pngRegionStats(page, p3.buffer, { x: 110, y: 98, w: 12, h: 12 });
  expect(s3.nonBg).toBe(0);
  // 区域左边界落在裁切范围内：显示深色虚线（新版导出为区域标注绘制边界）
  const edge = await pngRegionStats(page, p3.buffer, { x: 96, y: 82, w: 6, h: 32 });
  expect(edge.nonBg).toBeGreaterThan(2);
});
