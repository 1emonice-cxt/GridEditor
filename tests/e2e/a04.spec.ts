import { expect, test } from '@playwright/test';
import {
  cellPoint,
  chooseColor,
  clickCell,
  dragCells,
  expectCellColor,
  gotoStart,
  newFixed,
  viewInfo,
} from './helpers';
import { countGuidePixels } from './io';

test.describe('A04 扩展图纸与撤销', () => {
  test('30×30 上 5 下 5 左 10 → 40×40，坐标偏移、选区与自定义范围同步、连续撤销还原', async ({ page }) => {
    await gotoStart(page);
    await newFixed(page, 30, 30);
    await chooseColor(page, 'red');
    await clickCell(page, 0, 0);
    await expectCellColor(page, 0, 0, '#E34D59');

    // 建立选区并以其作为自定义导出范围
    await page.getByTestId('tool-select').click();
    await dragCells(page, [2, 2], [3, 3]);
    await expect(page.getByTestId('selection-info')).toContainText('2 × 2');
    await page.getByTestId('btn-export').click();
    await page.getByTestId('export-area-mode').selectOption('custom');
    await expect(page.getByTestId('export-custom-rect')).toContainText('x 2，y 2，宽 2 × 高 2');
    await page.getByTestId('export-back').click();
    await expect(page.getByTestId('editor-canvas')).toBeVisible();

    // 扩展：上 5、下 5、左 10（同时开启中线以验证重新计算：30→40 后竖线移到第 20/21 列之间）
    await page.getByTestId('guide-v').click();
    await page.getByTestId('guide-h').click();
    await page.getByTestId('extend-top').fill('5');
    await page.getByTestId('extend-bottom').fill('5');
    await page.getByTestId('extend-left').fill('10');
    await expect(page.getByTestId('extend-preview')).toContainText('新尺寸：40 × 40');
    await page.getByTestId('extend-confirm').click();
    await expect(page.getByTestId('status-size')).toHaveText('固定图纸 40 × 40 格');

    // 原左上格 (0,0) 移至第 11 列第 6 行（索引 10,5）
    await expectCellColor(page, 10, 5, '#E34D59');
    await expectCellColor(page, 0, 0, '#FFFFFF');
    // 选区同步移动：起点变为列 13、行 8
    await expect(page.getByTestId('selection-info')).toContainText('起点 列 13、行 8');
    // 中心辅助线随新尺寸重新计算到 40×40 的几何中心
    {
      const vg = await viewInfo(page);
      const cell = 28 * vg.zoom;
      const vx = vg.box.x + vg.offsetX + 20 * cell;
      const hy = vg.box.y + vg.offsetY + 20 * cell;
      await expect.poll(() => countGuidePixels(page, 'v', vx), { timeout: 4000 }).toBeGreaterThan(5);
      await expect.poll(() => countGuidePixels(page, 'h', hy), { timeout: 4000 }).toBeGreaterThan(5);
    }

    // 新增区画一笔
    await page.getByTestId('tool-brush').click();
    await chooseColor(page, 'blue');
    await clickCell(page, 0, 0);
    await expectCellColor(page, 0, 0, '#3875BE');

    // 连续撤销两次：先撤销新笔迹，再撤销扩展
    await page.getByTestId('btn-undo').click();
    await expectCellColor(page, 0, 0, '#FFFFFF');
    await expect(page.getByTestId('status-size')).toHaveText('固定图纸 40 × 40 格');
    await page.getByTestId('btn-undo').click();
    await expect(page.getByTestId('status-size')).toHaveText('固定图纸 30 × 30 格');
    await expectCellColor(page, 0, 0, '#E34D59');
    await expectCellColor(page, 10, 5, '#FFFFFF');

    // 已保存的自定义导出范围同步还原
    await page.getByTestId('btn-export').click();
    await expect(page.getByTestId('export-custom-rect')).toContainText('x 2，y 2，宽 2 × 高 2');
    await page.getByTestId('export-back').click();

    // 重做恢复扩展
    await page.getByTestId('btn-redo').click();
    await expect(page.getByTestId('status-size')).toHaveText('固定图纸 40 × 40 格');
    await expectCellColor(page, 10, 5, '#E34D59');
  });

  test('扩展校验：全零与非数字禁用确认；无限图纸不提供扩展面板；扩展后视图适配', async ({ page }) => {
    await gotoStart(page);
    await newFixed(page, 5, 5);
    await expect(page.getByTestId('extend-confirm')).toBeDisabled();
    await page.getByTestId('extend-left').fill('-3');
    await expect(page.getByTestId('extend-preview')).toContainText('非负整数');
    await expect(page.getByTestId('extend-confirm')).toBeDisabled();
    await page.getByTestId('extend-left').fill('18');
    await expect(page.getByTestId('extend-preview')).toContainText('新尺寸：23 × 5');
    await expect(page.getByTestId('extend-confirm')).toBeEnabled();
    await page.getByTestId('extend-confirm').click();
    await expect(page.getByTestId('status-size')).toHaveText('固定图纸 23 × 5 格');
    const v = await viewInfo(page);
    const cell = 28 * v.zoom;
    expect(v.offsetX).toBeGreaterThanOrEqual(0);
    expect(v.offsetX + 23 * cell).toBeLessThanOrEqual(v.box.width + 2);
    await page.getByTestId('tool-brush').click();
    const p = await cellPoint(page, 0, 0);
    await page.mouse.move(p.x, p.y);
    await page.mouse.down();
    await page.mouse.up();
    await expectCellColor(page, 0, 0, '#579F58');

    await page.getByTestId('btn-close-project').click();
    await page.getByTestId('dialog-discard').click(); // 丢弃修改
    await expect(page.getByTestId('new-infinite')).toBeVisible();
    await page.getByTestId('new-infinite').click();
    await expect(page.getByTestId('editor-canvas')).toBeVisible();
    await expect(page.getByTestId('extend-confirm')).toHaveCount(0);
  });
});
