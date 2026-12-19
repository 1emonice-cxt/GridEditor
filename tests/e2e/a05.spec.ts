import { expect, test, type Page } from '@playwright/test';
import { cellPoint, expectCellColor, gotoStart, newFixed, viewInfo } from './helpers';
import { countGuidePixels } from './io';

async function guidePositions(page: Page, w: number, h: number): Promise<{ vx: number; hy: number; cell: number }> {
  const v = await viewInfo(page);
  const cell = 28 * v.zoom;
  return {
    vx: v.box.x + v.offsetX + (w / 2) * cell,
    hy: v.box.y + v.offsetY + (h / 2) * cell,
    cell,
  };
}

async function verifyGuidesFor(page: Page, w: number, h: number): Promise<void> {
  await newFixed(page, w, h);
  await page.getByTestId('guide-v').click();
  await page.getByTestId('guide-h').click();
  await expect(page.getByTestId('guide-v')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('guide-h')).toHaveAttribute('aria-pressed', 'true');
  const { vx, hy, cell } = await guidePositions(page, w, h);
  await expect.poll(() => countGuidePixels(page, 'v', vx), { timeout: 4000 }).toBeGreaterThan(5);
  await expect.poll(() => countGuidePixels(page, 'h', hy), { timeout: 4000 }).toBeGreaterThan(5);
  // 远离中线 0.5 格处的像素数应远少于中线（相交处可能扫到另一条中线的 1–2 个像素）
  expect(await countGuidePixels(page, 'v', vx + cell * 0.5)).toBeLessThan(5);
  expect(await countGuidePixels(page, 'h', hy + cell * 0.5)).toBeLessThan(5);
}

test.describe('A05 奇偶中线、缩放平移', () => {
  test('39×39、40×40、30×31 中心辅助线位置正确', async ({ page }) => {
    await gotoStart(page);
    await verifyGuidesFor(page, 39, 39);
    await page.getByTestId('btn-close-project').click();
    await expect(page.getByTestId('new-fixed')).toBeVisible();
    await verifyGuidesFor(page, 40, 40);
    await page.getByTestId('btn-close-project').click();
    await expect(page.getByTestId('new-fixed')).toBeVisible();
    await verifyGuidesFor(page, 30, 31);
  });

  test('滚轮指针缩放、按钮缩放、居中、适配；空格与中键拖动不留笔迹', async ({ page }) => {
    await gotoStart(page);
    await newFixed(page, 30, 31);
    await page.getByTestId('guide-v').click();
    await page.getByTestId('guide-h').click();
    const v0 = await viewInfo(page);
    const anchor = await cellPoint(page, 10, 10);
    await page.mouse.move(anchor.x, anchor.y);
    await page.mouse.wheel(0, -400);
    await expect.poll(async () => (await viewInfo(page)).zoom).toBeGreaterThan(v0.zoom * 1.2);
    const vz = await viewInfo(page);
    const cellZ = 28 * vz.zoom;
    const gx = Math.floor((anchor.x - vz.box.x - vz.offsetX) / cellZ);
    const gy = Math.floor((anchor.y - vz.box.y - vz.offsetY) / cellZ);
    expect([gx, gy]).toEqual([10, 10]);

    const g1 = await guidePositions(page, 30, 31);
    await expect.poll(() => countGuidePixels(page, 'v', g1.vx)).toBeGreaterThan(5);
    await expect.poll(() => countGuidePixels(page, 'h', g1.hy)).toBeGreaterThan(5);

    const zBefore = (await viewInfo(page)).zoom;
    await page.getByTestId('zoom-in').click();
    expect((await viewInfo(page)).zoom).toBeGreaterThan(zBefore);
    // 连续放大到上限 800%
    for (let i = 0; i < 20; i += 1) {
      if ((await page.getByTestId('zoom-display').innerText()) === '800%') break;
      await page.getByTestId('zoom-in').click();
    }
    await expect(page.getByTestId('zoom-display')).toHaveText('800%');
    await page.getByTestId('zoom-reset').click();
    expect(Math.abs((await viewInfo(page)).zoom - 1)).toBeLessThan(1e-6);
    await expect(page.getByTestId('zoom-display')).toHaveText('100%');

    await page.getByTestId('zoom-center').click();
    const vc = await viewInfo(page);
    const gc = await guidePositions(page, 30, 31);
    expect(Math.abs(gc.vx - (vc.box.x + vc.box.width / 2))).toBeLessThan(2);
    expect(Math.abs(gc.hy - (vc.box.y + vc.box.height / 2))).toBeLessThan(2);

    await page.getByTestId('zoom-fit').click();
    const vf = await viewInfo(page);
    expect(vf.offsetX).toBeGreaterThanOrEqual(0);
    expect(vf.offsetY).toBeGreaterThanOrEqual(0);

    // 空格 + 左键拖动：平移视图且不产生笔迹
    await page.getByTestId('tool-brush').click();
    await page.getByTestId('zoom-reset').click();
    await page.getByTestId('zoom-center').click();
    const before = await viewInfo(page);
    const a = await cellPoint(page, 8, 8);
    const b = await cellPoint(page, 12, 8);
    // 模拟用户指针回到画布：焦点离开工具栏按钮，空格用于临时平移而非激活按钮
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.down('Space');
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up('Space');
    const after = await viewInfo(page);
    expect(Math.abs(after.offsetX - before.offsetX - 4 * 28 * before.zoom)).toBeLessThan(3);
    await expect(page.getByTestId('tool-brush')).toHaveAttribute('aria-pressed', 'true');
    await expectCellColor(page, 4, 8, '#FFFFFF');
    await expectCellColor(page, 8, 8, '#FFFFFF');

    // 中键拖动同样只平移
    const beforeMid = await viewInfo(page);
    const m1 = { x: beforeMid.box.x + beforeMid.box.width / 2, y: beforeMid.box.y + beforeMid.box.height / 2 };
    await page.mouse.move(m1.x, m1.y);
    await page.mouse.down({ button: 'middle' });
    await page.mouse.move(m1.x + 60, m1.y + 30, { steps: 4 });
    await page.mouse.up({ button: 'middle' });
    const afterMid = await viewInfo(page);
    expect(Math.abs(afterMid.offsetX - beforeMid.offsetX - 60)).toBeLessThan(3);
    expect(Math.abs(afterMid.offsetY - beforeMid.offsetY - 30)).toBeLessThan(3);
    await expectCellColor(page, 4, 8, '#FFFFFF');

    // 平移后中线仍对齐
    const g2 = await guidePositions(page, 30, 31);
    await expect.poll(() => countGuidePixels(page, 'v', g2.vx)).toBeGreaterThan(5);
    await expect.poll(() => countGuidePixels(page, 'h', g2.hy)).toBeGreaterThan(5);
  });

  test('超大固定图纸适配窗口允许低于 10%', async ({ page }) => {
    await gotoStart(page);
    await newFixed(page, 500, 500);
    const zoomText = await page.getByTestId('zoom-display').innerText();
    const pct = Number(zoomText.replace('%', ''));
    expect(pct).toBeLessThan(10);
    expect(pct).toBeGreaterThan(1);
    // 整图居中可见
    const v = await viewInfo(page);
    const cell = 28 * v.zoom;
    expect(Math.abs(v.offsetX - (v.box.width - 500 * cell) / 2)).toBeLessThan(2);
    expect(Math.abs(v.offsetY - (v.box.height - 500 * cell) / 2)).toBeLessThan(2);
  });
});
