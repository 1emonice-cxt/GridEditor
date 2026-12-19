import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { clickCell, expectCellColor, FIXTURES, gotoStart, newFixed } from './helpers';
import {
  exportPngViaDownload,
  openFileViaChooser,
  parseGridJson,
  parsePixelText,
  saveProjectViaDownload,
  waitDraftSaved,
} from './io';

const LIVE = process.env.PW_LIVE_CHECK === '1';

test.describe('部署后线上验证（GitHub Pages）', () => {
  test.skip(!LIVE, '仅在 PW_LIVE_CHECK=1 且 PW_BASE_URL 指向已部署站点时运行');

  test('线上站点：资源加载、绘制、工程保存/读取、PNG 导出、草稿恢复与署名', async ({ page }) => {
    test.setTimeout(150_000);
    const errors: string[] = [];
    const failedRequests: string[] = [];
    const badResponses: string[] = [];
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(`console: ${m.text()}`);
    });
    page.on('requestfailed', (r) => failedRequests.push(`${r.method()} ${r.url()} ${r.failure()?.errorText ?? ''}`));
    page.on('response', (r) => {
      if (r.status() >= 400) badResponses.push(`${r.status()} ${r.url()}`);
    });

    await gotoStart(page);
    await expect(page).toHaveTitle('网格设计图编辑器');
    await expect(page.getByTestId('author-signature-start')).toHaveText('レモン氷');
    const shotDir = path.resolve('test-results', 'pages-live');
    fs.mkdirSync(shotDir, { recursive: true });
    await page.screenshot({ path: path.join(shotDir, 'live-home.png') });
    expect(page.url()).toContain('/GridEditor/');
    const resources = await page.evaluate(() =>
      performance.getEntriesByType('resource').map((r) => (r as PerformanceResourceTiming).name),
    );
    expect(resources.some((u) => u.includes('/assets/'))).toBe(true);

    // 新建图纸并绘制
    await newFixed(page, 12, 12);
    await expect(page.getByTestId('status-size')).toHaveText('固定图纸 12 × 12 格');
    await clickCell(page, 2, 3);
    await expectCellColor(page, 2, 3, '#579F58');
    await expect(page.getByTestId('author-signature-editor')).toHaveText('レモン氷');

    // 工程保存（下载副本）并校验内容
    const saved = await saveProjectViaDownload(page, 'saveAs');
    const parsed = parseGridJson(saved.text);
    expect(parsed.canvas).toEqual({ mode: 'fixed', width: 12, height: 12 });
    expect(parsed.cells).toContainEqual([2, 3, 'green-dark']);
    expect(saved.text).not.toContain('レモン氷');

    // 打开示例工程（读取 .grid）
    await openFileViaChooser(page, FIXTURES.example, 'btn-open');
    await expect(page.getByTestId('project-name')).toHaveText('example');
    await expect(page.getByTestId('status-size')).toHaveText('固定图纸 3 × 2 格');
    await expectCellColor(page, 0, 0, '#579F58');

    // 修改 → 等待草稿保存 → 刷新 → 恢复（示例调色盘只有 g/w，默认选中 g）
    await clickCell(page, 1, 0);
    await expectCellColor(page, 1, 0, '#579F58');
    await expect(page.getByTestId('save-state')).toContainText('未保存');
    await waitDraftSaved(page);
    page.on('dialog', (d) => {
      void d.accept();
    });
    await page.reload();
    await expect(page.getByTestId('draft-item')).toHaveCount(1);
    await page.getByTestId('draft-restore').first().click();
    await expect(page.getByTestId('editor-canvas')).toBeVisible();
    await expect(page.getByTestId('status-size')).toHaveText('固定图纸 3 × 2 格');
    await expectCellColor(page, 1, 0, '#579F58');
    await page.screenshot({ path: path.join(shotDir, 'live-editor-after-restore.png') });

    // PNG 导出
    await page.getByTestId('btn-export').click();
    await expect(page.getByTestId('export-preview-canvas')).toBeVisible();
    await page.getByTestId('export-title').fill('线上部署验证');
    const size = parsePixelText(await page.getByTestId('export-pixel-size').innerText());
    const png = await exportPngViaDownload(page);
    expect(png.width).toBe(size.width);
    expect(png.height).toBe(size.height);
    expect(png.buffer.subarray(1, 4).toString('ascii')).toBe('PNG');
    await page.getByTestId('export-back').click();

    // 无控制台异常、无失败或 4xx 资源请求
    expect(errors, JSON.stringify(errors)).toEqual([]);
    expect(failedRequests, JSON.stringify(failedRequests)).toEqual([]);
    expect(badResponses, JSON.stringify(badResponses)).toEqual([]);
  });
});
