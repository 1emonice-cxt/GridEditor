import { expect, test } from '@playwright/test';
import { gotoStart } from './helpers';

test('NFR-02 压力样本（500×500、10 万有色格、16 色）序列化/解析/全局替换/撤销中位数', async ({ page }) => {
  await gotoStart(page);
  const result = await page.evaluate(async () => {
    const load = new Function('p', 'return import(p)') as (p: string) => Promise<Record<string, any>>;
    const docMod = await load('/src/core/doc.ts');
    const pfMod = await load('/src/core/projectFile.ts');
    const opMod = await load('/src/core/operations.ts');
    const histMod = await load('/src/core/history.ts');

    const doc = docMod.createDoc('fixed', 500, 500);
    const colors: string[] = doc.palette.map((c: { id: string }) => c.id);
    for (let i = 0; i < 100_000; i += 1) {
      const x = i % 500;
      const y = Math.floor(i / 500);
      doc.cells.set(`${x},${y}`, colors[i % 16]);
    }
    const median = (fn: () => void, n = 5): number => {
      const arr: number[] = [];
      for (let i = 0; i < n; i += 1) {
        const t = performance.now();
        fn();
        arr.push(performance.now() - t);
      }
      arr.sort((a, b) => a - b);
      return Number(arr[Math.floor(arr.length / 2)].toFixed(2));
    };

    const text = pfMod.serializeProject(doc);
    pfMod.parseProjectFile(text); // 预热
    const medianSerialize = median(() => {
      pfMod.serializeProject(doc);
    });
    const medianParse = median(() => {
      pfMod.parseProjectFile(text);
    });

    const range = { x: 0, y: 0, width: 500, height: 500 };
    const source = colors[0];
    const target = colors.find((c) => c !== source) as string;
    let planned: any = null;
    const medianPlanReplace = median(() => {
      const res = opMod.planReplaceColor(doc, range, source, target);
      if (!res.ok || !res.command) throw new Error('replace plan failed');
      planned = res.command;
    });
    const redoTimes: number[] = [];
    const undoTimes: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      let t = performance.now();
      histMod.applyCommand(doc, planned, 'redo');
      redoTimes.push(performance.now() - t);
      t = performance.now();
      histMod.applyCommand(doc, planned, 'undo');
      undoTimes.push(performance.now() - t);
    }
    const med = (arr: number[]): number => {
      const s = [...arr].sort((a, b) => a - b);
      return Number(s[Math.floor(s.length / 2)].toFixed(2));
    };
    const replacedCells = planned.commands ? planned.commands[0].changes.length : planned.changes.length;
    return {
      cells: doc.cells.size,
      serializedBytes: text.length,
      replacedCells,
      medianSerialize,
      medianParse,
      medianPlanReplace,
      medianReplaceApply: med(redoTimes),
      medianReplaceUndo: med(undoTimes),
    };
  });
  console.log('NFR-02 project ops ms:', JSON.stringify(result));
  expect(result.cells).toBe(100_000);
  expect(result.medianSerialize).toBeLessThanOrEqual(2000);
  expect(result.medianParse).toBeLessThanOrEqual(2000);
  expect(result.medianReplaceApply).toBeLessThanOrEqual(1000);
  expect(result.medianReplaceUndo).toBeLessThanOrEqual(1000);
});

test('NFR-03 约 2048×2048 级 PNG 编码中位数 ≤ 3s', async ({ page }) => {
  test.setTimeout(120_000);
  await gotoStart(page);
  const result = await page.evaluate(async () => {
    const load = new Function('p', 'return import(p)') as (p: string) => Promise<Record<string, any>>;
    const docMod = await load('/src/core/doc.ts');
    const layoutMod = await load('/src/core/exportLayout.ts');
    const drawMod = await load('/src/core/exportDraw.ts');

    const doc = docMod.createDoc('fixed', 300, 300);
    const colors: string[] = doc.palette.map((c: { id: string }) => c.id);
    for (let i = 0; i < 50_000; i += 1) {
      doc.cells.set(`${i % 300},${Math.floor(i / 300)}`, colors[i % 16]);
    }
    const settings = {
      ...doc.export,
      title: '',
      description: '',
      signature: '',
      area: { mode: 'full' },
      cellSize: 6,
      gap: 1,
      radius: 2,
      showBorder: false,
      showBlank: true,
      background: '#FAFAF2',
      showLegend: false,
      showCounts: false,
      // 固定使用旧版纵向版式与 1× 清晰度，保持 2195×2179 的性能基准可比
      layout: 'vertical',
      scale: 1,
    };
    const measurer = drawMod.createCanvasMeasurer();
    const layout = layoutMod.layoutExport(doc, settings, measurer);
    if (!layout.ok) throw new Error(layout.message);
    const scene = layout.scene;
    await drawMod.exportSceneToPngBlob(doc, scene); // 预热
    const times: number[] = [];
    let bytes = 0;
    for (let i = 0; i < 5; i += 1) {
      const t = performance.now();
      const blob = await drawMod.exportSceneToPngBlob(doc, scene);
      times.push(performance.now() - t);
      bytes = blob.size;
    }
    const sorted = [...times].sort((a, b) => a - b);
    const median = Number(sorted[Math.floor(sorted.length / 2)].toFixed(2));
    return {
      width: scene.width,
      height: scene.height,
      pixels: scene.width * scene.height,
      bytes,
      median,
      all: times.map((t) => Number(t.toFixed(2))),
    };
  });
  console.log('NFR-03 png encode ms:', JSON.stringify(result));
  expect(result.width).toBe(2195);
  expect(result.height).toBe(2179);
  expect(result.bytes).toBeGreaterThan(10_000);
  expect(result.median).toBeLessThanOrEqual(3000);
});
