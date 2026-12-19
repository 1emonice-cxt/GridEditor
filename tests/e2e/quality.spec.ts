import { expect, test } from '@playwright/test';
import { clickCell, dragCells, expectCellColor, gotoStart, newFixed } from './helpers';
import { exportPngViaDownload, saveProjectViaDownload } from './io';

function srgbLum(hex: string): number {
  const h = hex.replace('#', '');
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const lin = rgb.map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function contrast(a: string, b: string): number {
  const l1 = srgbLum(a);
  const l2 = srgbLum(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

test('NFR-07 配色对比度均 ≥ 4.5:1（正文、次要文字、按钮与提示）', () => {
  const pairs: Array<[string, string, string]> = [
    ['正文/暖白面板', '#243B35', '#FFFDF8'],
    ['次要文字/暖白面板', '#586B64', '#FFFDF8'],
    ['次要文字/页面背景', '#586B64', '#F4F7F6'],
    ['主按钮文字/薄荷绿', '#103126', '#42B883'],
    ['浅绿按钮文字/浅绿底', '#1C5B43', '#E3F4EC'],
    ['危险按钮文字/浅红底', '#9C2A36', '#FCE9EB'],
    ['框选提示文字/暖白', '#24557F', '#FFFDF8'],
    ['错误文字/暖白', '#C93B48', '#FFFDF8'],
  ];
  for (const [label, fg, bg] of pairs) {
    const ratio = contrast(fg, bg);
    expect(ratio, `${label} ${fg} on ${bg} = ${ratio.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
  }
});

test('NFR-07 键盘可达性、快捷键与输入框聚焦不误触画布命令', async ({ page }) => {
  await gotoStart(page);
  // 起始页：Tab 可聚焦主操作并以 Enter 激活；Esc 关闭表单弹窗
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('new-fixed')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('new-fixed-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('new-fixed-dialog')).toHaveCount(0);

  await newFixed(page, 6, 6);
  await expect(page.getByRole('button', { name: '笔刷' })).toBeVisible();
  await expect(page.getByRole('button', { name: '橡皮' })).toBeVisible();
  await expect(page.getByRole('button', { name: '选区' })).toBeVisible();
  await expect(page.getByRole('button', { name: '平移' })).toBeVisible();
  await expect(page.getByRole('button', { name: '撤销' })).toBeVisible();
  await expect(page.getByRole('button', { name: '重做' })).toBeVisible();
  await expect(page.getByRole('button', { name: '关闭工程' })).toBeVisible();

  // 键盘焦点激活工具按钮
  await page.getByTestId('tool-brush').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByTestId('tool-eraser')).toBeFocused();
  await page.keyboard.press('Space');
  await expect(page.getByTestId('tool-eraser')).toHaveAttribute('aria-pressed', 'true');

  // 快捷键切换工具与笔刷尺寸
  await page.keyboard.press('b');
  await expect(page.getByTestId('tool-brush')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('m');
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('h');
  await expect(page.getByTestId('tool-pan')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('b');
  await page.keyboard.press('2');
  await expect(page.getByTestId('brush-size-2')).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('1');

  // 输入框聚焦时不触发画布快捷键（'e' 不切换橡皮，Delete 不清空选区）
  await page.getByTestId('tool-select').click();
  await dragCells(page, [0, 0], [1, 0]);
  await expect(page.getByTestId('status-selection')).toHaveText('选区 2 × 1');
  await page.getByTestId('btn-export').click();
  await page.getByTestId('export-title').click();
  await page.keyboard.type('be');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Escape'); // 关闭导出面板
  await expect(page.getByTestId('editor-canvas')).toBeVisible();
  await expect(page.getByTestId('tool-select')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('tool-eraser')).toHaveAttribute('aria-pressed', 'false');
  // 关闭导出时聚焦按钮 target 不是输入框，Escape 只关闭面板不取消选区
  await expect(page.getByTestId('status-selection')).toHaveText('选区 2 × 1');
  // 选区仍在且 Doc 未被 Delete 清空：先填充再验证
  await page.getByTestId('fill-selection').click();
  await expectCellColor(page, 0, 0, '#579F58', 48);
});

test('NFR-08 工程、草稿与导出全程本地处理，无工程数据外发请求', async ({ page }) => {
  await gotoStart(page);
  const requests: Array<{ url: string; method: string }> = [];
  page.on('request', (req) => {
    requests.push({ url: req.url(), method: req.method() });
  });
  await newFixed(page, 6, 6);
  await clickCell(page, 1, 1);
  const saved = await saveProjectViaDownload(page, 'saveAs');
  expect(saved.text).toContain('grid-design');
  await page.getByTestId('btn-export').click();
  const png = await exportPngViaDownload(page);
  expect(png.width).toBeGreaterThan(0);

  const baseUrl = process.env.PW_BASE_URL ?? 'http://127.0.0.1:4173/';
  const expectedOrigin = new URL(baseUrl).origin;
  const external = requests.filter((r) => {
    if (r.url.startsWith('data:') || r.url.startsWith('blob:')) return false;
    try {
      return new URL(r.url).origin !== expectedOrigin;
    } catch {
      return true;
    }
  });
  expect(external, `发现外部请求: ${JSON.stringify(external)}`).toEqual([]);
  const writes = requests.filter((r) => r.method !== 'GET');
  expect(writes, `发现非只读请求: ${JSON.stringify(writes)}`).toEqual([]);
  // 下载通过 blob: URL 本地生成，不经过服务器
  expect(saved.text.length).toBeGreaterThan(100);
});
