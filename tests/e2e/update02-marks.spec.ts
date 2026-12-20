import { expect, test } from '@playwright/test';
import { chooseColor, clickCell, gotoStart, newFixed, viewInfo } from './helpers';
import { waitDraftSaved } from './io';
import { rightDragCells, saveJson } from './updateHelpers';
import {
  clickVertex,
  dragVertices,
  enableMark,
  nearVertexColor,
  rightClickVertex,
} from './update02-markHelpers';

test('标记：调色盘、交叉点放置/拖动连续、撤销重做、右键单击删除与右键拖动平移', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 6, 4);
  // 先绘制格色，确认标记不影响格色与文字
  await chooseColor(page, 'green-light');
  await clickCell(page, 1, 1);
  await clickCell(page, 2, 1);

  // G 快捷键进入标记工具；自带调色盘，隐藏笔刷调色盘与颜色替换
  await page.keyboard.press('g');
  await expect(page.getByTestId('tool-mark')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('mark-swatch-red')).toBeVisible();
  await expect(page.getByTestId('swatch-red')).toHaveCount(0);
  await expect(page.getByTestId('replace-confirm')).toHaveCount(0);
  await expect(page.getByTestId('extend-confirm')).toHaveCount(1);

  // 默认红色圆点放在顶点 (1,1)
  await clickVertex(page, 1, 1);
  await nearVertexColor(page, 1, 1, [227, 77, 89]);
  // 换蓝色：单点 + 拖动连续放置（含快速拖动补齐）
  await page.getByTestId('mark-swatch-blue').click();
  await expect(page.getByTestId('mark-swatch-blue')).toHaveAttribute('aria-pressed', 'true');
  await clickVertex(page, 2, 2);
  await dragVertices(page, [1, 3], [4, 3]);
  let doc = await saveJson(page);
  expect(doc.version).toBe(3);
  expect(doc.marks).toEqual([
    [1, 1, 'red'],
    [2, 2, 'blue'],
    [1, 3, 'blue'],
    [2, 3, 'blue'],
    [3, 3, 'blue'],
    [4, 3, 'blue'],
  ]);
  expect(doc.cells).toEqual([
    [1, 1, 'green-light'],
    [2, 1, 'green-light'],
  ]);
  expect(doc.annotations).toEqual({ cells: [], areas: [] });
  await nearVertexColor(page, 3, 3, [56, 117, 190]);

  // 撤销只撤销最后一笔拖动，重做恢复
  await page.getByTestId('btn-undo').click();
  doc = await saveJson(page);
  expect(doc.marks).toEqual([
    [1, 1, 'red'],
    [2, 2, 'blue'],
  ]);
  await page.getByTestId('btn-redo').click();
  doc = await saveJson(page);
  expect(doc.marks).toHaveLength(6);

  // 右键原地单击删除一个标记（可撤销）
  await rightClickVertex(page, 1, 1);
  doc = await saveJson(page);
  expect(doc.marks.some((m) => m[0] === 1 && m[1] === 1)).toBe(false);
  await page.getByTestId('btn-undo').click();
  doc = await saveJson(page);
  expect(doc.marks.some((m) => m[0] === 1 && m[1] === 1)).toBe(true);

  // 右键拖动（从标记上出发）只平移，不删除
  const before = await viewInfo(page);
  await rightDragCells(page, [2 - 0.5, 2 - 0.5], [4, 3], 4);
  const after = await viewInfo(page);
  expect(after.offsetX).not.toBe(before.offsetX);
  expect(after.offsetY).not.toBe(before.offsetY);
  doc = await saveJson(page);
  expect(doc.marks).toHaveLength(6);
  await rightDragCells(page, [4, 3], [2 - 0.5, 2 - 0.5], 4);

  // 右键单击空白顶点不产生变化
  await rightClickVertex(page, 5, 0);
  doc = await saveJson(page);
  expect(doc.marks).toHaveLength(6);

  // 切回笔刷后调色盘与颜色替换恢复
  await page.getByTestId('tool-brush').click();
  await expect(page.getByTestId('swatch-red')).toBeVisible();
  await expect(page.getByTestId('replace-confirm')).toBeVisible();
  await expect(page.getByTestId('mark-swatch-red')).toHaveCount(0);
});

test('标记：扩展图纸随图纸平移并可撤销；自动草稿刷新后完整恢复', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 4, 3);
  await enableMark(page);
  await clickVertex(page, 2, 1);
  await page.getByTestId('mark-swatch-green-dark').click();
  await clickVertex(page, 1, 2);

  await page.getByTestId('extend-left').fill('2');
  await page.getByTestId('extend-top').fill('1');
  await expect(page.getByTestId('extend-preview')).toContainText('新尺寸：6 × 4');
  await page.getByTestId('extend-confirm').click();
  let doc = await saveJson(page);
  expect(doc.marks).toEqual([
    [4, 2, 'red'],
    [3, 3, 'green-dark'],
  ]);
  await page.getByTestId('btn-undo').click();
  doc = await saveJson(page);
  expect(doc.marks).toEqual([
    [2, 1, 'red'],
    [1, 2, 'green-dark'],
  ]);

  // 自动草稿：放置标记后等待保存，刷新并恢复（前一步 saveJson 已保存，可直接关闭）
  await page.getByTestId('btn-close-project').click();
  await expect(page.getByTestId('new-fixed')).toBeVisible();
  await newFixed(page, 6, 6);
  await enableMark(page);
  await clickVertex(page, 3, 3);
  await waitDraftSaved(page);
  await page.reload();
  await expect(page.getByTestId('draft-item').first()).toBeVisible();
  await page.getByTestId('draft-restore').first().click();
  await expect(page.getByTestId('editor-canvas')).toBeVisible();
  doc = await saveJson(page);
  expect(doc.marks).toContainEqual([3, 3, 'red']);
});
