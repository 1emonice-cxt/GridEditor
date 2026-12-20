import { expect, test } from '@playwright/test';
import { enableAnnotate, rightDragCells, saveJson, setAnnotateMode, setStampChar } from './updateHelpers';
import { cellPixelStats } from './updatePixelHelpers';
import { cellPoint, clickCell, dragCells, gotoStart, newFixed, newInfinite, viewInfo } from './helpers';

test('U08 扩展左上游移标注并可撤销；负坐标与缩放平移后文字位置正确', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 8, 6);
  await enableAnnotate(page);
  await setStampChar(page, '★');
  await clickCell(page, 0, 0);
  await setAnnotateMode(page, 'area');
  await dragCells(page, [3, 2], [4, 3]);
  await page.getByTestId('area-text-input').fill('区域');
  await page.getByTestId('area-confirm').click();
  let doc = await saveJson(page);
  expect(doc.annotations.cells).toMatchObject([{ x: 0, y: 0, text: '★' }]);
  expect(doc.annotations.areas[0]).toMatchObject({ x: 3, y: 2, width: 2, height: 2 });

  // 上 2、左 3 扩展：标注同步位移
  await page.getByTestId('extend-top').fill('2');
  await page.getByTestId('extend-left').fill('3');
  await page.getByTestId('extend-confirm').click();
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 11 × 8 格');
  doc = await saveJson(page);
  expect(doc.annotations.cells).toMatchObject([{ x: 3, y: 2, text: '★' }]);
  expect(doc.annotations.areas[0]).toMatchObject({ x: 6, y: 4, width: 2, height: 2 });
  await expect.poll(async () => (await cellPixelStats(page, 3, 2)).dark).toBeGreaterThan(3);

  // 撤销扩展恢复原尺寸与原位置
  await page.getByTestId('btn-undo').click();
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 8 × 6 格');
  doc = await saveJson(page);
  expect(doc.annotations.cells).toMatchObject([{ x: 0, y: 0, text: '★' }]);
  expect(doc.annotations.areas[0]).toMatchObject({ x: 3, y: 2, width: 2, height: 2 });
  await expect.poll(async () => (await cellPixelStats(page, 0, 0)).dark).toBeGreaterThan(3);

  // 缩放与右键平移后文字仍对齐所在格
  const target = await cellPoint(page, 0, 0);
  await page.mouse.move(target.x, target.y);
  await page.mouse.wheel(0, -300);
  await expect.poll(async () => (await viewInfo(page)).zoom).toBeGreaterThan(1.1);
  await rightDragCells(page, [0, 0], [2, 2]);
  await expect.poll(async () => (await cellPixelStats(page, 0, 0)).dark).toBeGreaterThan(3);

  // 无限图纸负坐标：单格与区域标注均可创建并命中原位置
  await page.getByTestId('btn-close-project').click();
  await expect(page.getByTestId('new-infinite')).toBeVisible();
  await newInfinite(page);
  await enableAnnotate(page);
  await setStampChar(page, '★');
  await clickCell(page, -2, -1);
  await expect.poll(async () => (await cellPixelStats(page, -2, -1)).dark).toBeGreaterThan(3);
  await setAnnotateMode(page, 'area');
  await dragCells(page, [-4, -3], [-3, -2]);
  await page.getByTestId('area-text-input').fill('负坐标');
  await page.getByTestId('area-confirm').click();
  doc = await saveJson(page);
  expect(doc.annotations.cells).toMatchObject([{ x: -2, y: -1, text: '★' }]);
  expect(doc.annotations.areas[0]).toMatchObject({ x: -4, y: -3, width: 2, height: 2, text: '负坐标' });
  await page.getByTestId('zoom-center').click();
  await expect.poll(async () => (await cellPixelStats(page, -2, -1)).dark).toBeGreaterThan(3);
});

test('U08 高分屏 DPR=2：文字绘制与右键阈值仍以 CSS 像素判断', async ({ browser }, testInfo) => {
  const baseURL = testInfo.project.use.baseURL as string;
  const context = await browser.newContext({
    baseURL,
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 800 },
  });
  const page = await context.newPage();
  await gotoStart(page);
  await newFixed(page, 6, 6);
  await enableAnnotate(page);
  await setStampChar(page, '★');
  await page.getByTestId('zoom-reset').click();
  await page.getByTestId('zoom-center').click();
  await clickCell(page, 2, 2);
  await expect.poll(async () => (await cellPixelStats(page, 2, 2)).dark).toBeGreaterThan(3);
  let doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);

  const p = await cellPoint(page, 2, 2);
  // 3 CSS px 抖动（DPR=2 下为 6 设备像素，但阈值按 CSS px）仍删除
  await page.mouse.move(p.x, p.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(p.x + 3, p.y, { steps: 2 });
  await page.mouse.up({ button: 'right' });
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(0);
  await page.getByTestId('btn-undo').click();

  // 6 CSS px 达到阈值锁定平移，拖回起点不删除
  const v0 = await viewInfo(page);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(p.x + 6, p.y, { steps: 2 });
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await page.mouse.up({ button: 'right' });
  const v1 = await viewInfo(page);
  expect(v1.offsetX).toBeCloseTo(v0.offsetX, 0);
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);
  await context.close();
});
