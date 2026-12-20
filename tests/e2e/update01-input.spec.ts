import { expect, test } from '@playwright/test';
import { enableAnnotate, saveJson, setStampChar } from './updateHelpers';
import { clickCell, gotoStart, newFixed } from './helpers';

test('U04 字符输入校验：中日文、组合字素、多字符/空白拒绝与输入法组词', async ({ page }) => {
  await gotoStart(page);
  await newFixed(page, 8, 4);
  await enableAnnotate(page);

  for (const ch of ['中', 'あ', 'A', '7', '★', '●', '◆', '▲']) {
    await page.getByTestId('stamp-input').fill(ch);
    await expect(page.getByTestId('stamp-preview')).toHaveText(ch);
    await expect(page.getByTestId('stamp-error')).toHaveCount(0);
  }

  // 组合 emoji（扩展字素簇）接受；多字符/空白拒绝，且拒绝时不盖印
  await page.getByTestId('stamp-input').fill('👨‍👩‍👧‍👦');
  await expect(page.getByTestId('stamp-error')).toHaveCount(0);
  await expect(page.getByTestId('stamp-preview')).toHaveText('👨‍👩‍👧‍👦');

  await page.getByTestId('stamp-input').fill('ab');
  await expect(page.getByTestId('stamp-error')).toContainText('只能输入一个字符');
  await expect(page.getByTestId('stamp-preview')).toHaveText('—');
  await clickCell(page, 0, 0);
  const doc = await saveJson(page);
  expect(doc.annotations.cells).toHaveLength(0);

  await page.getByTestId('stamp-input').fill('   ');
  await expect(page.getByTestId('stamp-error')).toContainText('不能为空白');
  // 留空直接回退默认 ★，不报错、可直接盖印
  await page.getByTestId('stamp-input').fill('');
  await expect(page.getByTestId('stamp-error')).toHaveCount(0);
  await expect(page.getByTestId('stamp-preview')).toHaveText('★');

  // 纯不可见字符拒绝
  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="stamp-input"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, '\u200B');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.getByTestId('stamp-error')).toContainText('不可见');
  await page.getByTestId('stamp-input').fill('★');

  // 输入法组词：组词期间隐藏错误、不触发画布快捷键；组词结束后提交中文
  await page.getByTestId('stamp-input').click();
  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="stamp-input"]') as HTMLInputElement;
    input.focus();
    input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, 'zhong');
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await expect(page.getByTestId('stamp-error')).toHaveCount(0);
  await page.keyboard.press('b');
  await expect(page.getByTestId('tool-annotate')).toHaveAttribute('aria-pressed', 'true');
  await page.evaluate(() => {
    const input = document.querySelector('[data-testid="stamp-input"]') as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    setter.call(input, '中');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '中' }));
  });
  await expect(page.getByTestId('stamp-preview')).toHaveText('中');
  await expect(page.getByTestId('stamp-error')).toHaveCount(0);
  await clickCell(page, 2, 1);
  const doc2 = await saveJson(page);
  expect(doc2.annotations.cells).toEqual([{ x: 2, y: 1, text: '中', colorMode: 'auto', color: null }]);

  await setStampChar(page, 'あ');
  await clickCell(page, 3, 1);
  const doc3 = await saveJson(page);
  expect(doc3.annotations.cells.some((c) => c.x === 3 && c.y === 1 && c.text === 'あ')).toBe(true);

  // 留空直接点击画布：以默认 ★ 盖印，无需先输入字符
  await page.getByTestId('stamp-input').fill('');
  await expect(page.getByTestId('stamp-preview')).toHaveText('★');
  await clickCell(page, 4, 2);
  const doc4 = await saveJson(page);
  expect(doc4.annotations.cells.some((c) => c.x === 4 && c.y === 2 && c.text === '★')).toBe(true);
});
