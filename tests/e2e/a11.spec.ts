import { expect, test } from '@playwright/test';
import { clickCell, expectCellColor, FIXTURES, gotoStart } from './helpers';
import { openFileViaChooser, waitDraftSaved } from './io';

test('A11 两个标签页编辑同名工程各写草稿，两份记录均在；放弃一份不影响另一份', async ({ context }) => {
  const page1 = await context.newPage();
  await gotoStart(page1);
  await openFileViaChooser(page1, FIXTURES.example, 'open-project');
  await clickCell(page1, 1, 0); // 默认颜色 g（#579F58）
  await expectCellColor(page1, 1, 0, '#579F58');
  await waitDraftSaved(page1);

  const page2 = await context.newPage();
  await gotoStart(page2);
  await openFileViaChooser(page2, FIXTURES.example, 'open-project');
  await page2.getByTestId('add-color-toggle').click();
  await page2.getByTestId('custom-hex-input').fill('#3875BE');
  await page2.getByTestId('custom-add').click();
  await clickCell(page2, 1, 1);
  await expectCellColor(page2, 1, 1, '#3875BE');
  await waitDraftSaved(page2);

  // 第三个标签页在起始页看到两份草稿（后写入的 page2 排在前面）
  const page3 = await context.newPage();
  await gotoStart(page3);
  await expect(page3.getByTestId('draft-item')).toHaveCount(2);
  await expect(page3.getByTestId('draft-name').nth(0)).toHaveText('example');
  await expect(page3.getByTestId('draft-name').nth(1)).toHaveText('example');

  // “稍后处理”只在当前页面隐藏卡片，不删除草稿；刷新后两份仍在
  await page3.getByTestId('draft-item').nth(1).getByTestId('draft-later').click();
  await expect(page3.getByTestId('draft-item')).toHaveCount(1);
  await page3.reload();
  await expect(page3.getByTestId('draft-item')).toHaveCount(2);

  // 丢弃较新的一份（page2 的蓝色修改）
  await page3.getByTestId('draft-item').nth(0).getByTestId('draft-discard').click();
  await expect(page3.getByTestId('dialog-discard-draft')).toBeVisible();
  await page3.getByTestId('dialog-discard-draft-ok').click();
  await expect(page3.getByTestId('draft-item')).toHaveCount(1);

  // 另一份仍可恢复，内容为 page1 的修改
  await page3.getByTestId('draft-item').nth(0).getByTestId('draft-restore').click();
  await expect(page3.getByTestId('editor-canvas')).toBeVisible();
  await expectCellColor(page3, 1, 0, '#579F58');
  await expectCellColor(page3, 1, 1, '#FFFFFF');

  // 丢弃草稿不影响原标签页的当前内容
  await expectCellColor(page2, 1, 1, '#3875BE');
  await page1.close();
  await page2.close();
});
