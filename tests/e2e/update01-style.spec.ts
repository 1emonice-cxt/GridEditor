import { expect, test } from '@playwright/test';
import {
  enableAnnotate,
  rightClickCell,
  saveJson,
  setAnnotateMode,
  setStampChar,
} from './updateHelpers';
import { cellPixelStats } from './updatePixelHelpers';
import { chooseColor, clickCell, dragCells, gotoStart, newFixed } from './helpers';

test('U07 四种单元格状态、颜色与内容互不干扰、自动对比色与手动字体色', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 8, 3);
  await enableAnnotate(page);

  // 仅文字（空白格）：自动色在浅底上选择深色
  await setStampChar(page, '★');
  await clickCell(page, 1, 0);
  await expect.poll(async () => (await cellPixelStats(page, 1, 0)).dark).toBeGreaterThan(3);

  // 改为红底：文字保留，自动色重新计算（红底仍为深色）
  await page.getByTestId('tool-brush').click();
  await chooseColor(page, 'red');
  await clickCell(page, 1, 0);
  await expect.poll(async () => (await cellPixelStats(page, 1, 0)).red).toBeGreaterThan(300);
  await expect.poll(async () => (await cellPixelStats(page, 1, 0)).dark).toBeGreaterThan(3);

  // 改为深色底：自动色切换为白色
  await chooseColor(page, 'black');
  await clickCell(page, 1, 0);
  await expect.poll(async () => (await cellPixelStats(page, 1, 0)).bright).toBeGreaterThan(3);
  let doc = await saveJson(page);
  expect(doc.annotations.cells.find((c) => c.x === 1 && c.y === 0)).toMatchObject({
    text: '★',
    colorMode: 'auto',
    color: null,
  });

  // 橡皮擦掉最后一块颜色：底色为空白，文字保留
  await page.getByTestId('tool-eraser').click();
  await clickCell(page, 1, 0);
  await expect.poll(async () => (await cellPixelStats(page, 1, 0)).dark).toBeGreaterThan(3);
  doc = await saveJson(page);
  expect(doc.cells.some((c) => c[0] === 1 && c[1] === 0)).toBe(false);
  expect(doc.annotations.cells.some((c) => c.x === 1 && c.y === 0 && c.text === '★')).toBe(true);

  // 两者都有：删除单格标注只改内容，保留颜色
  await page.getByTestId('tool-brush').click();
  await chooseColor(page, 'blue');
  await clickCell(page, 2, 0);
  await enableAnnotate(page);
  await setStampChar(page, '●');
  await clickCell(page, 2, 0);
  doc = await saveJson(page);
  expect(doc.cells).toContainEqual([2, 0, 'blue']);
  expect(doc.annotations.cells.some((c) => c.x === 2 && c.y === 0)).toBe(true);
  await rightClickCell(page, 2, 0);
  doc = await saveJson(page);
  expect(doc.cells).toContainEqual([2, 0, 'blue']);
  expect(doc.annotations.cells.some((c) => c.x === 2 && c.y === 0)).toBe(false);
  await expect.poll(async () => (await cellPixelStats(page, 2, 0)).blue).toBeGreaterThan(300);

  // 批量填充 / 清空只改颜色，文字保留
  await page.getByTestId('tool-brush').click();
  await chooseColor(page, 'red');
  await dragCells(page, [1, 1], [2, 1]);
  await enableAnnotate(page);
  await setStampChar(page, 'A');
  await clickCell(page, 1, 1);
  await page.getByTestId('tool-select').click();
  await dragCells(page, [1, 1], [2, 1]);
  await chooseColor(page, 'green-dark');
  await page.getByTestId('fill-selection').click();
  doc = await saveJson(page);
  expect(doc.cells).toContainEqual([1, 1, 'green-dark']);
  expect(doc.cells).toContainEqual([2, 1, 'green-dark']);
  expect(doc.annotations.cells.some((c) => c.x === 1 && c.y === 1 && c.text === 'A')).toBe(true);
  await page.getByTestId('clear-selection').click();
  doc = await saveJson(page);
  expect(doc.cells.some((c) => c[1] === 1)).toBe(false);
  expect(doc.annotations.cells.some((c) => c.x === 1 && c.y === 1 && c.text === 'A')).toBe(true);

  // 颜色替换只改颜色，文字保留
  await page.getByTestId('tool-brush').click();
  await chooseColor(page, 'red');
  await clickCell(page, 1, 2);
  await clickCell(page, 2, 2);
  await enableAnnotate(page);
  await setStampChar(page, '★');
  await clickCell(page, 1, 2);
  // 切换离开标注工具后，笔刷调色盘与颜色替换面板恢复显示
  await page.getByTestId('tool-select').click();
  await page.getByTestId('replace-source').selectOption('red');
  await page.getByTestId('replace-target').selectOption('blue');
  await page.getByTestId('replace-confirm').click();
  doc = await saveJson(page);
  expect(doc.cells).toContainEqual([1, 2, 'blue']);
  expect(doc.cells).toContainEqual([2, 2, 'blue']);
  expect(doc.annotations.cells.some((c) => c.x === 1 && c.y === 2 && c.text === '★')).toBe(true);

  // 手动字体色：独立于笔刷色、不随底色变化；非法 HEX 提示
  await enableAnnotate(page);
  await setAnnotateMode(page, 'cell');
  await page.getByTestId('annotation-color-custom').click();
  await page.getByTestId('annotation-color-hex').fill('#12');
  await expect(page.getByTestId('annotation-color-error')).toBeVisible();
  await page.getByTestId('annotation-color-hex').fill('#00aaff');
  await expect(page.getByTestId('annotation-color-error')).toHaveCount(0);
  await setStampChar(page, '◆');
  await clickCell(page, 4, 0);
  doc = await saveJson(page);
  expect(doc.annotations.cells.find((c) => c.x === 4 && c.y === 0)).toMatchObject({
    text: '◆',
    colorMode: 'custom',
    color: '#00AAFF',
  });
  await page.getByTestId('tool-brush').click();
  await chooseColor(page, 'black');
  await clickCell(page, 4, 0);
  await expect.poll(async () => (await cellPixelStats(page, 4, 0)).blue).toBeGreaterThan(3);
  doc = await saveJson(page);
  expect(doc.annotations.cells.find((c) => c.x === 4 && c.y === 0)?.colorMode).toBe('custom');

  // 四种状态并存
  expect(doc.cells).toContainEqual([4, 0, 'black']); // 两者都有
  expect(doc.cells).toContainEqual([1, 2, 'blue']); // 两者都有
  expect(doc.annotations.cells.some((c) => c.x === 1 && c.y === 0)).toBe(true); // 仅文字
  expect(doc.cells.some((c) => c[0] === 5 && c[1] === 0)).toBe(false); // 全空
  expect(doc.annotations.cells.some((c) => c.x === 5 && c.y === 0)).toBe(false);
});
