import { expect, test } from '@playwright/test';
import { gotoStart, newFixed } from './helpers';
import {
  exportPngViaDownload,
  parseGridJson,
  parsePixelText,
  saveProjectViaDownload,
} from './io';
import {
  clickVertex,
  enableMark,
  expectColorNear,
  pngPixel,
} from './update02-markHelpers';
import { luminance, pngRegionRgba } from './updatePixelHelpers';

test('标记图例：导出面板编辑标记说明、显示/隐藏、数量与导出 PNG 圆点图例及设置持久化', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 6, 4);
  await enableMark(page);
  // 红色 2 个、蓝色 1 个标记；无有色格、无文字
  await clickVertex(page, 2, 1);
  await clickVertex(page, 1, 3);
  await page.getByTestId('mark-swatch-blue').click();
  await clickVertex(page, 3, 2);

  // 未填写任何说明时：导出不占空间（横向 6×4 无右侧文字 → 逻辑 219×161 → 2× 438×322）
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('export-pixel-size')).toHaveText('预计像素：438 × 322 px');
  await expect(page.getByTestId('mark-legend-row-red')).toContainText('2 个');
  await expect(page.getByTestId('mark-legend-row-blue')).toContainText('1 个');
  await expect(page.getByTestId('mark-legend-row-green-dark')).toContainText('未使用');
  const readSize = async (): Promise<{ width: number; height: number }> =>
    parsePixelText(await page.getByTestId('export-pixel-size').innerText());
  const base = await readSize();

  // 填写两条标记说明：右侧出现标记图例，宽度增加、高度仍由网格决定
  await page.getByTestId('mark-legend-label-red').fill('资源点');
  await page.getByTestId('mark-legend-label-blue').fill('出入口');
  const withLabels = await readSize();
  expect(withLabels.width).toBeGreaterThan(base.width);
  expect(withLabels.height).toBe(base.height);

  // 关闭“显示图例”后标记图例整体不输出，恢复紧凑尺寸
  await page.getByTestId('export-show-legend').uncheck();
  expect(await readSize()).toEqual(base);
  await page.getByTestId('export-show-legend').check();
  expect(await readSize()).toEqual(withLabels);

  // 开启数量：宽度继续增加（数量右对齐在标记图例列内）
  await page.getByTestId('export-show-counts').check();
  const withCounts = await readSize();
  expect(withCounts.width).toBeGreaterThan(withLabels.width);
  expect(withCounts.height).toBe(base.height);

  // 隐藏红色标记图例项：仅输出蓝色一项，第一行圆点色块变为蓝色，且不再有第二行
  await page.getByTestId('mark-legend-visible-red').click();
  await expect(page.getByTestId('mark-legend-visible-red')).toHaveAttribute('aria-pressed', 'false');
  const onlyBlue = await readSize();
  expect(onlyBlue.width).toBe(withCounts.width);
  expect(onlyBlue.height).toBe(base.height);
  const pngBlueOnly = await exportPngViaDownload(page);
  expect([pngBlueOnly.width, pngBlueOnly.height]).toEqual([onlyBlue.width, onlyBlue.height]);
  // 行 1 圆点色块中心：网格 6×4 逻辑宽 123 → 右列 x 逻辑 48+123+28=199；行 1 逻辑 y=43，中心 (210,54) → 2× 像素 (420,108)
  expectColorNear(await pngPixel(page, pngBlueOnly.buffer, 420, 108), [56, 117, 190]);
  // 原第二行位置（逻辑 y=81..103 → 像素 184）应为背景色
  const empty = await pngPixel(page, pngBlueOnly.buffer, 420, 184);
  expectColorNear(empty, [250, 250, 242], 8);

  // 恢复显示红色：两行圆点图例分别输出，导出 PNG 像素核对红/蓝圆点与说明文字
  await page.getByTestId('mark-legend-visible-red').click();
  await expect(page.getByTestId('mark-legend-visible-red')).toHaveAttribute('aria-pressed', 'true');
  expect(await readSize()).toEqual(withCounts);
  const png = await exportPngViaDownload(page);
  expect([png.width, png.height]).toEqual([withCounts.width, withCounts.height]);
  expectColorNear(await pngPixel(page, png.buffer, 420, 108), [227, 77, 89]);
  expectColorNear(await pngPixel(page, png.buffer, 420, 184), [56, 117, 190]);
  // 圆点色块为圆形、说明文字在右侧：说明区域（逻辑 x≥235、第一行）存在深色文字像素
  const labelRegion = await pngRegionRgba(page, png.buffer, { x: 470, y: 82, w: 140, h: 42 });
  let darkText = 0;
  for (const row of labelRegion) for (const rgb of row) if (luminance(rgb) < 120) darkText += 1;
  expect(darkText).toBeGreaterThan(20);

  // 切换到纵向版式仍正常输出标记图例（标记图例排在网格下方，图片更高；预计像素与 PNG 尺寸一致）
  await page.getByTestId('export-layout').selectOption('vertical');
  const vertical = await readSize();
  expect(vertical.height).toBeGreaterThan(withCounts.height);
  const pngVertical = await exportPngViaDownload(page);
  expect([pngVertical.width, pngVertical.height]).toEqual([vertical.width, vertical.height]);
  await page.getByTestId('export-layout').selectOption('horizontal');

  // 标记图例说明、显示开关与数量设置写入工程文件
  await page.getByTestId('export-back').click();
  const saved = await saveProjectViaDownload(page, 'saveAs');
  const json = parseGridJson(saved.text);
  expect(json.export.showCounts).toBe(true);
  expect(json.export.layout).toBe('horizontal');
  expect(json.legend.find((l) => l.colorId === 'red')).toMatchObject({
    markLabel: '资源点',
    markVisible: true,
  });
  expect(json.legend.find((l) => l.colorId === 'blue')).toMatchObject({
    markLabel: '出入口',
    markVisible: true,
  });
});
