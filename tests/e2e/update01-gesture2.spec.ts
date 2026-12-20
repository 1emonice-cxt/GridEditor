import { expect, test } from '@playwright/test';
import {
  enableAnnotate,
  rightClickCell,
  rightDragCells,
  saveJson,
  setStampChar,
} from './updateHelpers';
import { cellPoint, clickCell, expectCellColor, gotoStart, newFixed, viewInfo } from './helpers';

test('U03 阈值边界、缩放、移出画布、失焦、Esc、切换工具与其他工具右键拖动', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 12, 10);
  await enableAnnotate(page);
  await setStampChar(page, '◆');
  await page.getByTestId('zoom-reset').click();
  await page.getByTestId('zoom-center').click();
  await clickCell(page, 5, 5);
  let doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);

  // 100% 缩放：3px 位移（<5px）仍删除同一目标
  const p = await cellPoint(page, 5, 5);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(p.x + 3, p.y, { steps: 2 });
  await page.mouse.up({ button: 'right' });
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(0);
  await page.getByTestId('btn-undo').click();

  // 100% 缩放：6px 达到阈值锁定平移，拖回起点松开也不删除
  const v0 = await viewInfo(page);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(p.x + 6, p.y, { steps: 2 });
  await page.mouse.move(p.x, p.y, { steps: 2 });
  await page.mouse.up({ button: 'right' });
  const v1 = await viewInfo(page);
  expect(v1.offsetX).toBeCloseTo(v0.offsetX, 0);
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);

  // 放大到约 200%：4px 抖动仍删除
  await page.getByTestId('zoom-in').click();
  await page.getByTestId('zoom-in').click();
  await page.getByTestId('zoom-in').click();
  await page.getByTestId('zoom-center').click();
  const pz = await cellPoint(page, 5, 5);
  await page.mouse.move(pz.x, pz.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(pz.x + 4, pz.y + 1, { steps: 2 });
  await page.mouse.up({ button: 'right' });
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(0);
  await page.getByTestId('btn-undo').click();

  // 移出画布后松开：只平移、不删除
  const vc = await viewInfo(page);
  const pc = await cellPoint(page, 5, 5);
  await page.mouse.move(pc.x, pc.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(vc.box.x + vc.box.width + 60, pc.y, { steps: 4 });
  await page.mouse.up({ button: 'right' });
  await page.getByTestId('zoom-center').click();
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);

  // 失焦：取消待删除状态
  const pf = await cellPoint(page, 5, 5);
  await page.mouse.move(pf.x, pf.y);
  await page.mouse.down({ button: 'right' });
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.mouse.up({ button: 'right' });
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);

  // Esc：取消待删除状态
  const pe = await cellPoint(page, 5, 5);
  await page.mouse.move(pe.x, pe.y);
  await page.mouse.down({ button: 'right' });
  await page.keyboard.press('Escape');
  await page.mouse.up({ button: 'right' });
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);

  // 右键按住时切换工具：取消待删除状态；后续交互正常
  const pt = await cellPoint(page, 5, 5);
  await page.mouse.move(pt.x, pt.y);
  await page.mouse.down({ button: 'right' });
  await page.keyboard.press('b');
  await page.mouse.up({ button: 'right' });
  await expect(page.getByTestId('tool-brush')).toHaveAttribute('aria-pressed', 'true');
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);

  // 其他工具右键拖动：仅平移、不产生笔迹
  const vb = await viewInfo(page);
  await rightDragCells(page, [2, 2], [4, 2]);
  const va = await viewInfo(page);
  expect(va.offsetX - vb.offsetX).toBeCloseTo(2 * 28 * vb.zoom, 0);
  await expectCellColor(page, 2, 2, '#FFFFFF');
  await page.getByTestId('zoom-center').click();

  // 切回标注工具后右键删除仍正常
  await page.getByTestId('tool-annotate').click();
  await rightClickCell(page, 5, 5);
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(0);
});

test('U03 低缩放（10%）下跨目标小幅位移不删除，同一目标小幅抖动仍删除', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 30, 12);
  await enableAnnotate(page);
  await setStampChar(page, '●');
  for (let i = 0; i < 20; i += 1) {
    if ((await page.getByTestId('zoom-display').innerText()) === '10%') break;
    await page.getByTestId('zoom-out').click();
  }
  await expect(page.getByTestId('zoom-display')).toHaveText('10%');
  await clickCell(page, 10, 5);
  await clickCell(page, 11, 5);
  let doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(2);
  const pa = await cellPoint(page, 10, 5);
  const pb = await cellPoint(page, 11, 5);
  // 从 A 按下，移动到相邻的 B（位移 <5 CSS px），松开：起点终点不同标注，不删除
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(pb.x, pb.y, { steps: 2 });
  await page.mouse.up({ button: 'right' });
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(2);
  // 同一目标轻微抖动（约 0.8px）：删除 A
  await page.mouse.move(pa.x, pa.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(pa.x + 0.8, pa.y, { steps: 1 });
  await page.mouse.up({ button: 'right' });
  doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(1);
  expect(doc.annotations.cells[0].x).toBe(11);
});
