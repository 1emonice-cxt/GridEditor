import { expect, test } from '@playwright/test';
import { chooseColor, clickCell, expectCellColor, gotoStart, newFixed } from './helpers';

test('A12 全局替换的图例说明继承、撤销还原与手动改名保护', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 6, 4);
  await chooseColor(page, 'red');
  await clickCell(page, 0, 0);
  await clickCell(page, 1, 0);
  await chooseColor(page, 'blue');
  await clickCell(page, 0, 1);

  await page.getByTestId('btn-export').click();
  await page.getByTestId('legend-label-red').fill('源说明');
  await page.getByTestId('export-back').click();
  await page.getByTestId('tool-select').click(); // 无选区

  // 1) 目标色无说明，源色全图消失 → 复制说明
  await page.getByTestId('replace-source').selectOption('red');
  await page.getByTestId('replace-target').selectOption('blue');
  await expect(page.getByTestId('replace-info')).toContainText('预计替换 2 格');
  await page.getByTestId('replace-confirm').click();
  await expectCellColor(page, 0, 0, '#3875BE');
  await expectCellColor(page, 1, 0, '#3875BE');
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('legend-label-blue')).toHaveValue('源说明');
  await page.getByTestId('export-back').click();

  // 2) 撤销还原颜色与自动复制的说明
  await page.getByTestId('btn-undo').click();
  await expectCellColor(page, 0, 0, '#E34D59');
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('legend-label-blue')).toHaveValue('');
  // 3) 目标已有说明 → 保留目标说明，不复制
  await page.getByTestId('legend-label-blue').fill('目标原说明');
  await page.getByTestId('export-back').click();
  await page.getByTestId('replace-source').selectOption('red');
  await page.getByTestId('replace-target').selectOption('blue');
  await page.getByTestId('replace-confirm').click();
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('legend-label-blue')).toHaveValue('目标原说明');
  await page.getByTestId('export-back').click();
  await page.getByTestId('btn-undo').click();
  await expectCellColor(page, 0, 0, '#E34D59');

  // 4) 自动复制后用户手动改名，再撤销：不覆盖手动改名
  await page.getByTestId('btn-export').click();
  await page.getByTestId('legend-label-blue').fill('');
  await page.getByTestId('export-back').click();
  await page.getByTestId('replace-source').selectOption('red');
  await page.getByTestId('replace-target').selectOption('blue');
  await page.getByTestId('replace-confirm').click();
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('legend-label-blue')).toHaveValue('源说明');
  await page.getByTestId('legend-label-blue').fill('手动改名');
  await page.getByTestId('export-back').click();
  await page.getByTestId('btn-undo').click();
  await expectCellColor(page, 0, 0, '#E34D59');
  await expectCellColor(page, 1, 0, '#E34D59');
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('legend-label-blue')).toHaveValue('手动改名');
});
