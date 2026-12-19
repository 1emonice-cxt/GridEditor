# 网格设计图编辑器 · GridEditor

一个桌面浏览器优先、可静态托管的纯前端中文网格设计工具：打开网页即可创建固定或无限方格图纸、绘制布局、保存可继续编辑的 `.grid` 工程，或导出带标题、注释、网格图、色块图例与署名的 PNG 图片分享。

**在线使用：** <https://1emonice-cxt.github.io/GridEditor/>  
**源码仓库：** <https://github.com/1emonice-cxt/GridEditor>

> 所有工程文件、草稿与导出图片均在本机浏览器处理，不上传任何服务器，无需账号。

## 界面预览

实际运行截图（1366×768 / 1920×1080 下生成）：

### 起始页

![起始页](docs/screenshots/start-1920x1080.png)

### 编辑器

![编辑器界面](docs/screenshots/editor-1920x1080.png)

### 导出面板（实时预览）

![导出面板](docs/screenshots/export-1920x1080.png)

## 导出效果示例

![导出效果示例](examples/sample-cross.png)

对应示例工程：[`examples/sample-cross.grid`](examples/sample-cross.grid)（11×11「同心方环 + 十字中线 + 中心点」样板）。该 PNG 由程序导出面板真实生成，端到端测试会解码 PNG 并逐像素核对与工程一致。

## 核心功能

- **两种画布**
  - 固定图纸：按宽 × 高（列 × 行）创建，支持 1×1 到 100,000×100,000 的安全上限；初始完整居中显示。
  - 无限画布：不限制尺寸，可向四个方向平移绘制，支持带符号负坐标；导出时按有色格外接矩形自动裁剪。
- **绘制与编辑**
  - 1×1 / 2×2 / 3×3 笔刷与橡皮擦，悬停显示实际覆盖范围，超出固定图纸边缘自动截去且不向内挪动。
  - 快速拖动补齐路径、重复经过保留最初旧值；一次按下至释放为一笔。
  - 增量撤销 / 重做（最多 100 步或约 64 MiB），工具栏按钮与快捷键等价。
- **调色盘**
  - 16 色预设 + 自定义六位 HEX / 取色器；颜色统一大写、同值复用；新颜色随工程保存。
- **矩形选区与批量操作**
  - 支持反向拖动与单格选区；填充、清空（`Delete`）、取消（`Esc`），每个批量操作可一次撤销。
  - 无选区时 `Delete` 不会清空整图；切回笔刷或橡皮自动退出选区。
- **扩展图纸（仅固定图纸）**
  - 上/下/左/右非负整数扩展，原图整体右移左增量、下移上增量；选区与自定义导出范围同步移动，中心辅助线重新计算；禁止缩小或拉伸，可按历史顺序撤销。
- **颜色替换**
  - 仅在选区内或全图替换，显示预计替换数量；源色在全图消失且目标色无说明时自动继承说明，撤销不会覆盖之后的手动改名。
- **中心辅助线**
  - 水平 / 垂直中线独立开关，奇偶尺寸定位正确（偶数穿两格之间，奇数穿中间格中心），不写入图纸和 PNG。
- **工程文件（`.grid`）**
  - UTF-8 JSON 格式（`format: grid-design`, `version: 1`），Zod 结构与跨字段校验；错误区分损坏、版本不支持、坐标越界、颜色引用无效。
  - 保存、另存为、打开、未保存提示；支持 File System Access API 授权写回，浏览器不支持时自动回退为“文件输入 + 下载副本”并明确提示确认。
- **自动保存与恢复**
  - 变更后空闲 3 秒写入浏览器 IndexedDB 草稿，连续编辑最长每 30 秒保存；按会话隔离、修订号防止旧写覆盖新写；多标签页编辑同一工程互不影响。
  - 恢复后作为未手动保存的工程，首次保存重新选择目标；草稿不会覆盖手动保存的 `.grid` 文件。
- **PNG 导出**
  - 独立导出面板实时预览，与成图共用同一布局算法；自上而下为标题、多行注释、网格图、左对齐图例、署名，留空或关闭的区域不占空间。
  - 支持范围（完整图纸 / 有色格外接矩形 / 画布框选自定义）、格边长、间距（含 0）、圆角、边框、空白格显示、背景色或透明背景。
  - 图例只输出范围内实际使用、已填写说明且可见的颜色；支持编辑说明、调整顺序、单独隐藏、整体关闭与数量显示。
  - 单边 8192 px、总计 1600 万像素上限在分配资源前检查；不包含选框、辅助线、光标与工具栏。
- **界面与可访问性**
  - 暖白 + 浅灰绿 + 薄荷绿配色，线性 SVG 图标，统一的焦点样式、提示与状态反馈。
  - 输入框聚焦时不触发画布快捷键；工具栏、对话框、图例操作均可用键盘访问。

## 技术栈

| 层次 | 技术 |
|---|---|
| 界面 | React 18、TypeScript（严格模式）、Vite 5、CSS Modules、lucide-react |
| 绘制 | Canvas 2D、Pointer Events、`requestAnimationFrame` 合并重绘（不逐格创建 DOM） |
| 编辑核心 | 独立 TypeScript 模块、稀疏坐标表 `Map<"x,y", colorId>`、命令式历史（与 React 解耦） |
| 文件与草稿 | File System Access API、文件输入与 Blob 下载、IndexedDB + idb |
| 校验与导出 | Zod、Canvas 2D + `toBlob` |
| 测试与部署 | Vitest、Playwright、GitHub Actions、GitHub Pages |

## 本地安装与运行

环境要求：Node.js ≥ 18（实测 22.13）、npm ≥ 9，桌面版 Chromium 内核浏览器（Chrome / Edge）。

```bash
git clone https://github.com/1emonice-cxt/GridEditor.git
cd GridEditor
npm install
npm run dev        # 开发服务器（Vite，热更新）
```

其他常用命令：

```bash
npm run build      # 类型检查 + 生产构建到 dist/
npm run preview    # 预览生产构建
npm run typecheck  # TypeScript 严格模式检查
npm run test       # Vitest 单元测试
npm run test:e2e   # Playwright 端到端测试（本地需 Edge；含性能/示例生成/截图）
```

### Windows 一键启动器

项目根目录提供双击即可使用的启动器（基于 Node，无需额外安装）：

| 文件 | 作用 |
|---|---|
| `启动编辑器.cmd` | 自动检查依赖与生产构建（按需 `npm install` / `npm run build`），后台启动本地预览并打开默认浏览器 |
| `启动器.cmd` | 交互式菜单：启动 / 停止、开发模式、重新构建、运行单元/端到端测试、查看状态、打开示例/项目文件夹 |
| `停止编辑器.cmd` | 停止由启动器启动的后台服务 |

等价命令：`npm run app`（启动）、`npm run launcher`（菜单）、`npm run app:stop`（停止）；也可运行 `node scripts/launcher.mjs <start|stop|dev|build|test|e2e|status|menu>`。

## 构建与部署

### 本地构建

```bash
npm run build      # 输出到 dist/：index.html、favicon.svg、assets/*.css、assets/*.js
npm run preview    # 以生产模式预览 dist/
```

`vite.config.ts` 使用相对 `base: './'`，构建产物全部通过相对路径引用静态资源，因此既可部署在域名根路径，也可直接部署在 GitHub Pages 的仓库子路径（`/GridEditor/`）下；本地 `npm run dev` 与 `npm run preview` 不受影响。应用为单页且无前端路由，刷新页面不会出现 404。

### GitHub Pages 自动部署

推送到 `main` 分支后由 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) 自动执行：

1. 检出源码，配置 Node.js 22（带 npm 缓存）；
2. `npm ci` 安装依赖；
3. `npm run typecheck` 类型检查；
4. `npm run test` 单元测试；
5. `npm run build` 生产构建；
6. 上传构建产物 `dist/` 并部署到 GitHub Pages（`actions/configure-pages`、`actions/upload-pages-artifact`、`actions/deploy-pages` 官方流程）。

- 工作流支持 **push main** 自动触发与 **workflow_dispatch** 手动触发（仓库 Actions 页面 → Deploy to GitHub Pages → Run workflow）。
- 类型检查、单元测试或构建任一步失败时不会发布新版本。
- 权限最小化：顶层仅 `contents: read`；部署作业仅申请 `pages: write` 与 `id-token: write`，使用 GitHub OIDC，无任何硬编码凭证。
- 仓库 **Settings → Pages → Build and deployment** 的 Source 需为 **GitHub Actions**（本仓库已配置）。
- 端到端测试（Playwright）因依赖浏览器与字体环境在本机运行（`npm run test:e2e`），不纳入 CI 部署流水线。

部署后更新网站只需正常提交并推送：

```bash
git add .
git commit -m "更新说明"
git push
```

更多部署方式（GitHub Actions 自动发布、`gh-pages` 分支、Nginx、Cloudflare Pages 等）见 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。

## 基本使用说明

1. 在起始页选择 **新建固定图纸**（输入宽 × 高）或 **新建无限图纸**，也可以 **打开工程** 读取本地 `.grid` 文件，或恢复本地草稿。
2. 左侧选择工具：笔刷（`B`）、橡皮（`E`）、选区（`M`）、平移（`H`）；右侧选择颜色与笔刷尺寸。
3. 左键点击或拖动绘制；`Ctrl+Z` 撤销、`Ctrl+Y` / `Ctrl+Shift+Z` 重做；空格 + 左键或中键拖动临时平移；滚轮以指针为中心缩放。
4. 选区工具拖出矩形后可填充、清空或 `Delete` 清空；`Esc` 取消选区。
5. 固定图纸可在右侧“扩展图纸”中向四个方向扩展；颜色替换支持选区内或全图范围。
6. `Ctrl+S` 保存、`Ctrl+Shift+S` 另存为、`Ctrl+O` 打开；无法直接写回本地文件时自动下载副本并请求确认。
7. 点击“导出 PNG”进入独立导出面板，设置标题、注释、署名、范围、样式与图例后保存图片；`Esc` 返回编辑。

完整操作说明、界面说明与常见问题见 **[docs/USER_GUIDE.md](docs/USER_GUIDE.md)**。

### 快捷键速查

| 操作 | 快捷键 |
|---|---|
| 笔刷 / 橡皮 / 选区 / 平移 | `B` / `E` / `M` / `H` |
| 笔刷尺寸 1×1 / 2×2 / 3×3 | `1` / `2` / `3` |
| 撤销 / 重做 | `Ctrl+Z` / `Ctrl+Y` 或 `Ctrl+Shift+Z` |
| 保存 / 另存为 / 打开 | `Ctrl+S` / `Ctrl+Shift+S` / `Ctrl+O` |
| 清空选区 / 取消选区 | `Delete` 或 `Backspace` / `Esc` |
| 临时平移 | 空格 + 左键拖动，或中键拖动 |
| 以指针为中心缩放 | 鼠标滚轮 |

## 本地数据与隐私

- 工程文件、草稿与 PNG 全部在本地浏览器生成和处理，应用不发起业务网络请求，也不加载外部 CDN 脚本、字体或统计服务。
- 草稿保存在当前浏览器的 IndexedDB（按站点源与会话隔离）；手动保存的 `.grid` 文件与 PNG 由浏览器下载或通过 File System Access API 写入你选择的位置。
- 清除站点数据、更换浏览器或更换域名/端口后，旧草稿不会自动迁移；请及时手动保存 `.grid` 工程。
- 分享本工具的链接不会包含你的任何工程或草稿；只有你主动保存并发送 `.grid` 或 PNG 文件，才会把内容分享给他人。

## 目录结构

```text
.
├─ src/
│  ├─ core/            # 与 React 无关的编辑核心（坐标、笔画、历史、替换、扩展、工程校验、导出布局与渲染）
│  ├─ store/           # EditorStore（状态、文件流程、草稿自动保存）与 React 订阅 Hook
│  ├─ render/          # 主画布 Canvas 2D 渲染
│  ├─ services/        # 文件适配器、IndexedDB 草稿存储
│  ├─ components/      # 起始页、顶部栏、工具栏、画布、属性面板、导出面板、对话框、提示
│  └─ styles/          # 全局样式与设计变量
├─ scripts/            # Windows 启动器（launcher.mjs / launcher-core.mjs）
├─ tests/
│  ├─ fixtures/        # 示例、损坏、版本不支持、越界、极远点等 .grid 夹具
│  └─ e2e/             # A01–A13 验收、示例生成、可访问性与隐私、性能、截图、线上部署验证
├─ examples/           # 示例工程 sample-cross.grid 与程序真实导出的 sample-cross.png
├─ docs/               # 用户指南、部署指南、测试报告、实际运行截图
├─ public/             # favicon.svg
├─ .github/workflows/  # deploy.yml（GitHub Pages 自动部署）
├─ 启动编辑器.cmd / 启动器.cmd / 停止编辑器.cmd
└─ index.html / package.json / vite.config.ts / tsconfig.json / playwright.config.ts
```

## 测试与文档

| 文档 | 内容 |
|---|---|
| [用户指南](docs/USER_GUIDE.md) | 全部功能操作、界面说明、快捷键与常见问题 |
| [部署指南](docs/DEPLOYMENT.md) | GitHub Pages（Actions / gh-pages）、Netlify、Cloudflare、Nginx 等部署方式 |
| [测试报告](docs/TEST_REPORT.md) | 自动化测试结果、A01–A13 验收、NFR 实测数据、已知限制 |

- 单元测试：Vitest，7 个文件 49 项（核心算法、批量操作、扩展与撤销、工程文件校验、导出布局）。
- 端到端测试：Playwright，覆盖 A01–A13 与示例生成、可访问性/隐私、性能测量、界面截图。
- 类型检查：TypeScript 严格模式；生产构建：Vite。

## 作者

程序作者：**レモン氷**

起始页右下角与编辑器底部状态栏最右侧常驻显示作者署名「レモン氷」，该署名属于程序界面，不写入 `.grid` 工程文件，也不会自动加入导出的 PNG；PNG 中的“署名”仅由用户自行填写。

---

许可证：暂未声明（由作者后续决定）。


