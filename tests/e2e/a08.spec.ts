import { expect, test } from '@playwright/test';
import { chooseColor, dragCells, gotoStart, newFixed } from './helpers';
import { exportPngViaDownload, parsePixelText } from './io';

test('A08 导出面板：长注释换行不截断；隐藏空白/关闭边框；署名留空收起；透明背景；每次一张 PNG', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 8, 6);
  await chooseColor(page, 'red');
  await dragCells(page, [0, 3], [7, 3]);
  await chooseColor(page, 'green-light');
  await dragCells(page, [4, 0], [4, 5]);

  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('export-preview-canvas')).toBeVisible();
  await page.getByTestId('export-title').fill('虫场 3.4');
  await page.getByTestId('export-desc').fill('8 × 6 · 每格 12px · 十字形地块');
  await page.getByTestId('legend-label-red').fill('草地中线');
  await page.getByTestId('legend-label-green-light').fill('第三层绿地 · 浅绿');

  const pixelText = async (): Promise<string> => page.getByTestId('export-pixel-size').innerText();
  const h0 = parsePixelText(await pixelText()).height;

  // 长注释含多行与中英文数字符号：自动换行、高度增加且无截断错误
  const longDesc =
    '这是一段很长的中文说明，用于验证自动换行且不截断；包含中文、English、123 与符号！'.repeat(3) +
    '\n第二行：— 说明 —';
  await page.getByTestId('export-desc').fill(longDesc);
  const hLong = parsePixelText(await pixelText()).height;
  expect(hLong).toBeGreaterThan(h0);
  await expect(page.getByTestId('export-error')).toHaveCount(0);

  // 署名留空不占空间；填写后右侧文字列增加 24（块间距）+ 32（署名行高），默认 2× 清晰度 → 像素增加 112
  await page.getByTestId('export-desc').fill('短注释');
  const hNoSig = parsePixelText(await pixelText()).height;
  await page.getByTestId('export-signature').fill('示例署名');
  const hSig = parsePixelText(await pixelText()).height;
  expect(hSig - hNoSig).toBe((24 + 32) * 2);
  await page.getByTestId('export-signature').fill('');
  expect(parsePixelText(await pixelText()).height).toBe(hNoSig);

  // 数量显示与图例过滤
  await page.getByTestId('export-show-counts').check();
  await expect(page.getByTestId('legend-row-red')).toContainText('7 格');
  await expect(page.getByTestId('legend-row-green-light')).toContainText('6 格');
  await page.getByTestId('legend-label-green-light').fill(''); // 未填写说明默认不输出

  // 隐藏空白与关闭边框不改变导出尺寸
  await page.getByTestId('export-show-blank').uncheck();
  await page.getByTestId('export-show-border').uncheck();
  const size = parsePixelText(await pixelText());
  const png = await exportPngViaDownload(page);
  expect(png.fileName).toBe('未命名工程.png');
  expect(png.width).toBe(size.width);
  expect(png.height).toBe(size.height);
  expect(png.buffer.subarray(1, 4).toString('ascii')).toBe('PNG');

  // 启用编辑辅助线后再次导出：PNG 字节与之前完全一致，证明辅助线不进入成图
  await page.getByTestId('export-back').click();
  await page.getByTestId('guide-v').click();
  await page.getByTestId('guide-h').click();
  await expect(page.getByTestId('guide-v')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('btn-export').click();
  const sizeGuide = parsePixelText(await pixelText());
  const pngGuide = await exportPngViaDownload(page);
  expect(pngGuide.width).toBe(sizeGuide.width);
  expect(pngGuide.height).toBe(sizeGuide.height);
  expect(pngGuide.buffer.equals(png.buffer)).toBe(true);
  await page.getByTestId('export-back').click();

  // 透明背景：预览左上角 alpha 为 0，导出尺寸不变
  await page.getByTestId('btn-export').click();
  await page.getByTestId('export-bg-transparent').check();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const c = document.querySelector('[data-testid="export-preview-canvas"]') as HTMLCanvasElement;
        const ctx = c.getContext('2d');
        return ctx ? ctx.getImageData(0, 0, 1, 1).data[3] : -1;
      }),
    )
    .toBe(0);
  expect(parsePixelText(await pixelText()).height).toBe(size.height);
  const pngTransparent = await exportPngViaDownload(page);
  expect(pngTransparent.width).toBe(size.width);
  expect(pngTransparent.height).toBe(size.height);
  await page.getByTestId('export-bg-transparent').uncheck();

  // 重新勾选空白与边框、清空注释后导出仍为单张 PNG
  await page.getByTestId('export-show-blank').check();
  await page.getByTestId('export-show-border').check();
  await page.getByTestId('export-desc').fill('');
  const size2 = parsePixelText(await pixelText());
  const png2 = await exportPngViaDownload(page);
  expect(png2.width).toBe(size2.width);
  expect(png2.height).toBe(size2.height);
});
