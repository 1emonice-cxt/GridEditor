import { expect, test } from '@playwright/test';
import { cellPoint, gotoStart, newFixed } from './helpers';
import { exportPngViaDownload, parsePixelText, saveProjectViaDownload } from './io';

const VIEWPORTS = [
  { width: 1366, height: 768 },
  { width: 1920, height: 1080 },
];

for (const vp of VIEWPORTS) {
  test(`A13 作者署名在起始页与编辑器右下角完整显示且位置稳定 (${vp.width}×${vp.height})`, async ({ page }) => {
    await page.setViewportSize(vp);
    await gotoStart(page);
    const startSig = page.getByTestId('author-signature-start');
    await expect(startSig).toHaveText('レモン氷');
    const sb = await startSig.boundingBox();
    expect(sb).not.toBeNull();
    expect(sb!.x).toBeGreaterThan(vp.width * 0.7);
    expect(sb!.y).toBeGreaterThan(vp.height - 90);
    expect(sb!.x + sb!.width).toBeLessThanOrEqual(vp.width);
    expect(sb!.y + sb!.height).toBeLessThanOrEqual(vp.height);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);

    await newFixed(page, 10, 10);
    const edSig = page.getByTestId('author-signature-editor');
    await expect(edSig).toHaveText('レモン氷');
    const eb = await edSig.boundingBox();
    expect(eb).not.toBeNull();
    expect(eb!.x).toBeGreaterThan(vp.width * 0.7);
    expect(eb!.x + eb!.width).toBeLessThanOrEqual(vp.width);
    expect(eb!.y + eb!.height).toBeLessThanOrEqual(vp.height);

    // 全部工具可访问、无横向溢出
    for (const id of [
      'tool-brush',
      'tool-eraser',
      'tool-select',
      'tool-pan',
      'guide-h',
      'guide-v',
      'btn-undo',
      'btn-redo',
      'btn-save',
      'btn-save-as',
      'btn-export',
      'zoom-in',
      'zoom-out',
      'zoom-fit',
      'zoom-center',
      'zoom-display',
    ]) {
      await expect(page.getByTestId(id)).toBeVisible();
    }
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
    ).toBeLessThanOrEqual(0);

    // 缩放与平移不改变署名位置
    await page.getByTestId('zoom-in').click();
    await page.getByTestId('zoom-out').click();
    await page.getByTestId('tool-pan').click();
    const p1 = await cellPoint(page, 5, 5);
    await page.mouse.move(p1.x, p1.y);
    await page.mouse.down();
    await page.mouse.move(p1.x + 50, p1.y + 20, { steps: 3 });
    await page.mouse.up();
    expect(await edSig.boundingBox()).toEqual(eb);

    // 切换工程后位置稳定；起始页署名仍完整
    await page.getByTestId('btn-close-project').click();
    await expect(startSig).toBeVisible();
    const sb2 = await startSig.boundingBox();
    expect(sb2).toEqual(sb);
    await newFixed(page, 4, 4);
    expect(await edSig.boundingBox()).toEqual(eb);

    // 导出：留空署名不占空间；填写用户署名仅显示用户内容；程序作者不进入工程与 PNG
    await page.getByTestId('btn-export').click();
    const sizeEmpty = parsePixelText(await page.getByTestId('export-pixel-size').innerText());
    const pngEmpty = await exportPngViaDownload(page);
    expect(pngEmpty.width).toBe(sizeEmpty.width);
    expect(pngEmpty.height).toBe(sizeEmpty.height);

    await page.getByTestId('export-signature').fill('其他署名');
    const sizeWithSig = parsePixelText(await page.getByTestId('export-pixel-size').innerText());
    // 默认图左文右版式：填写署名在右侧增加文字列宽度（而不是把纵向图片拉长）
    expect(sizeWithSig.width).toBeGreaterThan(sizeEmpty.width);
    expect(sizeWithSig.height).toBeGreaterThanOrEqual(sizeEmpty.height);
    const pngSig = await exportPngViaDownload(page);
    expect(pngSig.width).toBe(sizeWithSig.width);
    expect(pngSig.height).toBe(sizeWithSig.height);
    await page.getByTestId('export-back').click();

    const saved = await saveProjectViaDownload(page, 'save');
    expect(saved.text).not.toContain('レモン氷');
    expect(saved.text).toContain('其他署名');
  });
}
