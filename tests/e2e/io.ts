import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';

/** 读取画布上某条水平/垂直线上是否存在绿色虚线（中线）像素 */
export async function countGuidePixels(page: Page, axis: 'v' | 'h', clientCoord: number): Promise<number> {
  return page.evaluate(
    ({ axis: a, coord }) => {
      const c = document.querySelector('[data-testid="editor-canvas"]') as HTMLCanvasElement;
      const rect = c.getBoundingClientRect();
      const dpr = window.devicePixelRatio || 1;
      const ctx = c.getContext('2d');
      if (!ctx) return 0;
      const isGreenish = (d: Uint8ClampedArray): boolean =>
        d[1] > 120 && d[1] - d[0] > 18 && d[1] - d[2] > 5;
      let count = 0;
      if (a === 'v') {
        const cx = Math.round((coord - rect.left) * dpr);
        const y0 = Math.floor(rect.height * dpr * 0.15);
        const y1 = Math.floor(rect.height * dpr * 0.85);
        for (let y = y0; y < y1; y += 2) {
          for (let dx = -2; dx <= 2; dx += 1) {
            const d = ctx.getImageData(cx + dx, y, 1, 1).data;
            if (isGreenish(d)) {
              count += 1;
              break;
            }
          }
        }
      } else {
        const cy = Math.round((coord - rect.top) * dpr);
        const x0 = Math.floor(rect.width * dpr * 0.15);
        const x1 = Math.floor(rect.width * dpr * 0.85);
        for (let x = x0; x < x1; x += 2) {
          for (let dy = -2; dy <= 2; dy += 1) {
            const d = ctx.getImageData(x, cy + dy, 1, 1).data;
            if (isGreenish(d)) {
              count += 1;
              break;
            }
          }
        }
      }
      return count;
    },
    { axis, coord: clientCoord },
  );
}

export async function waitDraftSaved(page: Page): Promise<void> {
  await expect(page.getByTestId('status-draft')).toHaveAttribute('data-draft-state', 'saved', {
    timeout: 12_000,
  });
}

export async function readDownloadText(download: {
  createReadStream: () => Promise<NodeJS.ReadableStream | null>;
}): Promise<string> {
  const stream = await download.createReadStream();
  if (!stream) throw new Error('无法读取下载流');
  const chunks: Buffer[] = [];
  for await (const chunk of stream) {
    chunks.push(Buffer.from(chunk as Uint8Array));
  }
  return Buffer.concat(chunks).toString('utf8');
}

export interface SavedDownload {
  fileName: string;
  text: string;
}

/** 点击保存/另存为，确认下载副本弹窗，并返回下载的文本内容 */
export async function saveProjectViaDownload(
  page: Page,
  kind: 'save' | 'saveAs' = 'save',
): Promise<SavedDownload> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId(kind === 'save' ? 'btn-save' : 'btn-save-as').click();
  const download = await downloadPromise;
  await expect(page.getByTestId('dialog-confirm-download')).toBeVisible();
  await page.getByTestId('dialog-confirm-download-ok').click();
  const text = await readDownloadText(download);
  return { fileName: download.suggestedFilename(), text };
}

export interface PngDownload {
  fileName: string;
  buffer: Buffer;
  width: number;
  height: number;
}

/** 在导出面板点击“保存 PNG”，返回 PNG 文件内容及头部宽高 */
export async function exportPngViaDownload(page: Page): Promise<PngDownload> {
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('export-save').click();
  const download = await downloadPromise;
  const filePath = await download.path();
  if (!filePath) throw new Error('下载文件不可读');
  const buffer = fs.readFileSync(filePath);
  return {
    fileName: download.suggestedFilename(),
    buffer,
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

export async function openFileViaChooser(page: Page, filePath: string, triggerTestId: string): Promise<void> {
  const chooserPromise = page.waitForEvent('filechooser');
  await page.getByTestId(triggerTestId).click();
  const chooser = await chooserPromise;
  await chooser.setFiles(filePath);
}

export function parsePixelText(text: string): { width: number; height: number } {
  const m = /预计像素：(\d+)\s*×\s*(\d+)\s*px/.exec(text);
  if (!m) throw new Error(`无法解析像素文本: ${text}`);
  return { width: Number(m[1]), height: Number(m[2]) };
}

export function parseGridJson(text: string): {
  version: number;
  canvas: { mode: string; width?: number; height?: number };
  palette: Array<{ id: string; hex: string }>;
  cells: Array<[number, number, string]>;
  marks?: Array<[number, number, string]>;
  legend: Array<{
    colorId: string;
    label: string;
    visible: boolean;
    markLabel?: string;
    markVisible?: boolean;
  }>;
  export: Record<string, unknown>;
  annotations?: {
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
} {
  return JSON.parse(text) as never;
}
