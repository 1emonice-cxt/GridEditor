import { expect, test } from '@playwright/test';
import { chooseColor, gotoStart, newFixed } from './helpers';

test('NFR-01 连续拖绘/平移/缩放各 3×10 秒的事件到绘制完成延迟 P95 ≤ 50ms', async ({ page }) => {
  test.setTimeout(240_000);
  await gotoStart(page);
  await newFixed(page, 40, 40);
  await chooseColor(page, 'blue');

  const result = await page.evaluate(async () => {
    const canvas = document.querySelector('[data-testid="editor-canvas"]') as HTMLCanvasElement;
    const wrap = document.querySelector('[data-testid="canvas-wrap"]') as HTMLElement;
    if (!canvas || !wrap) throw new Error('canvas missing');
    const rect = canvas.getBoundingClientRect();
    const zoom = Number(wrap.dataset.zoom);
    const cell = 28 * zoom;
    const offX = Number(wrap.dataset.offsetX);
    const offY = Number(wrap.dataset.offsetY);
    const at = (gx: number, gy: number): { clientX: number; clientY: number } => ({
      clientX: rect.left + offX + (gx + 0.5) * cell,
      clientY: rect.top + offY + (gy + 0.5) * cell,
    });

    const samples: number[] = [];
    const record = (): void => {
      const t = performance.now();
      // 双 rAF：近似“下一次绘制完成”的时间点
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          samples.push(performance.now() - t);
        });
      });
    };
    canvas.addEventListener('pointermove', record, true);
    canvas.addEventListener('wheel', record, { capture: true, passive: true });

    const raf = (): Promise<number> => new Promise((res) => requestAnimationFrame(res));
    const pointer = (type: string, x: number, y: number, extra: PointerEventInit = {}): void => {
      canvas.dispatchEvent(
        new PointerEvent(type, {
          pointerId: 7,
          pointerType: 'mouse',
          isPrimary: true,
          bubbles: true,
          cancelable: true,
          clientX: x,
          clientY: y,
          ...extra,
        }),
      );
    };

    const summarize = (all: number[]): { samples: number; p95: number; max: number; avg: number } => {
      const sorted = [...all].sort((a, b) => a - b);
      const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
      const avg = all.reduce((a, b) => a + b, 0) / Math.max(1, all.length);
      return {
        samples: all.length,
        p95: Number(p95.toFixed(2)),
        max: Number((sorted[sorted.length - 1] ?? 0).toFixed(2)),
        avg: Number(avg.toFixed(2)),
      };
    };

    const runAction = async (
      kind: 'drag' | 'pan' | 'zoom',
      rounds = 3,
      ms = 10_000,
    ): Promise<{ samples: number; p95: number; max: number; avg: number }> => {
      const all: number[] = [];
      for (let r = 0; r < rounds; r += 1) {
        samples.length = 0;
        const start = performance.now();
        if (kind === 'drag') {
          const p0 = at(1, 1);
          pointer('pointerdown', p0.clientX, p0.clientY, { button: 0, buttons: 1 });
          let step = 0;
          while (performance.now() - start < ms) {
            await raf();
            step += 1;
            const gx = 1 + (step % 38);
            const gy = 1 + (Math.floor(step / 38) % 38);
            const p = at(gx, gy);
            pointer('pointermove', p.clientX, p.clientY, { button: 0, buttons: 1 });
          }
          const pe = at(30, 30);
          pointer('pointerup', pe.clientX, pe.clientY, { button: 0, buttons: 0 });
        } else if (kind === 'pan') {
          const p0 = at(10, 10);
          pointer('pointerdown', p0.clientX, p0.clientY, { button: 1, buttons: 4 });
          let step = 0;
          while (performance.now() - start < ms) {
            await raf();
            step += 1;
            const dx = Math.round(Math.sin(step / 10) * 40);
            const dy = Math.round(Math.cos(step / 13) * 30);
            pointer('pointermove', p0.clientX + dx, p0.clientY + dy, { button: 1, buttons: 4 });
          }
          pointer('pointerup', p0.clientX, p0.clientY, { button: 1, buttons: 0 });
        } else {
          let step = 0;
          while (performance.now() - start < ms) {
            await raf();
            step += 1;
            const p = at(20, 20);
            canvas.dispatchEvent(
              new WheelEvent('wheel', {
                deltaY: step % 2 === 0 ? -30 : 30,
                clientX: p.clientX,
                clientY: p.clientY,
                bubbles: true,
                cancelable: true,
              }),
            );
          }
        }
        all.push(...samples);
      }
      return summarize(all);
    };

    const drag = await runAction('drag');
    const pan = await runAction('pan');
    const zoomRes = await runAction('zoom');
    return { drag, pan, zoom: zoomRes };
  });

  console.log('NFR-01 latency ms:', JSON.stringify(result));
  for (const key of ['drag', 'pan', 'zoom'] as const) {
    expect(result[key].samples).toBeGreaterThan(50);
    expect(result[key].p95).toBeLessThanOrEqual(50);
  }
});
