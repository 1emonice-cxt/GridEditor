import { expect, test } from '@playwright/test';
import {
  chooseColor,
  clickCell,
  dragCells,
  expectCellColor,
  FIXTURES,
  gotoStart,
  newInfinite,
} from './helpers';
import { exportPngViaDownload, parsePixelText } from './io';

test('A10 无限空图自动裁剪给出引导；极远两点导出被提前阻止；框选其中一个点后正常导出', async ({ page }) => {
  await gotoStart(page);
  await newInfinite(page);

  // 空图自动裁剪：提示并禁用导出
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('export-error')).toContainText('没有可导出的内容');
  await expect(page.getByTestId('export-empty-hint')).toBeVisible();
  await expect(page.getByTestId('export-area-mode')).toHaveValue('bounds');
  await expect(page.getByTestId('export-save')).toBeDisabled();
  await expect(page.getByTestId('export-save-header')).toBeDisabled();
  await page.getByTestId('export-back').click();

  // 缩小到 10% 以便同时看到相距 400 格的两点
  for (let i = 0; i < 20; i += 1) {
    if ((await page.getByTestId('zoom-display').innerText()) === '10%') break;
    await page.getByTestId('zoom-out').click();
  }
  await expect(page.getByTestId('zoom-display')).toHaveText('10%');
  await chooseColor(page, 'red');
  await clickCell(page, -200, 0);
  await expectCellColor(page, -200, 0, '#E34D59');
  await chooseColor(page, 'blue');
  await clickCell(page, 200, 0);
  await expectCellColor(page, 200, 0, '#3875BE');

  // 外接矩形跨越 401 列：超出 8192 px 单边上限，分配资源前阻止
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('export-error')).toContainText('超出上限');
  await expect(page.getByTestId('export-save')).toBeDisabled();

  // 自定义范围并框选其中一个点
  await page.getByTestId('export-area-mode').selectOption('custom');
  await page.getByTestId('export-pick-area').click();
  await expect(page.getByTestId('pick-banner')).toBeVisible();
  await dragCells(page, [-202, -2], [-198, 2]);
  await expect(page.getByTestId('pick-banner')).toContainText('5 × 5');
  await page.getByTestId('pick-confirm').click();

  await expect(page.getByTestId('export-error')).toHaveCount(0);
  await expect(page.getByTestId('export-custom-rect')).toContainText('x -202，y -2，宽 5 × 高 5');
  const size = parsePixelText(await page.getByTestId('export-pixel-size').innerText());
  const png = await exportPngViaDownload(page);
  expect(png.width).toBe(size.width);
  expect(png.height).toBe(size.height);
  await page.getByTestId('export-back').click();

  // 导入包含 ±1,000,000 极远点的工程：自动裁剪同样被提前阻止
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByTestId('btn-open').click();
  const chooser = await chooserPromise;
  await chooser.setFiles(FIXTURES.infiniteFar);
  await expect(page.getByTestId('dialog-unsaved')).toBeVisible();
  await page.getByTestId('dialog-discard').click();
  await expect(page.getByTestId('status-size')).toHaveText('无限画布');
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('export-error')).toContainText('超出上限');
  await expect(page.getByTestId('export-save')).toBeDisabled();
});
