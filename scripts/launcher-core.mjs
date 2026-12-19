// 网格设计图编辑器 · 启动器核心工具（无第三方依赖）
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LAUNCHER_DIR = path.join(ROOT, '.launcher');
export const STATE_FILE = path.join(LAUNCHER_DIR, 'server.json');
export const LOG_FILE = path.join(LAUNCHER_DIR, 'server.log');
export const APP_TITLE = '网格设计图编辑器';
export const APP_HOST = '127.0.0.1';
export const DEFAULT_PORTS = { preview: 4180, dev: 5173 };

export function info(msg) {
  console.log(`[启动器] ${msg}`);
}
export function ok(msg) {
  console.log(`[启动器] ✔ ${msg}`);
}
export function warn(msg) {
  console.warn(`[启动器] ! ${msg}`);
}
export function fail(msg) {
  console.error(`[启动器] ✗ ${msg}`);
}
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function ensureLauncherDir() {
  fs.mkdirSync(LAUNCHER_DIR, { recursive: true });
}

export function readState() {
  try {
    let raw = fs.readFileSync(STATE_FILE, 'utf8');
    if (raw.charCodeAt(0) === 0xfeff) raw = raw.slice(1);
    const st = JSON.parse(raw);
    if (!st || typeof st.pid !== 'number' || typeof st.port !== 'number' || typeof st.url !== 'string') {
      return null;
    }
    return st;
  } catch {
    return null;
  }
}

export function writeState(state) {
  ensureLauncherDir();
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}

export function clearState() {
  try {
    fs.rmSync(STATE_FILE, { force: true });
  } catch {
    /* ignore */
  }
}

export function isAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return !!err && err.code === 'EPERM';
  }
}

/** 定位 npm CLI（Node 22 直接 spawn npm.cmd 会被禁止，优先用 node 执行 npm-cli.js） */
export function npmInvocation(args) {
  const candidates = [];
  if (process.env.npm_execpath && process.env.npm_execpath.endsWith('.js')) {
    candidates.push(process.env.npm_execpath);
  }
  candidates.push(path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'));
  for (const c of candidates) {
    if (c && c.endsWith('.js') && fs.existsSync(c)) {
      return { cmd: process.execPath, args: [c, ...args] };
    }
  }
  if (process.platform === 'win32') {
    return {
      cmd: process.env.ComSpec || 'cmd.exe',
      args: ['/d', '/s', '/c', ['npm', ...args].join(' ')],
    };
  }
  return { cmd: 'npm', args };
}

export function runNpm(args) {
  const inv = npmInvocation(args);
  return new Promise((resolve) => {
    const child = spawn(inv.cmd, inv.args, { cwd: ROOT, stdio: 'inherit' });
    child.on('error', (err) => {
      fail(`无法执行 npm：${err.message}`);
      resolve(1);
    });
    child.on('close', (code) => resolve(code ?? 1));
  });
}

export function npmVersion() {
  try {
    const inv = npmInvocation(['-v']);
    const res = spawnSync(inv.cmd, inv.args, { cwd: ROOT, encoding: 'utf8', timeout: 15000, windowsHide: true });
    return (res.stdout || '').trim() || null;
  } catch {
    return null;
  }
}

export function viteBin() {
  return path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
}

export function depsInstalled() {
  return fs.existsSync(viteBin());
}

export async function ensureDeps() {
  if (depsInstalled()) return true;
  warn('未检测到依赖（node_modules），正在执行 npm install，请稍候…');
  const code = await runNpm(['install', '--no-audit', '--no-fund']);
  if (code !== 0) {
    fail('依赖安装失败，请检查网络后手动运行 npm install。');
    return false;
  }
  if (!depsInstalled()) {
    fail('依赖安装完成但仍找不到 vite，请检查 Node / npm 环境。');
    return false;
  }
  ok('依赖安装完成。');
  return true;
}

const SOURCE_ENTRIES = ['src', 'public', 'index.html', 'package.json', 'vite.config.ts', 'tsconfig.json'];

function latestMtime(targetPath) {
  let stat;
  try {
    stat = fs.statSync(targetPath);
  } catch {
    return 0;
  }
  if (!stat.isDirectory()) return stat.mtimeMs;
  let max = 0;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) {
    const m = latestMtime(path.join(targetPath, entry.name));
    if (m > max) max = m;
  }
  return max;
}

export function buildInfo() {
  const distIndex = path.join(ROOT, 'dist', 'index.html');
  let exists = false;
  let distMtime = 0;
  try {
    distMtime = fs.statSync(distIndex).mtimeMs;
    exists = true;
  } catch {
    /* 尚未构建 */
  }
  let srcMtime = 0;
  for (const e of SOURCE_ENTRIES) {
    const m = latestMtime(path.join(ROOT, e));
    if (m > srcMtime) srcMtime = m;
  }
  return { exists, stale: !exists || srcMtime > distMtime, distMtime, srcMtime };
}

export async function ensureBuild(force) {
  const bi = buildInfo();
  if (!force && bi.exists && !bi.stale) {
    info('使用现有生产构建（dist/ 为最新）。');
    return true;
  }
  info(
    force
      ? '按要求重新构建生产版本（npm run build）…'
      : bi.exists
        ? '检测到源码比 dist/ 更新，正在重新构建生产版本（npm run build）…'
        : '尚未构建生产版本，正在执行 npm run build…',
  );
  const code = await runNpm(['run', 'build']);
  if (code !== 0) {
    fail('生产构建失败，已保留原有 dist/（若存在）。');
    return false;
  }
  ok('生产构建完成。');
  return true;
}

export function isPortFree(port, host = APP_HOST) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => srv.close(() => resolve(true)));
    srv.listen(port, host);
  });
}

export async function findFreePort(startPort) {
  for (let p = startPort; p < startPort + 40 && p < 65536; p += 1) {
    if (await isPortFree(p)) return p;
  }
  return null;
}

export async function fetchTitle(url, timeoutMs = 2000) {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'cache-control': 'no-cache' },
    });
    if (!res.ok) return null;
    const html = await res.text();
    const m = /<title>([^<]*)<\/title>/i.exec(html);
    return m ? m[1].trim() : '';
  } catch {
    return null;
  }
}

export async function waitForApp(url, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const title = await fetchTitle(url, 1500);
    if (title && title.includes(APP_TITLE)) return true;
    await sleep(300);
  }
  return false;
}

export function openTarget(target) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/d', '/s', '/c', 'start', '', target], {
        detached: true,
        stdio: 'ignore',
        windowsHide: true,
      }).unref();
    } else if (process.platform === 'darwin') {
      spawn('open', [target], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('xdg-open', [target], { detached: true, stdio: 'ignore' }).unref();
    }
    return true;
  } catch {
    return false;
  }
}

export function tailLog(lines = 18) {
  try {
    const text = fs.readFileSync(LOG_FILE, 'utf8');
    return text.trimEnd().split(/\r?\n/).slice(-lines).join('\n');
  } catch {
    return '';
  }
}

export function killProcessTree(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return;
  if (process.platform === 'win32') {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
    return;
  }
  try {
    process.kill(-pid, 'SIGTERM');
  } catch {
    /* ignore */
  }
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    /* ignore */
  }
}

export async function waitPortClosed(port, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await isPortFree(port)) return true;
    await sleep(200);
  }
  return false;
}

/** 当前由启动器管理的服务信息（含 HTTP 校验） */
export async function liveServerInfo() {
  const state = readState();
  if (!state) return { running: false, state: null, stale: false };
  if (!isAlive(state.pid)) return { running: false, state: null, stale: true };
  const title = await fetchTitle(state.url, 1500);
  const verified = !!title && title.includes(APP_TITLE);
  if (!verified) return { running: false, state, stale: true };
  return { running: true, state, stale: false };
}

/**
 * 启动编辑器服务（后台运行）：
 * mode = 'preview'（生产构建预览，自动按需构建）或 'dev'（Vite 开发服务器，热更新）。
 * 已有本应用的服务在运行时直接复用。
 */
export async function startServer(mode, options = {}) {
  const { port: requestedPort, forceBuild = false, silent = false } = options;
  const say = silent ? () => {} : info;

  // 1. 校验并复用已有服务
  const existing = readState();
  if (existing) {
    if (isAlive(existing.pid)) {
      const title = await fetchTitle(existing.url, 1500);
      if (title && title.includes(APP_TITLE)) {
        return { ok: true, reused: true, ...existing };
      }
      killProcessTree(existing.pid);
      clearState();
      await waitPortClosed(existing.port, 3000);
    } else {
      clearState();
    }
  }

  // 2. 依赖与构建
  if (!(await ensureDeps())) return { ok: false, error: '依赖不可用' };
  if (mode === 'preview') {
    const built = await ensureBuild(forceBuild);
    if (!built) return { ok: false, error: '生产构建失败' };
  }

  // 3. 选择端口
  const defaultPort = mode === 'dev' ? DEFAULT_PORTS.dev : DEFAULT_PORTS.preview;
  let port = requestedPort ?? defaultPort;
  if (!(await isPortFree(port))) {
    const free = await findFreePort(port + 1);
    if (!free) return { ok: false, error: `端口 ${port} 被占用，且附近没有可用端口` };
    if (!silent) warn(`端口 ${port} 被占用，自动改用 ${free}。`);
    port = free;
  }
  const url = `http://${APP_HOST}:${port}/`;

  // 4. 后台启动 vite 进程（日志写入 .launcher/server.log）
  ensureLauncherDir();
  const outFd = fs.openSync(LOG_FILE, 'a');
  try {
    fs.writeSync(outFd, `\n[${new Date().toLocaleString()}] launcher start mode=${mode} port=${port}\n`);
  } catch {
    /* ignore */
  }
  const args =
    mode === 'dev'
      ? [viteBin(), '--host', APP_HOST, '--port', String(port), '--strictPort']
      : [viteBin(), 'preview', '--host', APP_HOST, '--port', String(port), '--strictPort'];
  let child;
  try {
    child = spawn(process.execPath, args, {
      cwd: ROOT,
      detached: true,
      stdio: ['ignore', outFd, outFd],
      windowsHide: true,
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' },
    });
    child.unref();
  } catch (err) {
    try {
      fs.closeSync(outFd);
    } catch {
      /* ignore */
    }
    return { ok: false, error: `启动服务失败：${err.message}` };
  }
  try {
    fs.closeSync(outFd);
  } catch {
    /* ignore */
  }

  const state = { pid: child.pid, port, url, mode, startedAt: new Date().toISOString(), root: ROOT };
  writeState(state);
  say(mode === 'dev' ? `正在启动开发服务器 ${url} …` : `正在启动生产预览 ${url} …`);
  const ready = await waitForApp(url, 30000);
  if (!ready) {
    killProcessTree(child.pid);
    clearState();
    return { ok: false, error: `服务未在 30 秒内就绪。最近日志：\n${tailLog()}` };
  }
  return { ok: true, reused: false, ...state };
}

/** 停止由启动器管理的后台服务 */
export async function stopServer(options = {}) {
  const { silent = false } = options;
  const state = readState();
  if (!state) {
    if (fs.existsSync(STATE_FILE)) {
      clearState();
      return { ok: true, wasRunning: false, message: '状态文件无效或已过期，已清理' };
    }
    return { ok: true, wasRunning: false, message: '没有由启动器管理的运行中服务。' };
  }
  if (!isAlive(state.pid)) {
    clearState();
    return { ok: true, wasRunning: false, message: '服务进程已退出，已清理过期状态。' };
  }
  killProcessTree(state.pid);
  clearState();
  const closed = await waitPortClosed(state.port, 5000);
  if (!silent) {
    if (closed) ok(`已停止编辑器服务（${state.url}）。`);
    else warn('已发送停止信号，但端口仍在监听；请稍后重试或手动结束该进程。');
  }
  return {
    ok: closed,
    wasRunning: true,
    message: closed ? `已停止 ${state.url}` : `已发送停止信号（${state.url}），端口仍在监听`,
  };
}

