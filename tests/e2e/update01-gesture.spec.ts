import { expect, test } from '@playwright/test';
import {
  enableAnnotate,
  rightClickCell,
  rightDragCells,
  saveJson,
  setAnnotateMode,
  setStampChar,
} from './updateHelpers';
import { cellPixelStats } from './updatePixelHelpers';
import { cellPoint, clickCell, gotoStart, newFixed, viewInfo } from './helpers';

test('U01 标注工具右键：原地松开删除一次、轻微抖动仍删除、右键空白无变化、可撤销重做', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 10, 10);
  await enableAnnotate(page);
  await setStampChar(page, '★');
  await clickCell(page, 2, 2);
  await expect.poll(async () => (await cellPixelStats(page, 2, 2)).dark).toBeGreaterThan(3);
  let doc = await saveJson(page);
  expect(doc.annotations.cells).toEqual([{ x: 2, y: 2, text: '★', colorMode: 'auto', color: null }]);

  // 右键空白处：无变化
  await rightClickCell(page, 7, 7);
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);

  // 原地右键松开：删除一次
  await rightClickCell(page, 2, 2);
  await expect.poll(async () => (await cellPixelStats(page, 2, 2)).dark).toBeLessThan(2);
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(0);

  // 撤销恢复、重做再次删除
  await page.getByTestId('btn-undo').click();
  await expect.poll(async () => (await cellPixelStats(page, 2, 2)).dark).toBeGreaterThan(3);
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);
  await page.getByTestId('btn-redo').click();
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(0);

  // 撤销后被抖动（2px）右键：仍命中同一标注并删除
  await page.getByTestId('btn-undo').click();
  await rightClickCell(page, 2, 2, 2, 1);
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(0);
});

test('U02 从单格/区域/空白右拖只平移；越过阈值回起点或跨标注不删除；撤销栈不变', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 12, 10);
  await enableAnnotate(page);
  await setStampChar(page, '★');
  await clickCell(page, 2, 2);
  await setAnnotateMode(page, 'area');
  const a = await cellPoint(page, 5, 1);
  const b = await cellPoint(page, 6, 2);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await page.getByTestId('area-text-input').fill('区域文字');
  await page.getByTestId('area-confirm').click();
  let doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);
  expect(doc.annotations.areas).toHaveLength(1);

  // 从单格标注右拖 → 平移
  const v0 = await viewInfo(page);
  await rightDragCells(page, [2, 2], [2, 6]);
  const v1 = await viewInfo(page);
  expect(v1.offsetY - v0.offsetY).toBeCloseTo(4 * 28 * v0.zoom, 0);
  await page.getByTestId('zoom-center').click();

  // 从区域文字内任一格右拖 → 平移
  const v2 = await viewInfo(page);
  await rightDragCells(page, [6, 1], [8, 3]);
  const v3 = await viewInfo(page);
  expect(v3.offsetX - v2.offsetX).toBeCloseTo(2 * 28 * v2.zoom, 0);
  expect(v3.offsetY - v2.offsetY).toBeCloseTo(2 * 28 * v2.zoom, 0);
  await page.getByTestId('zoom-center').click();

  // 从空白处右拖 → 平移
  const v4 = await viewInfo(page);
  await rightDragCells(page, [0, 8], [3, 8]);
  const v5 = await viewInfo(page);
  expect(v5.offsetX - v4.offsetX).toBeCloseTo(3 * 28 * v4.zoom, 0);
  await page.getByTestId('zoom-center').click();

  // 越过阈值后拖回起点、并跨过其他标注：不删除
  const s = await cellPoint(page, 2, 2);
  const mid = await cellPoint(page, 5, 2);
  await page.mouse.move(s.x, s.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(mid.x, mid.y, { steps: 5 });
  await page.mouse.move(s.x, s.y, { steps: 5 });
  await page.mouse.up({ button: 'right' });
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);
  expect(doc.annotations.areas).toHaveLength(1);

  // 撤销栈不变：一次撤销应撤销最近一次“添加区域标注”，而不是平移/删除
  await page.getByTestId('btn-undo').click();
  doc = await saveJson(page);
  expect(doc.annotations.areas).toHaveLength(0);
  expect(doc.annotations.cells).toHaveLength(1);
});
