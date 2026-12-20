import { expect, type Page } from '@playwright/test';
import { cellPoint } from './helpers';
import { parseGridJson, saveProjectViaDownload } from './io';

export async function enableAnnotate(page: Page): Promise<void> {
  await page.getByTestId('tool-annotate').click();
  await expect(page.getByTestId('tool-annotate')).toHaveAttribute('aria-pressed', 'true');
}

export async function setAnnotateMode(page: Page, mode: 'cell' | 'area'): Promise<void> {
  await page.getByTestId(`annotate-mode-${mode}`).click();
  await expect(page.getByTestId(`annotate-mode-${mode}`)).toHaveAttribute('aria-pressed', 'true');
}

export async function setStampChar(page: Page, text: string): Promise<void> {
  await page.getByTestId('stamp-input').fill(text);
}

export async function rightClickCell(page: Page, gx: number, gy: number, jitterX = 0, jitterY = 0): Promise<void> {
  const p = await cellPoint(page, gx, gy);
  await page.mouse.move(p.x, p.y);
  await page.mouse.down({ button: 'right' });
  if (jitterX !== 0 || jitterY !== 0) {
    await page.mouse.move(p.x + jitterX, p.y + jitterY, { steps: 2 });
  }
  await page.mouse.up({ button: 'right' });
}

export async function rightDragCells(
  page: Page,
  from: [number, number],
  to: [number, number],
  steps = 4,
): Promise<void> {
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(b.x, b.y, { steps });
  await page.mouse.up({ button: 'right' });
}

export async function dblClickCell(page: Page, gx: number, gy: number): Promise<void> {
  const p = await cellPoint(page, gx, gy);
  await page.mouse.dblclick(p.x, p.y);
}

export async function saveJson(page: Page): Promise<{
  version: number;
  annotations: {
    cells: Array<{ x: number; y: number; text: string; colorMode: string; color: string | null }>;
    areas: Array<{
      id: string;
      x: number;
      y: number;
      width: number;
      height: number;
      text: string;
      colorMode: string;
      color: string | null;
    }>;
  };
  cells: Array<[number, number, string]>;
  marks: Array<[number, number, string]>;
  export: Record<string, unknown>;
}> {
  const saved = await saveProjectViaDownload(page, 'save');
  return parseGridJson(saved.text) as never;
}

/** 在区域模式下拖动矩形并填写文字创建区域标注 */
export async function createArea(
  page: Page,
  from: [number, number],
  to: [number, number],
  text: string,
  options: { expectConflict?: boolean; confirm?: boolean } = {},
): Promise<void> {
  if ((await page.getByTestId('annotate-mode-area').getAttribute('aria-pressed')) !== 'true') {
    await setAnnotateMode(page, 'area');
  }
  const a = await cellPoint(page, from[0], from[1]);
  const b = await cellPoint(page, to[0], to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('area-text-input')).toBeVisible();
  await page.getByTestId('area-text-input').fill(text);
  if (options.expectConflict) {
    await expect(page.getByTestId('area-conflict')).toBeVisible();
    await expect(page.getByTestId('area-confirm')).toBeDisabled();
    return;
  }
  if (options.confirm === false) return;
  await expect(page.getByTestId('area-confirm')).toBeEnabled();
  await page.getByTestId('area-confirm').click();
  await expect(page.getByTestId('area-text-input')).toHaveCount(0);
}
