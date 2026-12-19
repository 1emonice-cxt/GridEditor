import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { clickCell, expectCellColor, FIXTURES, gotoStart } from './helpers';
import { openFileViaChooser, parseGridJson, saveProjectViaDownload } from './io';

test('A06 读取示例 JSON、自定义颜色与中文说明、另存重开逐项相同，原文件不变', async ({ page }) => {
  await gotoStart(page);
  const originalText = fs.readFileSync(FIXTURES.example, 'utf8');
  await openFileViaChooser(page, FIXTURES.example, 'open-project');
  await expect(page.getByTestId('project-name')).toHaveText('example');
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 3 × 2 格');
  await expect(page.getByTestId('save-state')).toContainText('已保存');
  await expectCellColor(page, 0, 0, '#579F58');

  // 自定义颜色：大小写规范化、进入调色盘并选中
  await page.getByTestId('add-color-toggle').click();
  await page.getByTestId('custom-hex-input').fill('#42b883');
  await page.getByTestId('custom-add').click();
  await expect(page.getByTestId('selected-color')).toContainText('#42B883');
  await expect(page.getByTestId('swatch-custom-42b883')).toHaveAttribute('data-selected', 'true');

  // 同值复用：再次添加相同颜色不会新增，只选中已有颜色
  await page.getByTestId('add-color-toggle').click();
  await page.getByTestId('custom-hex-input').fill('42B883');
  await page.getByTestId('custom-add').click();
  await expect(page.getByTestId('swatch-custom-42b883')).toHaveCount(1);
  await expect(page.getByTestId('selected-color')).toContainText('#42B883');

  // 非法 HEX 提示且保留输入
  await page.getByTestId('add-color-toggle').click();
  await page.getByTestId('custom-hex-input').fill('#12');
  await page.getByTestId('custom-add').click();
  await expect(page.getByTestId('custom-color-error')).toContainText('六位 HEX');
  await expect(page.getByTestId('custom-hex-input')).toHaveValue('#12');
  await page.getByTestId('add-color-toggle').click();

  // 用自定义颜色绘制并添加中文说明
  await clickCell(page, 1, 0);
  await expectCellColor(page, 1, 0, '#42B883');
  await page.getByTestId('btn-export').click();
  await page.getByTestId('legend-label-g').fill('草地说明（中文）');
  await page.getByTestId('export-title').fill('自定义布局');
  await page.getByTestId('export-back').click();

  // 另存为下载副本并确认
  const savedAs = await saveProjectViaDownload(page, 'saveAs');
  expect(savedAs.fileName).toBe('example - 副本.grid');
  const parsed = parseGridJson(savedAs.text);
  expect(parsed.palette.find((p) => p.hex === '#42B883')?.id).toBe('custom-42b883');
  expect(parsed.cells).toHaveLength(3);
  expect(parsed.cells).toContainEqual([1, 0, 'custom-42b883']);
  expect(parsed.legend.find((l) => l.colorId === 'g')?.label).toBe('草地说明（中文）');
  expect(parsed.export.title).toBe('自定义布局');
  // 原文件未被修改
  expect(fs.readFileSync(FIXTURES.example, 'utf8')).toBe(originalText);

  // 将下载的副本写盘后重新打开，逐项一致
  const reopenDir = path.resolve('test-results', 'a06-reopen');
  fs.mkdirSync(reopenDir, { recursive: true });
  const reopenPath = path.join(reopenDir, 'example - 副本.grid');
  fs.writeFileSync(reopenPath, savedAs.text, 'utf8');
  await openFileViaChooser(page, reopenPath, 'btn-open');
  await expect(page.getByTestId('project-name')).toHaveText('example - 副本');
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 3 × 2 格');
  await expect(page.getByTestId('save-state')).toContainText('已保存');
  await expectCellColor(page, 1, 0, '#42B883');
  await expect(page.getByTestId('swatch-custom-42b883')).toBeVisible();
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('export-title')).toHaveValue('自定义布局');
  await expect(page.getByTestId('legend-label-g')).toHaveValue('草地说明（中文）');
  await page.getByTestId('export-back').click();
  // 重开后再次另存，内容完全一致（逐项持久化字段）
  const again = await saveProjectViaDownload(page, 'saveAs');
  expect(again.text).toBe(savedAs.text);
});
