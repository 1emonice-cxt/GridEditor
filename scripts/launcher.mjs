#!/usr/bin/env node
// 网格设计图编辑器 · 启动器入口（无第三方依赖）
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import {
  ROOT,
  DEFAULT_PORTS,
  info,
  ok,
  warn,
  fail,
  buildInfo,
  depsInstalled,
  npmVersion,
  runNpm,
  startServer,
  stopServer,
  liveServerInfo,
  openTarget,
  ensureDeps,
} from './launcher-core.mjs';

function parseArgs(argv) {
  const opts = { action: null, port: null, noOpen: false, forceBuild: false, error: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--no-open') opts.noOpen = true;
    else if (arg === '--force-build') opts.forceBuild = true;
    else if (arg === '--help' || arg === '-h') opts.action = 'help';
    else if (arg === '--port') {
      opts.port = Number(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith('--port=')) {
      opts.port = Number(arg.slice('--port='.length));
    } else if (!arg.startsWith('-') && !opts.action) {
      opts.action = arg;
    }
  }
  if (opts.port !== null && (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535)) {
    opts.error = '--port 必须是 1–65535 的整数';
  }
  if (!opts.action) opts.action = 'menu';
  return opts;
}

function showHelp() {
  console.log('');
  console.log('网格设计图编辑器 · 启动器');
  console.log('');
  console.log('用法：node scripts/launcher.mjs [操作] [选项]');
  console.log('');
  console.log('操作：');
  console.log('  start      启动编辑器（生产构建预览，按需自动安装依赖/构建，后台运行并打开浏览器）');
  console.log('  stop       停止由启动器启动的后台服务');
  console.log('  dev        启动开发模式（Vite 热更新，后台运行并打开浏览器）');
  console.log('  build      重新构建生产版本（npm run build）');
  console.log('  test       运行单元测试（npm run test）');
  console.log('  e2e        运行端到端测试（npm run test:e2e）');
  console.log('  status     查看环境、构建与运行状态');
  console.log('  examples   打开示例工程文件夹');
  console.log('  docs       打开文档文件夹');
  console.log('  menu       打开交互式菜单（默认）');
  console.log('');
  console.log('选项：');
  console.log('  --no-open      启动时不自动打开浏览器');
  console.log(`  --port <n>     指定端口（默认生产预览 ${DEFAULT_PORTS.preview}，开发 ${DEFAULT_PORTS.dev}；被占用时自动顺延）`);
  console.log('  --force-build  启动前强制重新构建');
  console.log('');
  console.log('Windows 双击入口：启动编辑器.cmd / 启动器.cmd / 停止编辑器.cmd');
  console.log('npm 命令：npm run launcher（菜单） / npm run app（直接启动）');
  console.log('');
}

async function launch(mode, opts) {
  const res = await startServer(mode, { port: opts.port, forceBuild: opts.forceBuild });
  if (!res.ok) {
    fail(res.error);
    return 1;
  }
  const modeLabel = res.mode === 'dev' ? '开发模式 · 热更新' : '生产预览';
  if (res.reused) {
    ok(`编辑器已在运行：${res.url}（${modeLabel}）`);
  } else {
    ok(`编辑器已启动：${res.url}（${modeLabel}）`);
    info('服务在后台运行，关闭本窗口不会停止服务。');
  }
  if (!opts.noOpen) {
    if (openTarget(res.url)) info('已在默认浏览器中打开编辑器。');
    else warn('未能自动打开浏览器，请手动访问上面的地址。');
  }
  if (!res.reused) {
    info('停止服务：运行「停止编辑器.cmd」，或在启动器菜单中选择“停止后台服务”。');
  }
  return 0;
}

async function runTask(label, npmArgs) {
  info(`${label}：npm ${npmArgs.join(' ')}`);
  if (!(await ensureDeps())) return 1;
  const code = await runNpm(npmArgs);
  if (code === 0) ok(`${label}完成。`);
  else fail(`${label}失败（退出码 ${code}）。`);
  return code;
}

async function doStop() {
  const res = await stopServer({ silent: true });
  if (res.wasRunning) {
    if (res.ok) ok(`${res.message}。`);
    else warn(`${res.message}。`);
  } else {
    info(res.message);
  }
  return res.ok ? 0 : 1;
}

function openExamples() {
  const dir = path.join(ROOT, 'examples');
  if (!fs.existsSync(dir)) {
    fail('示例文件夹不存在：examples/');
    return 1;
  }
  openTarget(dir);
  ok(`已打开示例文件夹：${dir}`);
  return 0;
}

function openDocs() {
  const dir = path.join(ROOT, 'docs');
  if (!fs.existsSync(dir)) {
    fail('文档文件夹不存在：docs/');
    return 1;
  }
  openTarget(dir);
  ok(`已打开文档文件夹：${dir}`);
  return 0;
}

function openProject() {
  openTarget(ROOT);
  ok(`已打开项目文件夹：${ROOT}`);
  return 0;
}

async function printStatus() {
  console.log('');
  console.log('════════ 网格设计图编辑器 · 启动器状态 ════════');
  info(`项目目录：${ROOT}`);
  info(`Node：${process.version}　npm：${npmVersion() ?? '未找到'}`);
  info(`依赖：${depsInstalled() ? '已安装' : '未安装（首次启动会自动 npm install）'}`);
  const bi = buildInfo();
  info(
    `生产构建：${
      !bi.exists ? '未构建（下次启动会自动构建）' : bi.stale ? '已过期（源码有更新，下次启动会自动重建）' : '最新'
    }`,
  );
  const live = await liveServerInfo();
  if (live.running && live.state) {
    info(
      `运行中的服务：${live.state.url}（${live.state.mode === 'dev' ? '开发模式' : '生产预览'}，PID ${live.state.pid}）`,
    );
  } else if (live.stale) {
    info('运行中的服务：无（发现过期状态记录，将在下次启动时自动清理）');
  } else {
    info('运行中的服务：无');
  }
  console.log('══════════════════════════════════════════════');
  return 0;
}

function createPrompter() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  let closed = false;
  rl.on('close', () => {
    closed = true;
  });
  const ask = (question) =>
    new Promise((resolve) => {
      if (closed) {
        resolve(null);
        return;
      }
      let settled = false;
      const onClose = () => {
        if (!settled) {
          settled = true;
          resolve(null);
        }
      };
      rl.once('close', onClose);
      rl.question(question, (ans) => {
        if (settled) return;
        settled = true;
        rl.removeListener('close', onClose);
        resolve(ans);
      });
    });
  return { ask, close: () => rl.close() };
}

async function menu(opts) {
  console.log('');
  console.log('╔══════════════════════════════════════════════╗');
  console.log('║      星布谷地建设设计 · 网格编辑器启动器      ║');
  console.log('╚══════════════════════════════════════════════╝');
  const prompter = createPrompter();
  while (true) {
    const live = await liveServerInfo();
    const bi = buildInfo();
    const serverText =
      live.running && live.state
        ? `● 运行中 ${live.state.url}（${live.state.mode === 'dev' ? '开发模式' : '生产预览'}）`
        : '○ 未运行';
    const buildText = !bi.exists ? '未构建' : bi.stale ? '需重建' : '最新';
    console.log('');
    console.log(`状态：${serverText}　|　构建：${buildText}`);
    console.log('──────────────────────────────────────────────');
    for (const item of MENU) console.log(`  ${item.key}) ${item.label}`);
    console.log('');
    const answer = await prompter.ask('请选择操作 [0-9]：');
    if (answer === null) break;
    const item = MENU.find((m) => m.key === answer.trim());
    if (!item) {
      warn('无效选择，请输入 0-9 的数字。');
      continue;
    }
    const result = await item.run();
    if (result === 'exit') break;
  }
  prompter.close();
  info('已退出启动器。');
  return 0;
}

const MENU = [
  { key: '1', label: '启动编辑器（生产预览，自动构建，打开浏览器）', run: () => launch('preview', menuOpts) },
  { key: '2', label: '停止后台服务', run: doStop },
  { key: '3', label: '开发模式（热更新，打开浏览器）', run: () => launch('dev', menuOpts) },
  { key: '4', label: '重新构建生产版本（npm run build）', run: () => runTask('生产构建', ['run', 'build']) },
  { key: '5', label: '运行单元测试（npm run test）', run: () => runTask('单元测试', ['run', 'test']) },
  { key: '6', label: '运行端到端测试（npm run test:e2e）', run: () => runTask('端到端测试', ['run', 'test:e2e']) },
  { key: '7', label: '查看状态', run: printStatus },
  { key: '8', label: '打开示例文件夹（examples）', run: openExamples },
  { key: '9', label: '打开项目文件夹', run: openProject },
  { key: '0', label: '退出', run: async () => 'exit' },
];

let menuOpts = { port: null, noOpen: false, forceBuild: false };

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.error) {
    fail(opts.error);
    showHelp();
    return 2;
  }
  menuOpts = opts;
  switch (opts.action) {
    case 'help':
      showHelp();
      return 0;
    case 'start':
      return launch('preview', opts);
    case 'dev':
      return launch('dev', opts);
    case 'stop':
      return doStop();
    case 'status':
      return printStatus();
    case 'build':
      return runTask('生产构建', ['run', 'build']);
    case 'test':
      return runTask('单元测试', ['run', 'test']);
    case 'e2e':
      return runTask('端到端测试', ['run', 'test:e2e']);
    case 'examples':
      return openExamples();
    case 'docs':
      return openDocs();
    case 'menu':
      return menu(opts);
    default:
      fail(`未知操作：${opts.action}`);
      showHelp();
      return 2;
  }
}

main()
  .then((code) => {
    process.exitCode = code ?? 0;
  })
  .catch((err) => {
    fail(err && err.stack ? err.stack : String(err));
    process.exitCode = 1;
  });

