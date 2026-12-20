import { expect, test } from '@playwright/test';
import { enableAnnotate, saveJson, setAnnotateMode, setStampChar } from './updateHelpers';
import { cellPixelStats } from './updatePixelHelpers';
import { cellPoint, clickCell, gotoStart, newFixed } from './helpers';

test('U05 连续盖印：快拖无漏格、跳过区域、替换旧单格、一次撤销恢复整笔、重做一致', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 8, 3);
  await enableAnnotate(page);

  // 区域标注 (2,1)-(3,1)
  await setAnnotateMode(page, 'area');
  const a = await cellPoint(page, 2, 1);
  const b = await cellPoint(page, 3, 1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 3 });
  await page.mouse.up();
  await page.getByTestId('area-text-input').fill('区域');
  await page.getByTestId('area-confirm').click();

  // 单格模式，快速拖过整行（单次跳跃），经过区域时跳过 2 格
  await setAnnotateMode(page, 'cell');
  await setStampChar(page, '★');
  const p0 = await cellPoint(page, 0, 1);
  const p6 = await cellPoint(page, 6, 1);
  await page.mouse.move(p0.x, p0.y);
  await page.mouse.down();
  await page.mouse.move(p6.x, p6.y, { steps: 1 });
  await page.mouse.up();
  let doc = await saveJson(page);
  const xs = doc.annotations.cells.filter((c) => c.y === 1).map((c) => c.x).sort();
  expect(xs).toEqual([0, 1, 4, 5, 6]);
  expect(doc.annotations.cells.every((c) => c.text === '★')).toBe(true);
  expect(doc.annotations.areas).toHaveLength(1);
  await expect.poll(async () => (await cellPixelStats(page, 0, 1)).dark).toBeGreaterThan(3);
  await expect.poll(async () => (await cellPixelStats(page, 5, 1)).dark).toBeGreaterThan(3);

  // 同格盖印替换：在 (0,1) 盖 ● 替换旧单格内容
  await setStampChar(page, '●');
  await clickCell(page, 0, 1);
  doc = await saveJson(page);
  expect(doc.annotations.cells.find((c) => c.x === 0 && c.y === 1)?.text).toBe('●');

  // 撤销：替换单独一步；再撤销整笔盖印；重做恢复整笔与替换
  await page.getByTestId('btn-undo').click();
  doc = await saveJson(page);
  expect(doc.annotations.cells.find((c) => c.x === 0 && c.y === 1)?.text).toBe('★');
  await page.getByTestId('btn-redo').click();
  doc = await saveJson(page);
  expect(doc.annotations.cells.find((c) => c.x === 0 && c.y === 1)?.text).toBe('●');

  await page.getByTestId('btn-undo').click();
  await page.getByTestId('btn-undo').click();
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(0);
  expect(doc.annotations.areas).toHaveLength(1);
  await page.getByTestId('btn-redo').click();
  doc = await saveJson(page);
  expect(doc.annotations.cells.map((c) => c.x).sort()).toEqual([0, 1, 4, 5, 6]);
  await page.getByTestId('btn-redo').click();
  doc = await saveJson(page);
  expect(doc.annotations.cells.find((c) => c.x === 0 && c.y === 1)?.text).toBe('●');
});
