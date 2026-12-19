import { expect, test } from '@playwright/test';
import {
  cellPoint,
  chooseColor,
  clickCell,
  dragCells,
  expectCellColor,
  gotoStart,
  hoverCell,
  newFixed,
  newInfinite,
  viewInfo,
} from './helpers';
import { parseGridJson, saveProjectViaDownload } from './io';

test.describe('A01 创建图纸与工作区', () => {
  test('固定图纸尺寸校验、20×40 创建与居中显示；无限模式可在负坐标绘制', async ({ page }) => {
    await gotoStart(page);
    await page.getByTestId('new-fixed').click();
    await page.getByTestId('new-fixed-width').fill('0');
    await page.getByTestId('new-fixed-height').fill('40');
    await page.getByTestId('new-fixed-create').click();
    await expect(page.getByTestId('new-fixed-error')).toContainText('大于 0');
    await expect(page.getByTestId('new-fixed-dialog')).toBeVisible();

    await page.getByTestId('new-fixed-width').fill('1.5');
    await page.getByTestId('new-fixed-create').click();
    await expect(page.getByTestId('new-fixed-error')).toContainText('正整数');
    // 非法输入保留已填信息
    await expect(page.getByTestId('new-fixed-width')).toHaveValue('1.5');
    await expect(page.getByTestId('new-fixed-height')).toHaveValue('40');

    await page.getByTestId('new-fixed-width').fill('20');
    await page.getByTestId('new-fixed-height').fill('40');
    await page.getByTestId('new-fixed-create').click();
    await expect(page.getByTestId('editor-canvas')).toBeVisible();
    await expect(page.getByTestId('status-size')).toHaveText('固定图纸 20 × 40 格');
    const wrap = page.getByTestId('canvas-wrap');
    await expect(wrap).toHaveAttribute('data-doc-width', '20');
    await expect(wrap).toHaveAttribute('data-doc-height', '40');
    // 初始完整居中
    const v = await viewInfo(page);
    const pxW = 20 * 28 * v.zoom;
    const pxH = 40 * 28 * v.zoom;
    expect(Math.abs(v.offsetX - (v.box.width - pxW) / 2)).toBeLessThan(2);
    expect(Math.abs(v.offsetY - (v.box.height - pxH) / 2)).toBeLessThan(2);
    expect(v.offsetX).toBeGreaterThanOrEqual(0);
    expect(v.offsetY).toBeGreaterThanOrEqual(0);

    // 关闭工程返回起始页
    await page.getByTestId('btn-close-project').click();
    await expect(page.getByTestId('new-fixed')).toBeVisible();

    await newInfinite(page);
    await expect(page.getByTestId('status-size')).toHaveText('无限画布');
    // 原点位于视图中心
    const inf = await viewInfo(page);
    const origin = await cellPoint(page, 0, 0);
    expect(Math.abs(origin.x - (inf.box.x + inf.box.width / 2))).toBeLessThan(28);
    expect(Math.abs(origin.y - (inf.box.y + inf.box.height / 2))).toBeLessThan(28);

    // 负坐标绘制
    await clickCell(page, -1, -1);
    await expectCellColor(page, -1, -1, '#579F58');
    await hoverCell(page, -2, -1);
    await expect(page.getByTestId('status-coords')).toHaveText('(-2, -1)');
  });
});

test.describe('A02 笔刷、裁剪、拖动、撤销重做与橡皮', () => {
  test('2×2/3×3 边缘裁剪、快速拖动补齐、整笔撤销重做、橡皮与指针移出', async ({ page }) => {
    await gotoStart(page);
    await newFixed(page, 12, 12);
    await expect(page.getByTestId('brush-size-1')).toHaveAttribute('aria-pressed', 'true');

    // 2×2 点击右下角仅填 1 格
    await page.getByTestId('brush-size-2').click();
    await clickCell(page, 11, 11);
    await expectCellColor(page, 11, 11, '#579F58');
    await expectCellColor(page, 10, 11, '#FFFFFF');
    await expectCellColor(page, 11, 10, '#FFFFFF');

    // 3×3 点击左上角填 4 格
    await page.getByTestId('brush-size-3').click();
    await clickCell(page, 0, 0);
    await expectCellColor(page, 0, 0, '#579F58');
    await expectCellColor(page, 1, 0, '#579F58');
    await expectCellColor(page, 0, 1, '#579F58');
    await expectCellColor(page, 1, 1, '#579F58');
    await expectCellColor(page, 2, 0, '#FFFFFF');

    // 快速拖动（单次跳跃采样）补齐路径
    await page.getByTestId('brush-size-1').click();
    await chooseColor(page, 'blue');
    await dragCells(page, [2, 5], [9, 5], 1);
    for (const x of [2, 5, 7, 9]) {
      await expectCellColor(page, x, 5, '#3875BE');
    }

    // 一笔整体撤销，重做复原
    await page.getByTestId('btn-undo').click();
    await expectCellColor(page, 5, 5, '#FFFFFF');
    await expect(page.getByTestId('btn-redo')).toBeEnabled();
    await page.getByTestId('btn-redo').click();
    await expectCellColor(page, 9, 5, '#3875BE');

    // 橡皮擦除有色格回到空白；擦空白格不产生历史
    await chooseColor(page, 'red');
    await clickCell(page, 3, 3);
    await expectCellColor(page, 3, 3, '#E34D59');
    await page.getByTestId('tool-eraser').click();
    await clickCell(page, 3, 3);
    await expectCellColor(page, 3, 3, '#FFFFFF');
    await clickCell(page, 7, 8); // 擦空白
    await page.getByTestId('btn-undo').click();
    await expectCellColor(page, 3, 3, '#E34D59'); // 撤销的是擦除 (3,3)，证明擦空白未写历史
    await page.getByTestId('btn-redo').click();
    await expectCellColor(page, 3, 3, '#FFFFFF');

    // 指针移出画布后释放必须停止绘制，回到画布不自动续画
    await page.getByTestId('tool-brush').click();
    await chooseColor(page, 'red');
    const start = await cellPoint(page, 9, 2);
    const v = await viewInfo(page);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    await page.mouse.move(v.box.x + v.box.width + 60, start.y, { steps: 4 });
    await page.mouse.up();
    const inside = await cellPoint(page, 4, 2);
    await page.mouse.move(inside.x, inside.y);
    await expectCellColor(page, 4, 2, '#FFFFFF');

    // 保存并核对：被擦除的白格回到空白（不在 cells 中）
    const saved = await saveProjectViaDownload(page, 'save');
    const grid = parseGridJson(saved.text);
    const keys = new Set(grid.cells.map(([x, y]) => `${x},${y}`));
    expect(keys.has('3,3')).toBe(false);
    expect(keys.has('11,11')).toBe(true);
    expect(keys.has('9,9')).toBe(false);
    expect(keys.has('0,0')).toBe(true);
    expect(keys.has('9,5')).toBe(true);
    expect(keys.has('4,2')).toBe(false);
  });
});
