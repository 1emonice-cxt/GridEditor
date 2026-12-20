import { expect, test } from '@playwright/test';
import { rightClickCell, saveJson } from './updateHelpers';
import { cellPixelStats, luminance, verticalGridLineRgb } from './updatePixelHelpers';
import { chooseColor, clickCell, dragCells, gotoStart, newFixed } from './helpers';

test('U06 区域弱化内部网格并在删除后恢复；区域不截获其他工具对底色的操作', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 8, 2);
  await expect(page.getByTestId('tool-annotate')).toBeVisible();

  await page.getByTestId('tool-annotate').click();
  await page.getByTestId('annotate-mode-area').click();
  await dragCells(page, [2, 0], [3, 0]);
  await page.getByTestId('area-text-input').fill('中');
  await page.getByTestId('area-confirm').click();
  await expect.poll(async () => (await cellPixelStats(page, 2, 0)).dark).toBeGreaterThan(3);

  const insideBefore = luminance(await verticalGridLineRgb(page, 3, 0, 0.035));
  const outside = luminance(await verticalGridLineRgb(page, 1, 0, 0.035));
  expect(insideBefore).toBeGreaterThan(outside + 10);

  await rightClickCell(page, 2, 0);
  const docAfterDelete = await saveJson(page);
  expect(docAfterDelete.annotations.areas).toHaveLength(0);
  const insideAfterDelete = luminance(await verticalGridLineRgb(page, 3, 0, 0.035));
  expect(insideAfterDelete).toBeLessThan(insideBefore - 10);
  expect(Math.abs(insideAfterDelete - outside)).toBeLessThan(8);

  await page.getByTestId('btn-undo').click();
  await page.getByTestId('tool-brush').click();
  await chooseColor(page, 'red');
  await clickCell(page, 2, 0);
  await chooseColor(page, 'blue');
  await clickCell(page, 3, 0);
  expect((await cellPixelStats(page, 2, 0)).red).toBeGreaterThan(300);
  expect((await cellPixelStats(page, 3, 0)).blue).toBeGreaterThan(300);
  const docAfterPaint = await saveJson(page);
  expect(docAfterPaint.annotations.areas).toHaveLength(1);
  expect(docAfterPaint.cells).toContainEqual([2, 0, 'red']);
  expect(docAfterPaint.cells).toContainEqual([3, 0, 'blue']);
});
