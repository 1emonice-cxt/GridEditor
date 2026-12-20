import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { cellPoint, expectCellColor, gotoStart } from './helpers';
import { exportPngViaDownload, openFileViaChooser, parsePixelText } from './io';

/** 示例布局：11×11 同心方环 + 十字中线 + 中心点（与参考图风格一致但非复刻） */
function buildSampleDoc(): Record<string, unknown> {
  const size = 11;
  const palette = [
    { id: 'green-dark', hex: '#579F58' },
    { id: 'green-light', hex: '#C5E59A' },
    { id: 'blue', hex: '#3875BE' },
    { id: 'red', hex: '#E34D59' },
    { id: 'orange', hex: '#F28C45' },
  ];
  const legend = [
    { colorId: 'orange', label: '草地中点', visible: true },
    { colorId: 'red', label: '草地中线', visible: true },
    { colorId: 'green-dark', label: '第二层绿地 · 深绿', visible: true },
    { colorId: 'green-light', label: '第三层绿地 · 浅绿', visible: true },
    { colorId: 'blue', label: '第五层绿地', visible: true },
  ];
  const map = new Map<string, string>();
  const put = (x: number, y: number, id: string): void => {
    map.set(`${x},${y}`, id);
  };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const onBorder = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      if (onBorder) {
        put(x, y, 'green-dark');
        continue;
      }
      const ring2 = x >= 2 && x <= size - 3 && y >= 2 && y <= size - 3 && (x === 2 || x === size - 3 || y === 2 || y === size - 3);
      if (ring2) put(x, y, 'green-light');
    }
  }
  for (const [bx, by] of [[3, 3], [6, 3], [3, 6], [6, 6]]) {
    for (let dy = 0; dy < 2; dy += 1) {
      for (let dx = 0; dx < 2; dx += 1) put(bx + dx, by + dy, 'blue');
    }
  }
  for (let i = 1; i < size - 1; i += 1) {
    put(5, i, 'red');
    put(i, 5, 'red');
  }
  put(5, 5, 'orange');

  const cells = [...map.entries()]
    .map(([k, id]) => {
      const [x, y] = k.split(',').map(Number);
      return [x, y, id] as [number, number, string];
    })
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);

  return {
    format: 'grid-design',
    version: 1,
    canvas: { mode: 'fixed', width: size, height: size },
    palette,
    cells,
    legend,
    export: {
      title: '花园样板',
      description: '11 × 11 · 每格 16px',
      signature: '— 示例署名 —',
      area: { mode: 'full' },
      cellSize: 16,
      gap: 2,
      radius: 4,
      showBorder: true,
      showBlank: true,
      background: '#FAFAF2',
      showLegend: true,
      showCounts: false,
    },
  };
}

test('生成示例工程 examples/sample-cross.grid 并由程序真实导出对应 PNG，验证两者一致', async ({ page }) => {
  const examplesDir = path.resolve('examples');
  fs.mkdirSync(examplesDir, { recursive: true });
  const gridPath = path.join(examplesDir, 'sample-cross.grid');
  const pngPath = path.join(examplesDir, 'sample-cross.png');
  const sample = buildSampleDoc();
  fs.writeFileSync(gridPath, `${JSON.stringify(sample, null, 2)}\n`, 'utf8');
  if (fs.existsSync(pngPath)) fs.unlinkSync(pngPath);

  await gotoStart(page);
  await openFileViaChooser(page, gridPath, 'open-project');
  await expect(page.getByTestId('project-name')).toHaveText('sample-cross');
  await expect(page.getByTestId('status-size')).toHaveText('固定图纸 11 × 11 格');
  await expectCellColor(page, 0, 0, '#579F58');
  await expectCellColor(page, 5, 5, '#F28C45');
  await expectCellColor(page, 5, 1, '#E34D59');
  await expectCellColor(page, 3, 3, '#3875BE');
  await expectCellColor(page, 2, 2, '#C5E59A');
  await expectCellColor(page, 1, 1, '#FFFFFF');

  // 打开导出面板，导出并保存到 examples/
  await page.getByTestId('btn-export').click();
  const size = parsePixelText(await page.getByTestId('export-pixel-size').innerText());
  const png = await exportPngViaDownload(page);
  fs.writeFileSync(pngPath, png.buffer);
  expect(png.fileName).toBe('sample-cross.png');
  expect(png.width).toBe(size.width);
  expect(png.height).toBe(size.height);
  // 版式确定：横向图左文右（标题/注释/图例/署名在右侧）、2× 清晰度
  expect(size).toEqual({ width: 1026, height: 860 });

  // 在浏览器解码实际导出的 PNG，按布局公式采样格心像素，验证与 .grid 一致
  const dataUrl = `data:image/png;base64,${png.buffer.toString('base64')}`;
  const samples = await page.evaluate(
    async ({ url, gridX, gridY, cellSize, gap }) => {
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const ctx = c.getContext('2d');
      if (!ctx) return [];
      ctx.drawImage(img, 0, 0);
      const coords: Array<[number, number]> = [
        [0, 0],
        [5, 5],
        [5, 1],
        [3, 3],
        [2, 2],
        [1, 1],
      ];
      return coords.map(([cx, cy]) => {
        const px = Math.round(gridX + cx * (cellSize + gap) + cellSize / 2);
        const py = Math.round(gridY + cy * (cellSize + gap) + cellSize / 2);
        const d = ctx.getImageData(px, py, 1, 1).data;
        return [d[0], d[1], d[2], d[3]];
      });
    },
    { url: dataUrl, gridX: 96, gridY: 80, cellSize: 32, gap: 4 },
  );
  const expectRgb = (i: number, rgb: [number, number, number]): void => {
    expect(samples[i][0]).toBe(rgb[0]);
    expect(samples[i][1]).toBe(rgb[1]);
    expect(samples[i][2]).toBe(rgb[2]);
    expect(samples[i][3]).toBe(255);
  };
  expectRgb(0, [87, 159, 88]); // 深绿边框
  expectRgb(1, [242, 140, 69]); // 中心橙点
  expectRgb(2, [227, 77, 89]); // 中线红
  expectRgb(3, [56, 117, 190]); // 蓝色角块
  expectRgb(4, [197, 229, 154]); // 浅绿方环
  expectRgb(5, [255, 255, 255]); // 空白格

  // 重新载入示例 .grid 仍可打开，且文件内容未变
  await page.getByTestId('export-back').click();
  const before = fs.readFileSync(gridPath, 'utf8');
  await openFileViaChooser(page, gridPath, 'btn-open');
  await expect(page.getByTestId('project-name')).toHaveText('sample-cross');
  expect(fs.readFileSync(gridPath, 'utf8')).toBe(before);
  // 画布可定位到格子
  const p = await cellPoint(page, 5, 5);
  expect(p.x).toBeGreaterThan(0);
});
