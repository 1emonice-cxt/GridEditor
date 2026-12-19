import { expect, test } from '@playwright/test';
import {
  clickCell,
  dragCells,
  expectCellColor,
  gotoStart,
  newFixed,
} from './helpers';
import { parseGridJson, saveProjectViaDownload } from './io';

test.describe('A03 矩形选区与批量操作', () => {
  test('反向框选 12×8、填充 96 格、清空/撤销/重做与 Delete 语义', async ({ page }) => {
    await gotoStart(page);
    await newFixed(page, 20, 20);
    await page.getByTestId('tool-select').click();
    await dragCells(page, [13, 8], [2, 1]); // 反向拖动
    await expect(page.getByTestId('status-selection')).toHaveText('选区 12 × 8');
    await expect(page.getByTestId('selection-info')).toContainText('12 × 8');

    await page.getByTestId('fill-selection').click();
    await expect(page.getByTestId('status-selection')).toHaveText('选区 12 × 8');
    await expectCellColor(page, 2, 1, '#579F58');
    await expectCellColor(page, 13, 8, '#579F58');
    await expectCellColor(page, 14, 8, '#FFFFFF');
    await expectCellColor(page, 13, 0, '#FFFFFF');

    const saved = await saveProjectViaDownload(page, 'save');
    const cells = parseGridJson(saved.text).cells;
    expect(cells).toHaveLength(96);

    // 清空后撤销恢复
    await page.getByTestId('clear-selection').click();
    // 选区半透明蒙层会叠加在格子上，白色放宽容差
    await expectCellColor(page, 2, 1, '#FFFFFF', 48);
    await page.getByTestId('btn-undo').click();
    await expectCellColor(page, 2, 1, '#579F58');
    await expectCellColor(page, 13, 8, '#579F58');

    // 撤销填充 → 重做可用；新画一笔后重做禁用
    await page.getByTestId('btn-undo').click();
    await expectCellColor(page, 2, 1, '#FFFFFF', 48);
    await expect(page.getByTestId('btn-redo')).toBeEnabled();
    await page.getByTestId('tool-brush').click();
    await expect(page.getByTestId('status-selection')).toHaveText('无选区');
    await clickCell(page, 0, 19);
    await expectCellColor(page, 0, 19, '#579F58');
    await expect(page.getByTestId('btn-redo')).toBeDisabled();

    // 无选区按 Delete 不修改内容
    await page.keyboard.press('Delete');
    await expectCellColor(page, 0, 19, '#579F58');

    // 有选区按 Delete 清空，可撤销
    await clickCell(page, 5, 5);
    await expectCellColor(page, 5, 5, '#579F58');
    await page.getByTestId('tool-select').click();
    await dragCells(page, [5, 5], [5, 5], 2);
    await expect(page.getByTestId('status-selection')).toHaveText('选区 1 × 1');
    await page.keyboard.press('Delete');
    await expectCellColor(page, 5, 5, '#FFFFFF', 48);
    await page.keyboard.press('Control+z');
    await expectCellColor(page, 5, 5, '#579F58');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('status-selection')).toHaveText('无选区');
    await expect(page.getByTestId('fill-selection')).toBeDisabled();
  });
});
