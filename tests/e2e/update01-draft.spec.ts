import { expect, test } from '@playwright/test';
import {
  enableAnnotate,
  saveJson,
  setAnnotateMode,
  setStampChar,
} from './updateHelpers';
import { cellPixelStats } from './updatePixelHelpers';
import { clickCell, dragCells, gotoStart, newFixed } from './helpers';
import { waitDraftSaved } from './io';

test('U09 旧版 v1 草稿恢复为空标注；新标注写入自动草稿并在刷新后完整恢复', async ({ page }) => {
  await gotoStart(page);

  // 向 IndexedDB 注入一条旧版 v1 草稿（无 annotations 字段）
  const v1Draft = {
    format: 'grid-design',
    version: 1,
    canvas: { mode: 'fixed', width: 3, height: 2 },
    palette: [
      { id: 'g', hex: '#579F58' },
      { id: 'w', hex: '#FFFFFF' },
    ],
    cells: [[1, 1, 'g']],
    legend: [
      { colorId: 'g', label: '草地', visible: true },
      { colorId: 'w', label: '白石', visible: true },
    ],
    export: {
      title: '',
      description: '',
      signature: '',
      area: { mode: 'full' },
      cellSize: 18,
      gap: 3,
      radius: 4,
      showBorder: true,
      showBlank: true,
      background: '#FAFAF2',
      showLegend: true,
      showCounts: false,
    },
  };
  await page.evaluate(async (content) => {
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('grid-editor-drafts', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('drafts')) {
          db.createObjectStore('drafts', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction('drafts', 'readwrite');
        tx.objectStore('drafts').put({
          id: 'old-session:old-project',
          sessionId: 'old-session',
          projectId: 'old-project',
          projectName: '旧版草稿',
          updatedAt: Date.now(),
          revision: 1,
          content,
          savedBaseline: null,
        });
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  }, JSON.stringify(v1Draft));
  await page.reload();
  await expect(page.getByTestId('draft-item')).toHaveCount(1);
  await expect(page.getByTestId('draft-name').first()).toHaveText('旧版草稿');
  await page.getByTestId('draft-restore').first().click();
  await expect(page.getByTestId('editor-canvas')).toBeVisible();
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 3 × 2 格');
  await expect(page.getByTestId('save-state')).toContainText('未保存');
  let doc = await saveJson(page);
  expect(doc.version).toBe(3);
  expect(doc.annotations).toEqual({ cells: [], areas: [] });
  expect(doc.marks).toEqual([]);
  expect(doc.cells).toContainEqual([1, 1, 'g']);

  // 新建工程并添加标注，等待自动草稿保存
  await page.getByTestId('btn-close-project').click();
  await expect(page.getByTestId('new-fixed')).toBeVisible();
  await newFixed(page, 6, 6);
  await enableAnnotate(page);
  await setStampChar(page, '★');
  await clickCell(page, 1, 1);
  await setAnnotateMode(page, 'area');
  await dragCells(page, [3, 2], [4, 3]);
  await page.getByTestId('area-text-input').fill('草稿区域\n第二行');
  await page.getByTestId('area-confirm').click();
  await expect(page.getByTestId('save-state')).toContainText('未保存');
  await waitDraftSaved(page);

  // 刷新（原生 beforeunload 确认）→ 恢复草稿：标注内容与保存前一致
  page.on('dialog', (d) => {
    void d.accept();
  });
  await page.reload();
  await expect(page.getByTestId('draft-name').first()).toHaveText('未命名工程');
  await page.getByTestId('draft-restore').first().click();
  await expect(page.getByTestId('editor-canvas')).toBeVisible();
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 6 × 6 格');
  await expect.poll(async () => (await cellPixelStats(page, 1, 1)).dark).toBeGreaterThan(3);
  doc = await saveJson(page);
  expect(doc.annotations.cells).toMatchObject([{ x: 1, y: 1, text: '★', colorMode: 'auto' }]);
  expect(doc.annotations.areas).toHaveLength(1);
  expect(doc.annotations.areas[0]).toMatchObject({
    x: 3,
    y: 2,
    width: 2,
    height: 2,
    text: '草稿区域\n第二行',
    colorMode: 'auto',
  });
});
