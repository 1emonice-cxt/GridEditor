import { expect, test } from '@playwright/test';
import { enableAnnotate, rightClickCell, saveJson, setAnnotateMode } from './updateHelpers';
import { cellPixelStats, verticalGridLineRgb } from './updatePixelHelpers';
import { chooseColor, clickCell, dragCells, gotoStart, newFixed } from './helpers';

test('验收修订：已确认区域标注在编辑画布显示清晰薄荷绿边界，删除后恢复普通网格', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 8, 2);
  await enableAnnotate(page);
  await setAnnotateMode(page, 'area');
  await dragCells(page, [2, 0], [3, 0]);
  await page.getByTestId('area-text-input').fill('中');
  await page.getByTestId('area-confirm').click();

  const boundary = await verticalGridLineRgb(page, 2, 0, 0.5);
  const outside = await verticalGridLineRgb(page, 1, 0, 0.5);
  const rightBoundary = await verticalGridLineRgb(page, 4, 0, 0.5);
  expect(boundary[1] - boundary[0]).toBeGreaterThan(35);
  expect(boundary[1]).toBeGreaterThan(120);
  expect(rightBoundary[1] - rightBoundary[0]).toBeGreaterThan(35);
  expect(outside[1] - outside[0]).toBeLessThan(25);

  await rightClickCell(page, 2, 0);
  const after = await verticalGridLineRgb(page, 2, 0, 0.5);
  expect(after[1] - after[0]).toBeLessThan(25);
  const doc = await saveJson(page);
  expect(doc.annotations.areas).toHaveLength(0);
});

test('验收修订：标注工作区隐藏笔刷调色盘与颜色替换；手动字体色使用色块调色盘', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 5, 4);
  // 先绘制一格颜色，使替换面板具备可用源色
  await chooseColor(page, 'red');
  await clickCell(page, 4, 2);
  await enableAnnotate(page);
  await expect(page.getByTestId('swatch-red')).toHaveCount(0);
  await expect(page.getByTestId('replace-confirm')).toHaveCount(0);
  await expect(page.getByTestId('extend-confirm')).toHaveCount(1);

  await page.getByTestId('annotation-color-custom').click();
  await expect(page.getByTestId('annotation-swatch-red')).toBeVisible();
  await page.getByTestId('annotation-swatch-red').click();
  await expect(page.getByTestId('annotation-swatch-red')).toHaveAttribute('aria-pressed', 'true');
  await clickCell(page, 1, 1);
  const doc = await saveJson(page);
  expect(doc.annotations.cells[0]).toMatchObject({
    x: 1,
    y: 1,
    text: '★',
    colorMode: 'custom',
    color: '#E34D59',
  });
  await expect.poll(async () => (await cellPixelStats(page, 1, 1)).red).toBeGreaterThan(3);

  // 切回笔刷/选区工具后，笔刷调色盘与颜色替换恢复显示
  await page.getByTestId('tool-brush').click();
  await expect(page.getByTestId('swatch-red')).toBeVisible();
  await expect(page.getByTestId('replace-confirm')).toBeVisible();
  await expect(page.getByTestId('annotation-swatch-red')).toHaveCount(0);
  await page.getByTestId('tool-select').click();
  await expect(page.getByTestId('swatch-red')).toBeVisible();
  await expect(page.getByTestId('replace-confirm')).toBeVisible();
});
