import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { FIXTURES, gotoStart } from './helpers';
import { openFileViaChooser } from './io';

test('生成界面截图（1366×768 与 1920×1080）用于视觉验收记录', async ({ page }) => {
  test.setTimeout(120_000);
  const dir = path.resolve('docs', 'screenshots');
  fs.mkdirSync(dir, { recursive: true });
  const sample = path.resolve('examples', 'sample-cross.grid');
  const hasSample = fs.existsSync(sample);

  for (const vp of [
    { width: 1366, height: 768, tag: '1366x768' },
    { width: 1920, height: 1080, tag: '1920x1080' },
  ]) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await gotoStart(page);
    // 如有旧草稿提示不影响起始页截图布局
    await page.screenshot({ path: path.join(dir, `start-${vp.tag}.png`) });

    if (hasSample) {
      await openFileViaChooser(page, sample, 'open-project');
    } else {
      await openFileViaChooser(page, FIXTURES.example, 'open-project');
    }
    await expect(page.getByTestId('editor-canvas')).toBeVisible();
    await page.getByTestId('guide-v').click();
    await page.getByTestId('guide-h').click();
    await page.screenshot({ path: path.join(dir, `editor-${vp.tag}.png`) });
    await page.getByTestId('btn-export').click();
    await expect(page.getByTestId('export-preview-canvas')).toBeVisible();
    await page.screenshot({ path: path.join(dir, `export-${vp.tag}.png`) });
    await page.getByTestId('export-back').click();
    await page.getByTestId('btn-close-project').click();
    await expect(page.getByTestId('new-fixed')).toBeVisible();
  }
});
