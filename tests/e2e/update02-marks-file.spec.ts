import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { gotoStart, newFixed } from './helpers';
import {
  exportPngViaDownload,
  openFileViaChooser,
  parseGridJson,
  saveProjectViaDownload,
} from './io';
import {
  clickVertex,
  enableMark,
  expectColorNear,
  nearVertexColor,
  pngPixel,
} from './update02-markHelpers';

test('标记：v3 工程往返、旧 v2 兼容，导出 PNG 在交叉点绘制实心圆点（含边界顶点与纯标记自动裁剪）', async ({
  page,
}) => {
  await gotoStart(page);
  await newFixed(page, 6, 4);
  await enableMark(page);
  await clickVertex(page, 2, 1);
  await page.getByTestId('mark-swatch-blue').click();
  await clickVertex(page, 0, 0);

  const saved = await saveProjectViaDownload(page, 'saveAs');
  const json = parseGridJson(saved.text);
  expect(json.version).toBe(3);
  expect(json.marks).toEqual([
    [0, 0, 'blue'],
    [2, 1, 'red'],
  ]);
  expect(json.export.layout).toBe('horizontal');
  expect(json.export.scale).toBe(2);

  // 重开 v3 文件
  const dir = path.resolve('test-results', 'update02');
  fs.mkdirSync(dir, { recursive: true });
  const v3Path = path.join(dir, 'marks-v3.grid');
  fs.writeFileSync(v3Path, saved.text, 'utf8');
  await openFileViaChooser(page, v3Path, 'btn-open');
  await expect(page.getByTestId('project-name')).toHaveText('marks-v3');
  await page.getByTestId('tool-mark').click();
  await nearVertexColor(page, 2, 1, [227, 77, 89]);
  await nearVertexColor(page, 0, 0, [56, 117, 190]);

  // 导出：默认横向 + 2×，6×4 无右侧文字 → 438×322 px
  await page.getByTestId('btn-export').click();
  await expect(page.getByTestId('export-pixel-size')).toHaveText('预计像素：438 × 322 px');
  const png = await exportPngViaDownload(page);
  expect([png.width, png.height]).toEqual([438, 322]);
  // 顶点 (2,1)：逻辑 (48+42-1.5, 40+21-1.5) → 2× 像素 (177,119)；顶点 (0,0) 边界顶点 → (93,77)
  expectColorNear(await pngPixel(page, png.buffer, 177, 119), [227, 77, 89]);
  expectColorNear(await pngPixel(page, png.buffer, 93, 77), [56, 117, 190]);
  await page.getByTestId('export-back').click();

  // 旧 v2 文件（无 marks 字段）仍可打开，另存升级为 v3 空标记
  const v1Raw = JSON.parse(
    fs.readFileSync(path.resolve('tests/fixtures/example.grid'), 'utf8'),
  ) as Record<string, unknown>;
  const v2Path = path.join(dir, 'legacy-v2.grid');
  fs.writeFileSync(v2Path, JSON.stringify({ ...v1Raw, version: 2 }), 'utf8');
  await openFileViaChooser(page, v2Path, 'btn-open');
  await expect(page.getByTestId('project-name')).toHaveText('legacy-v2');
  const legacySaved = await saveProjectViaDownload(page, 'saveAs');
  const legacyJson = parseGridJson(legacySaved.text);
  expect(legacyJson.version).toBe(3);
  expect(legacyJson.marks).toEqual([]);

  // 纯标记图纸：自动裁剪范围包含标记周围格，导出仍绘制圆点
  await page.getByTestId('btn-close-project').click();
  await expect(page.getByTestId('new-fixed')).toBeVisible();
  await newFixed(page, 6, 4);
  await enableMark(page);
  await clickVertex(page, 3, 2);
  await page.getByTestId('btn-export').click();
  await page.getByTestId('export-area-mode').selectOption('bounds');
  await expect(page.getByTestId('export-range-info')).toContainText('x 2，y 1，2 × 2 格');
  await expect(page.getByTestId('export-pixel-size')).toHaveText('预计像素：270 × 238 px');
  const onlyMarks = await exportPngViaDownload(page);
  expect([onlyMarks.width, onlyMarks.height]).toEqual([270, 238]);
  // 2×2 网格中心交叉点 (3,2)：逻辑 (48+21-1.5, 40+21-1.5) → 像素 (135,119)
  expectColorNear(await pngPixel(page, onlyMarks.buffer, 135, 119), [227, 77, 89]);
});
