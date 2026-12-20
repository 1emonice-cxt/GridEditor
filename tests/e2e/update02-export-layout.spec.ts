import { expect, test } from '@playwright/test';
import { chooseColor, clickCell, gotoStart, newFixed } from './helpers';
import { exportPngViaDownload, parsePixelText, saveProjectViaDownload } from './io';
import { parseGridJson } from './io';

test('导出：默认图左文右横向版式与 2× 清晰度；可切换纵向与清晰度倍率，预计像素与 PNG 一致', async ({
  page,
}) => {
  await gotoStart(page);
  await newFixed(page, 8, 5);
  await chooseColor(page, 'green-light');
  await clickCell(page, 1, 1);
  await clickCell(page, 2, 1);
  await chooseColor(page, 'red');
  await clickCell(page, 4, 3);

  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('export-layout')).toHaveValue('horizontal');
  await expect(page.getByTestId('export-scale')).toHaveValue('2');
  await page.getByTestId('export-title').fill('横向版式示例');
  await page.getByTestId('export-desc').fill('网格在左，注释与图例在右');
  await page.getByTestId('export-signature').fill('— 示例署名 —');
  await page.getByTestId('legend-label-green-light').fill('草地');
  await page.getByTestId('legend-label-red').fill('红线');

  const readSize = async (): Promise<{ width: number; height: number }> =>
    parsePixelText(await page.getByTestId('export-pixel-size').innerText());
  const sizeH2 = await readSize();
  expect(sizeH2.width).toBeGreaterThan(sizeH2.height);
  const pngH2 = await exportPngViaDownload(page);
  expect([pngH2.width, pngH2.height]).toEqual([sizeH2.width, sizeH2.height]);

  // 切换到纵向版式：图片变为更高的纵向排版
  await page.getByTestId('export-layout').selectOption('vertical');
  const sizeV2 = await readSize();
  expect(sizeV2.height).toBeGreaterThan(sizeV2.width);
  expect(sizeV2.width).toBeLessThan(sizeH2.width);
  const pngV2 = await exportPngViaDownload(page);
  expect([pngV2.width, pngV2.height]).toEqual([sizeV2.width, sizeV2.height]);

  // 切回横向，比较清晰度倍率：1× / 2× / 3× 像素严格成比例，且均为真实重绘输出
  await page.getByTestId('export-layout').selectOption('horizontal');
  await page.getByTestId('export-scale').selectOption('1');
  const size1 = await readSize();
  expect(size1).toEqual({ width: sizeH2.width / 2, height: sizeH2.height / 2 });
  const png1 = await exportPngViaDownload(page);
  expect([png1.width, png1.height]).toEqual([size1.width, size1.height]);
  await page.getByTestId('export-scale').selectOption('3');
  const size3 = await readSize();
  expect(size3).toEqual({ width: size1.width * 3, height: size1.height * 3 });
  const png3 = await exportPngViaDownload(page);
  expect([png3.width, png3.height]).toEqual([size3.width, size3.height]);
  expect(png3.buffer.length).toBeGreaterThan(png1.buffer.length);

  // 版式与清晰度写入工程文件
  await page.getByTestId('export-back').click();
  const saved = await saveProjectViaDownload(page, 'save');
  const json = parseGridJson(saved.text);
  expect(json.export.layout).toBe('horizontal');
  expect(json.export.scale).toBe(3);
});

test('导出：清晰度倍率计入像素上限，超出时阻止导出并提示缩小清晰度', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 10, 10);
  await page.getByTestId('btn-export').click();
  await page.getByTestId('export-cell-size').fill('300');
  await page.getByTestId('export-gap').fill('0');
  // 默认 2×：逻辑 3096×3080 → 6192×6160 超出 1600 万像素上限
  await expect(page.getByTestId('export-pixel-error')).toContainText('超出上限');
  await expect(page.getByTestId('export-pixel-error')).toContainText('清晰度 2×');
  await expect(page.getByTestId('export-save')).toBeDisabled();
  // 降为 1× 可导出
  await page.getByTestId('export-scale').selectOption('1');
  await expect(page.getByTestId('export-pixel-size')).toHaveText('预计像素：3096 × 3080 px');
  await expect(page.getByTestId('export-save')).toBeEnabled();
});
