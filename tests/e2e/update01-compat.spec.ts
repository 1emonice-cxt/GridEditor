import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { enableAnnotate, rightClickCell, rightDragCells, setAnnotateMode, setStampChar } from './updateHelpers';
import { clickCell, dragCells, expectCellColor, FIXTURES, gotoStart, newFixed } from './helpers';
import { openFileViaChooser, parseGridJson, saveProjectViaDownload } from './io';

test('U09 旧 v1 工程读取（空标注）、另存写出 v2 可重开、损坏标注文件保护当前内容', async ({ page }) => {
  await gotoStart(page);
  await openFileViaChooser(page, FIXTURES.example, 'open-project');
  await expect(page.getByTestId('project-name')).toHaveText('example');
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 3 × 2 格');
  await expectCellColor(page, 0, 0, '#579F58');

  // 保存写出 v2；旧工程不含标注则 annotations 为空集合，原内容/设置保持不变
  const saved = await saveProjectViaDownload(page, 'save');
  const parsed = parseGridJson(saved.text);
  expect(parsed.version).toBe(3);
  expect(parsed.annotations).toEqual({ cells: [], areas: [] });
  expect(parsed.cells).toHaveLength(2);
  expect(parsed.legend.find((l) => l.colorId === 'g')?.label).toBe('草地');

  // 将 v2 文件写盘并重新打开
  const dir = path.resolve('test-results', 'update01');
  fs.mkdirSync(dir, { recursive: true });
  const v2Path = path.join(dir, 'example-v2.grid');
  fs.writeFileSync(v2Path, saved.text, 'utf8');
  await openFileViaChooser(page, v2Path, 'btn-open');
  await expect(page.getByTestId('project-name')).toHaveText('example-v2');
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 3 × 2 格');
  await expectCellColor(page, 0, 0, '#579F58');

  // 含冲突标注的损坏文件：在切换前被拒绝，当前内容保持不变
  const raw = JSON.parse(fs.readFileSync(FIXTURES.example, 'utf8')) as Record<string, unknown>;
  raw.version = 2;
  raw.annotations = {
    cells: [],
    areas: [
      { id: 'a1', x: 0, y: 0, width: 2, height: 1, text: '一', colorMode: 'auto', color: null },
      { id: 'a2', x: 1, y: 0, width: 2, height: 1, text: '二', colorMode: 'auto', color: null },
    ],
  };
  const badPath = path.join(dir, 'bad-annotations.grid');
  fs.writeFileSync(badPath, JSON.stringify(raw), 'utf8');
  await openFileViaChooser(page, badPath, 'btn-open');
  await expect(page.getByTestId('dialog-message')).toBeVisible();
  await expect(page.getByTestId('dialog-message')).toContainText('无法打开工程');
  await expect(page.getByTestId('dialog-message')).toContainText('重叠');
  await page.getByTestId('dialog-message-ok').click();
  await expect(page.getByTestId('project-name')).toHaveText('example-v2');
  await expectCellColor(page, 0, 0, '#579F58');
});

test('U09 未保存标记：标注增删改/替换/样式触发；平移、缩放、输入变更、预览与取消不触发', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 6, 6);
  await expect(page.getByTestId('save-state')).toContainText('已保存');
  await enableAnnotate(page);

  // 平移、缩放、切换模式、字符输入、区域草稿预览与取消：不产生保存基准变更
  await rightDragCells(page, [2, 2], [3, 3]);
  await page.mouse.wheel(0, -200);
  await setStampChar(page, '中');
  await setAnnotateMode(page, 'area');
  await dragCells(page, [1, 1], [3, 2]);
  await page.getByTestId('area-text-input').fill('草稿预览');
  await page.getByTestId('annotation-color-custom').click();
  await page.getByTestId('area-cancel').click();
  await expect(page.getByTestId('save-state')).toContainText('已保存');

  // 确认区域标注：变为未保存；撤销后回到保存基准
  await setAnnotateMode(page, 'area');
  await dragCells(page, [1, 1], [3, 2]);
  await page.getByTestId('area-text-input').fill('确定标注');
  await page.getByTestId('area-confirm').click();
  await expect(page.getByTestId('save-state')).toContainText('未保存');
  await page.getByTestId('btn-undo').click();
  await expect(page.getByTestId('save-state')).toContainText('已保存');
  await page.getByTestId('btn-redo').click();
  await expect(page.getByTestId('save-state')).toContainText('未保存');
  await page.getByTestId('btn-undo').click();
  await expect(page.getByTestId('save-state')).toContainText('已保存');

  // 单格盖印与右键删除同样触发未保存；撤销可回到保存基准
  await setAnnotateMode(page, 'cell');
  await setStampChar(page, '★');
  await clickCell(page, 4, 4);
  await expect(page.getByTestId('save-state')).toContainText('未保存');
  await rightClickCell(page, 4, 4);
  await expect(page.getByTestId('save-state')).toContainText('已保存');
});
