import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { clickCell, expectCellColor, FIXTURES, gotoStart } from './helpers';
import { openFileViaChooser, saveProjectViaDownload, waitDraftSaved } from './io';

test('A07 草稿保存后星号仍显示、刷新恢复；拒绝保存授权保留内容；损坏工程保留当前内容；下载副本可重开', async ({
  page,
}) => {
  await gotoStart(page);
  await openFileViaChooser(page, FIXTURES.example, 'open-project');
  await expect(page.getByTestId('project-name')).toHaveText('example');
  // 示例工程调色盘只有 g/w，默认选中第一个颜色 g（#579F58）
  await clickCell(page, 1, 0);
  await expectCellColor(page, 1, 0, '#579F58');
  await expect(page.getByTestId('save-state')).toContainText('未保存');
  await waitDraftSaved(page);
  // 草稿成功仍显示未保存星号
  await expect(page.getByTestId('dirty-flag')).toBeVisible();

  // 刷新：原生 beforeunload 提示出现后确认刷新；恢复草稿
  let beforeUnloadSeen = false;
  page.on('dialog', async (d) => {
    if (d.type() === 'beforeunload') beforeUnloadSeen = true;
    await d.accept();
  });
  await page.reload();
  expect(beforeUnloadSeen).toBe(true);
  await expect(page.getByTestId('draft-item')).toHaveCount(1);
  await expect(page.getByTestId('draft-name').first()).toHaveText('example');
  await page.getByTestId('draft-restore').first().click();
  await expect(page.getByTestId('editor-canvas')).toBeVisible();
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 3 × 2 格');
  await expectCellColor(page, 1, 0, '#579F58');
  // 恢复后作为未手动保存工程
  await expect(page.getByTestId('save-state')).toContainText('未保存');
  // 历史仅在当前编辑会话生效：恢复草稿后撤销/重做按钮禁用
  await expect(page.getByTestId('btn-undo')).toBeDisabled();
  await expect(page.getByTestId('btn-redo')).toBeDisabled();

  // 拒绝保存授权（下载模式取消确认）：内容仍在、仍未保存
  await page.getByTestId('btn-save').click();
  await expect(page.getByTestId('dialog-confirm-download')).toBeVisible();
  await page.getByTestId('dialog-confirm-download-cancel').click();
  await expect(page.getByTestId('save-state')).toContainText('未保存');
  await expectCellColor(page, 1, 0, '#579F58');

  // 导入损坏工程：保留当前内容并给出原因
  await openFileViaChooser(page, FIXTURES.corrupt, 'btn-open');
  await expect(page.getByTestId('dialog-message')).toBeVisible();
  await expect(page.getByTestId('dialog-message')).toContainText('无法打开工程');
  await expect(page.getByTestId('dialog-message')).toContainText('损坏');
  await page.getByTestId('dialog-message-ok').click();
  await expectCellColor(page, 1, 0, '#579F58');
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 3 × 2 格');

  // 版本不支持
  await openFileViaChooser(page, FIXTURES.unsupported, 'btn-open');
  await expect(page.getByTestId('dialog-message')).toContainText('版本不支持');
  await page.getByTestId('dialog-message-ok').click();
  await expectCellColor(page, 1, 0, '#579F58');

  // 坐标越界
  await openFileViaChooser(page, FIXTURES.outOfBounds, 'btn-open');
  await expect(page.getByTestId('dialog-message')).toContainText('坐标越界');
  await page.getByTestId('dialog-message-ok').click();
  await expectCellColor(page, 1, 0, '#579F58');
  await expect(page.getByTestId('project-name')).toHaveText('example');

  // 下载模式保存：确认后标记已保存，得到的文件可再次打开
  const saved = await saveProjectViaDownload(page, 'save');
  expect(saved.fileName).toBe('example.grid');
  await expect(page.getByTestId('save-state')).toContainText('已保存');
  const dir = path.resolve('test-results', 'a07-reopen');
  fs.mkdirSync(dir, { recursive: true });
  const savedPath = path.join(dir, 'example.grid');
  fs.writeFileSync(savedPath, saved.text, 'utf8');

  await page.getByTestId('btn-close-project').click();
  await expect(page.getByTestId('new-fixed')).toBeVisible();
  await openFileViaChooser(page, savedPath, 'open-project');
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 3 × 2 格');
  await expectCellColor(page, 1, 0, '#579F58');
  await expect(page.getByTestId('save-state')).toContainText('已保存');
});
