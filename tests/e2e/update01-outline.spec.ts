import { expect, test } from '@playwright/test';
import { enableAnnotate, setAnnotateMode } from './updateHelpers';
import { pngRegionRgba, luminance } from './updatePixelHelpers';
import { chooseColor, clickCell, dragCells, gotoStart, newFixed } from './helpers';
import { exportPngViaDownload } from './io';

/**
 * 验收修订 4：导出图中区域文字标注以「深墨色虚线 + 白色衬底」明确标出所属区域，
 * 与是否显示格边框无关，且不遮盖单元格颜色。
 * 几何（默认横向版式、2× 清晰度）：6×4 完整导出、默认格 18/间距 3 → 逻辑 219×161 → 438×322 px；
 * 无右侧文字时网格在左 (48,40)，2× 像素原点 (96,80)；区域 (1,1)-(2,2) → 像素 x 138..216、y 122..200。
 */
test('验收修订：导出 PNG 中区域标注显示深色虚线边界与白色衬底（关闭格边框仍显示）', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 6, 4);
  await chooseColor(page, 'black');
  await clickCell(page, 1, 1);
  await clickCell(page, 2, 1);
  await enableAnnotate(page);
  await setAnnotateMode(page, 'area');
  await dragCells(page, [1, 1], [2, 2]);
  await page.getByTestId('area-text-input').fill('仓库');
  await page.getByTestId('area-confirm').click();

  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('export-pixel-size')).toHaveText('预计像素：438 × 322 px');
  const png = await exportPngViaDownload(page);
  expect([png.width, png.height]).toEqual([438, 322]);

  const countBy = (rows: number[][][], pred: (rgb: number[]) => boolean): number =>
    rows.reduce((n, row) => n + row.filter(pred).length, 0);
  const isDark = (rgb: number[]): boolean => luminance(rgb) < 120;
  const isBright = (rgb: number[]): boolean => luminance(rgb) > 180;

  // 上边界：黑色格上可见白色衬底（第 126 行位于深色虚线下方，仅剩衬底边缘）
  const topHalo = await pngRegionRgba(page, png.buffer, { x: 138, y: 126, w: 78, h: 1 });
  const haloCount = countBy(topHalo, isBright);
  expect(haloCount).toBeGreaterThan(12);
  // 虚线之间的间隙以及衬底下方的格子内部仍是黑色（不遮盖底色；文字从区域顶部约 10px 以下开始，采样避开圆角与格间隙）
  const interior = await pngRegionRgba(page, png.buffer, { x: 150, y: 132, w: 20, h: 1 });
  expect(countBy(interior, isBright)).toBe(0);

  // 下边界：白色格上可见深色虚线，既有线段也有间隙；区域外的同一水平线没有边界
  const bottom = await pngRegionRgba(page, png.buffer, { x: 138, y: 198, w: 78, h: 1 });
  const dashCount = countBy(bottom, isDark);
  expect(dashCount).toBeGreaterThan(16);
  expect(dashCount).toBeLessThan(70);
  const outsideLeft = await pngRegionRgba(page, png.buffer, { x: 98, y: 198, w: 28, h: 1 });
  expect(countBy(outsideLeft, isDark)).toBe(0);
  const outsideRight = await pngRegionRgba(page, png.buffer, { x: 224, y: 198, w: 28, h: 1 });
  expect(countBy(outsideRight, isDark)).toBe(0);

  // 关闭格边框后区域虚线边界仍清晰存在（边界属于标注，不依赖格边框开关）
  await page.getByTestId('export-back').click();
  await page.getByTestId('btn-export').click();
  await page.getByTestId('export-show-border').uncheck();
  const png2 = await exportPngViaDownload(page);
  const bottom2 = await pngRegionRgba(page, png2.buffer, { x: 138, y: 198, w: 78, h: 1 });
  const dashCount2 = countBy(bottom2, isDark);
  expect(dashCount2).toBeGreaterThan(16);
  expect(dashCount2).toBeLessThan(70);
});
