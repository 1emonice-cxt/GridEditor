# 部署指南（静态托管）

本项目是纯静态单页应用：构建产物位于 `dist/`，不需要后端、数据库或任何环境变量。`vite.config.ts` 使用相对 `base: './'`，因此可部署在域名根路径或任意子路径（如 GitHub Pages 的项目路径 `/repo-name/`）。

## 1. 本地构建与验证

```bash
npm ci             # 按 package-lock.json 安装依赖
npm run typecheck  # 可选：类型检查
npm run test       # 可选：单元测试
npm run build      # 生成 dist/
npm run preview    # 本地预览生产构建（默认 http://localhost:4173）
```

`dist/` 内容：

```
dist/
├─ index.html
├─ favicon.svg
└─ assets/index-<hash>.css / index-<hash>.js
```

也可以把 `dist/` 直接交给任意静态文件服务器托管（Nginx、Apache、Caddy、对象存储静态网站等）。由于应用没有前端路由，无需重写规则。

## 2. Git 仓库与忽略

仓库已包含 `.gitignore`（忽略 `node_modules/`、`dist/`、`test-results/`、`playwright-report/` 等）。如选择把构建产物提交到 `gh-pages` 分支，可按下方“方式 A”发布。

## 3. GitHub Pages

### 方式 A：GitHub Actions 自动发布（推荐）

1. 将源码推送到 GitHub 仓库默认分支（例如 `main`）。
2. 仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
3. 新建 `.github/workflows/deploy.yml`：

```yaml
name: Deploy to GitHub Pages

on:
  push:
    branches: [main]
  workflow_dispatch:

permissions:
  contents: read
  pages: write
  id-token: write

concurrency:
  group: pages
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run build
      - uses: actions/configure-pages@v5
      - uses: actions/upload-pages-artifact@v3
        with:
          path: dist

  deploy:
    needs: build
    runs-on: ubuntu-latest
    environment:
      name: github-pages
      url: ${{ steps.deployment.outputs.page_url }}
    steps:
      - id: deployment
        uses: actions/deploy-pages@v4
```

4. 推送后等待 Actions 完成，访问 `https://<用户名>.github.io/<仓库名>/`。因为 `base: './'`，无需修改资源路径。
5. 更新：直接推送新提交即可自动构建发布；回滚：在仓库 Actions/Pages 中回退部署或还原提交后重新触发。

> 端到端测试不需要在 CI 中运行；如需运行，Playwright 配置默认使用本机 `msedge` 通道，Linux CI 需改为 `npx playwright install --with-deps chromium` 并调整 `playwright.config.ts` 的 project。

### 方式 B：手动发布到 `gh-pages` 分支

```bash
npm ci && npm run build
# 使用 gh-pages 工具或手动把 dist/ 内容推送到 gh-pages 分支
npx gh-pages -d dist
```

然后在 **Settings → Pages** 选择 `gh-pages` 分支根目录。注意：本地 `npx gh-pages` 首次使用需联网，仅作示例；如无法使用，可在 GitHub Actions 中执行等价步骤。

## 4. 其他免费静态托管

- **Cloudflare Pages / Netlify / Vercel**：Build command `npm run build`，Output directory `dist`，无需环境变量；自动获得 HTTPS。
- **Nginx 示例**：

```nginx
server {
  listen 443 ssl;
  server_name example.com;
  root /var/www/grid-editor/dist;
  index index.html;

  # 静态资源可长缓存，index.html 不缓存以便更新生效
  location /assets/ {
    add_header Cache-Control "public, max-age=31536000, immutable";
  }
  location = /index.html {
    add_header Cache-Control "no-cache";
  }
}
```

- **子路径部署**：将 `dist/` 放在任意子目录即可，无需修改配置（资源全部为相对路径 `./assets/...`）。
- **更新策略**：重新构建并覆盖部署目录；保留旧 `dist/` 压缩包即可回滚。由于草稿保存在用户浏览器 IndexedDB（按站点源隔离），更换域名或端口后旧草稿不会迁移。

## 5. 安全与能力要求

- **HTTPS / localhost**：File System Access API（`showSaveFilePicker` / `showOpenFilePicker`）仅在安全上下文可用；GitHub Pages 等 HTTPS 托管可直接使用直接写回。无该 API 的浏览器或环境会自动回退为“文件输入打开 + 下载副本保存”。
- **无外部请求**：应用不加载 CDN 字体/脚本，不发送任何网络请求；所有数据在本地处理。
- **权限**：首次保存到本地文件时浏览器会请求写入权限；用户拒绝时保留编辑内容与未保存状态。

## 6. 发布前检查清单

- [ ] `npm run typecheck`、`npm run test`、`npm run build` 通过
- [ ] `npm run test:e2e` 通过（本地 Edge/Chromium 环境）
- [ ] 手动检查 `examples/sample-cross.grid` 能打开、`examples/sample-cross.png` 与导出结果一致
- [ ] 访问部署地址确认页面标题、图标与静态资源加载正常
- [ ] 确认不发布 `test-results/`、`playwright-report/`、`node_modules/` 等无关产物
