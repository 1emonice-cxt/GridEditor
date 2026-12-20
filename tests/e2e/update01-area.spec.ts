import { expect, test } from '@playwright/test';
import { dblClickCell, enableAnnotate, saveJson, setAnnotateMode, setStampChar } from './updateHelpers';
import { cellPoint, clickCell, dragCells, gotoStart, newFixed } from './helpers';

test('U06 区域文字：反向框选、多行预览、相邻允许、冲突阻止、双击编辑与取消、过长提示、使用选区', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 10, 8);
  await enableAnnotate(page);
  await setAnnotateMode(page, 'area');

  // 反向拖动 (4,2) → (2,1)：3×2
  const a = await cellPoint(page, 4, 2);
  const b = await cellPoint(page, 2, 1);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('area-draft-title')).toContainText('3 × 2 格');
  await expect(page.getByTestId('area-draft-title')).toContainText('列 3，行 2');
  await page.getByTestId('area-text-input').fill('第一行\n第二行 文本');
  await expect(page.getByTestId('area-confirm')).toBeEnabled();
  await expect
    .poll(() =>
      page.evaluate(() => {
        const c = document.querySelector('[data-testid="area-preview-canvas"]') as HTMLCanvasElement | null;
        const ctx = c?.getContext('2d');
        if (!c || !ctx) return 0;
        const d = ctx.getImageData(0, 0, c.width, c.height).data;
        let dark = 0;
        for (let i = 0; i < d.length; i += 4) {
          if (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2] < 120) dark += 1;
        }
        return dark;
      }),
    )
    .toBeGreaterThan(10);
  await page.getByTestId('area-confirm').click();
  let doc = await saveJson(page);
  expect(doc.version).toBe(3);
  expect(doc.annotations.areas).toHaveLength(1);
  expect(doc.annotations.areas[0]).toMatchObject({
    x: 2,
    y: 1,
    width: 3,
    height: 2,
    text: '第一行\n第二行 文本',
    colorMode: 'auto',
    color: null,
  });

  // 边缘相邻区域允许
  await dragCells(page, [5, 1], [6, 2]);
  await page.getByTestId('area-text-input').fill('相邻');
  await expect(page.getByTestId('area-confirm')).toBeEnabled();
  await page.getByTestId('area-confirm').click();
  doc = await saveJson(page);
  expect(doc.annotations.areas).toHaveLength(2);

  // 与已有区域共享格子：从区域外起拖，框选范围与既有区域重叠 → 冲突高亮阻止提交
  await dragCells(page, [4, 0], [5, 1]);
  await page.getByTestId('area-text-input').fill('冲突区域');
  await expect(page.getByTestId('area-conflict')).toBeVisible();
  await expect(page.getByTestId('area-confirm')).toBeDisabled();
  await page.getByTestId('area-cancel').click();
  await expect(page.getByTestId('area-text-input')).toHaveCount(0);

  // 覆盖单格标注：冲突阻止
  await setAnnotateMode(page, 'cell');
  await setStampChar(page, '★');
  await clickCell(page, 8, 6);
  await setAnnotateMode(page, 'area');
  await dragCells(page, [7, 5], [8, 6]);
  await page.getByTestId('area-text-input').fill('覆盖单格');
  await expect(page.getByTestId('area-conflict')).toContainText('覆盖了单格标注 (8, 6)');
  await expect(page.getByTestId('area-confirm')).toBeDisabled();
  await page.getByTestId('area-cancel').click();

  // 双击既有区域标注编辑文字与颜色
  await dblClickCell(page, 3, 1);
  await expect(page.getByTestId('area-draft-title')).toContainText('编辑区域标注');
  await expect(page.getByTestId('area-text-input')).toHaveValue('第一行\n第二行 文本');
  await page.getByTestId('area-text-input').fill('修改后的文字');
  await page.getByTestId('annotation-color-custom').click();
  await page.getByTestId('annotation-color-hex').fill('#ff00aa');
  await expect(page.getByTestId('annotation-color-error')).toHaveCount(0);
  await expect(page.getByTestId('area-confirm')).toBeEnabled();
  await page.getByTestId('area-confirm').click();
  doc = await saveJson(page);
  expect(doc.annotations.areas).toHaveLength(2);
  expect(doc.annotations.areas.find((x) => x.x === 2)).toMatchObject({
    x: 2,
    y: 1,
    width: 3,
    height: 2,
    text: '修改后的文字',
    colorMode: 'custom',
    color: '#FF00AA',
  });

  // 编辑中 Esc 取消：保留原标注
  await dblClickCell(page, 4, 2);
  await expect(page.getByTestId('area-text-input')).toBeVisible();
  await page.getByTestId('area-text-input').fill('不应保存');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('area-text-input')).toHaveCount(0);
  doc = await saveJson(page);
  expect(doc.annotations.areas.find((x) => x.x === 2)?.text).toBe('修改后的文字');
  expect(doc.annotations.areas).toHaveLength(2);

  // 单格模式下双击区域：打开编辑且不同时盖印/新建选区
  await setAnnotateMode(page, 'cell');
  await setStampChar(page, '●');
  await dblClickCell(page, 5, 1);
  await expect(page.getByTestId('area-draft-title')).toContainText('编辑区域标注');
  await page.getByTestId('area-cancel').click();
  await expect(page.getByTestId('status-selection')).toHaveText('无选区');
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);
  expect(doc.annotations.cells[0]).toMatchObject({ x: 8, y: 6, text: '★' });
  expect(doc.annotations.areas.find((x) => x.x === 5)?.text).toBe('相邻');

  // 文本过长：提示且禁止提交，不截断
  await setAnnotateMode(page, 'area');
  await dragCells(page, [0, 5], [0, 6]);
  await page.getByTestId('area-text-input').fill('A'.repeat(250));
  await expect(page.getByTestId('area-overflow')).toContainText('减少文字或扩大选区');
  await expect(page.getByTestId('area-confirm')).toBeDisabled();
  await page.getByTestId('area-cancel').click();

  // 使用已有矩形选区创建标注
  await page.getByTestId('tool-select').click();
  await dragCells(page, [2, 4], [4, 5]);
  await expect(page.getByTestId('status-selection')).toHaveText('选区 3 × 2');
  await enableAnnotate(page);
  await expect(page.getByTestId('use-selection-area')).toBeEnabled();
  await page.getByTestId('use-selection-area').click();
  await expect(page.getByTestId('area-draft-title')).toContainText('3 × 2 格');
  await page.getByTestId('area-text-input').fill('来自选区');
  await page.getByTestId('area-confirm').click();
  doc = await saveJson(page);
  expect(doc.annotations.areas).toHaveLength(3);
  expect(doc.annotations.areas.find((x) => x.text === '来自选区')).toMatchObject({
    x: 2,
    y: 4,
    width: 3,
    height: 2,
  });
});