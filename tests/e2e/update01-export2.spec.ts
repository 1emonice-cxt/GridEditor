import { expect, test } from '@playwright/test';
import { enableAnnotate, saveJson, setStampChar } from './updateHelpers';
import { pngRegionRgba, pngRegionStats } from './updatePixelHelpers';
import { chooseColor, clickCell, gotoStart, newFixed } from './helpers';
import { exportPngViaDownload, parsePixelText } from './io';

test('U10 图例与数量只统计有色格、字体色不进入图例；预览与真实 PNG 尺寸一致', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 4, 2);
  await chooseColor(page, 'red');
  await clickCell(page, 0, 0);
  await clickCell(page, 1, 0);
  await enableAnnotate(page);
  await page.getByTestId('annotation-color-custom').click();
  await page.getByTestId('annotation-color-hex').fill('#00ff66');
  await setStampChar(page, '★');
  await clickCell(page, 2, 0);
  const doc = await saveJson(page);
  expect(doc.annotations.cells[0]).toMatchObject({
    x: 2,
    y: 0,
    text: '★',
    colorMode: 'custom',
    color: '#00FF66',
  });

  await page.getByTestId('btn-export').click();
  await page.getByTestId('legend-label-red').fill('红色方块');
  await page.getByTestId('export-show-counts').check();
  await expect(page.getByTestId('legend-row-red')).toContainText('2 格');
  await expect(page.locator('[data-testid^="legend-row-"]')).toHaveCount(16);
  // 字体色 #00FF66 不是调色盘颜色，不应出现在图例行中
  const legendText = await page.getByTestId('legend-list').innerText();
  expect(legendText).not.toContain('00FF66');
  const size = parsePixelText(await page.getByTestId('export-pixel-size').innerText());
  const png = await exportPngViaDownload(page);
  expect(png.width).toBe(size.width);
  expect(png.height).toBe(size.height);
  // 默认横向版式 + 2×：网格位于左侧 (96,80)px，图例位于右列（逻辑 x=157 → 314px）
  const legendSwatch = await pngRegionStats(page, png.buffer, { x: 322, y: 94, w: 24, h: 24 }, [255, 255, 255]);
  expect(legendSwatch.nonBg).toBeGreaterThan(20);
  // 单格标注位于格 (2,0)：逻辑 x 90..108、y 40..58 → 2× 像素 180..216、80..116，自定义字体色 #00FF66
  const textCell = await pngRegionRgba(page, png.buffer, { x: 184, y: 84, w: 32, h: 28 });
  let green = 0;
  for (const row of textCell) {
    for (const [r, g, b] of row) {
      if (g > 190 && r < 130 && b < 170) green += 1;
    }
  }
  expect(green).toBeGreaterThan(6);
});
