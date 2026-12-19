import { expect, test } from '@playwright/test';
import { chooseColor, clickCell, dragCells, expectCellColor, gotoStart, newFixed } from './helpers';
import { exportPngViaDownload, parseGridJson, parsePixelText, saveProjectViaDownload } from './io';

test('A09 选中 3 红替换为蓝 → 7 红 5 蓝；仅导出这 3 格只出现蓝色图例计数 3；撤销恢复', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 10, 2);
  await chooseColor(page, 'red');
  await dragCells(page, [0, 0], [9, 0], 4);
  await chooseColor(page, 'blue');
  await clickCell(page, 0, 1);
  await clickCell(page, 1, 1);
  await expectCellColor(page, 9, 0, '#E34D59');
  await expectCellColor(page, 1, 1, '#3875BE');

  // 图例说明
  await page.getByTestId('btn-export').click();
  await page.getByTestId('legend-label-red').fill('红块');
  await page.getByTestId('legend-label-blue').fill('蓝块');
  await expect(page.getByTestId('legend-row-red')).toContainText('10 格');
  await page.getByTestId('export-back').click();

  // 框选 3 个红格并局部替换
  await page.getByTestId('tool-select').click();
  await dragCells(page, [0, 0], [2, 0]);
  await expect(page.getByTestId('status-selection')).toHaveText('选区 3 × 1');
  await expect(page.getByTestId('replace-source')).toHaveValue('red');
  await page.getByTestId('replace-target').selectOption('blue');
  await expect(page.getByTestId('replace-info')).toContainText('预计替换 3 格');
  await page.getByTestId('replace-confirm').click();
  await expectCellColor(page, 0, 0, '#3875BE');
  await expectCellColor(page, 2, 0, '#3875BE');
  await expectCellColor(page, 3, 0, '#E34D59');
  await expectCellColor(page, 3, 1, '#FFFFFF');

  const saved = await saveProjectViaDownload(page, 'save');
  const parsed = parseGridJson(saved.text);
  expect(parsed.cells.filter((c) => c[2] === 'red')).toHaveLength(7);
  expect(parsed.cells.filter((c) => c[2] === 'blue')).toHaveLength(5);

  // 导出：仅框选这 3 格 → 图例只含蓝色，计数 3
  await page.getByTestId('btn-export').click();
  await page.getByTestId('export-area-mode').selectOption('custom');
  await expect(page.getByTestId('export-custom-rect')).toContainText('x 0，y 0，宽 3 × 高 1');
  await page.getByTestId('export-show-counts').check();
  await expect(page.getByTestId('legend-row-red')).toContainText('未使用');
  await expect(page.getByTestId('legend-row-blue')).toContainText('3 格');
  const size = parsePixelText(await page.getByTestId('export-pixel-size').innerText());
  const png = await exportPngViaDownload(page);
  expect(png.width).toBe(size.width);
  expect(png.height).toBe(size.height);
  expect(png.fileName).toBe('未命名工程.png');

  // 撤销替换恢复原分布（选区蒙层仍在，红色采样放宽容差）
  await page.getByTestId('export-back').click();
  await page.keyboard.press('Control+z');
  await expectCellColor(page, 0, 0, '#E34D59', 48);
  await expectCellColor(page, 2, 0, '#E34D59', 48);
  await expectCellColor(page, 3, 0, '#E34D59');
  await expectCellColor(page, 0, 1, '#3875BE');
});
