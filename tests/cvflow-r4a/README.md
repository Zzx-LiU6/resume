# CVFlow R4A 定向验收

使用相同的前端 R3C 基线（`d36b78e025f7fffcefa819e49316c2aea05e8a72`）以及 R4A 实施目录各生成一份静态产物。R4A 的验收构建将 AI 公共端点指向测试回环地址。Playwright 拦截该端点、阻断外站和其他非 GET 请求。测试只使用仓库的合成资料。

```sh
npm ci
npm run lint
npm run typecheck
NEXT_PUBLIC_CVFLOW_REWRITE_URL=http://127.0.0.1:3161/api/rewrite npm run build
git diff --check
```

基线和 R4A 分别在终端运行已有静态服务。端口可按需改动，R4A 端口须与构建时的 Mock 地址一致。

```sh
# 在已构建的 R3C 基线目录执行
CV_STATIC_PORT=3160 node tests/cvflow-r3b-plus-d/serve.mjs
# 在已构建的 R4A 目录执行
CV_STATIC_PORT=3161 node tests/cvflow-r3b-plus-d/serve.mjs
```

从 R4A 目录运行以下命令。系统的 Chromium 和独立安装的 Playwright 可通过环境变量定位。将 `CV_AUDIT_OUTPUT` 指向仓库外的工作区目录。可从 `browser.mjs` 选择逗号分隔的 `CV_R4A_CASES`。

```sh
export CV_AUDIT_CHROMIUM=/usr/bin/chromium
export CV_R4A_BASELINE=http://127.0.0.1:3160
export CV_AUDIT_FRONTEND=http://127.0.0.1:3161
export CV_AUDIT_OUTPUT=/absolute/path/to/r4a-evidence
node tests/cvflow-r4a/browser.mjs
python3 tests/cvflow-r4a/inspect-files.py "$CV_AUDIT_OUTPUT/exports"
```

文件检查使用 PyMuPDF。结构化 PDF、兼容打印对比正文、字号、图像及逐页渲染像素。PPTX 检查 ZIP、A4 EMU、原生文本和形状、局部加粗、分栏与各页 XML。空白样本复测基线和 R4A 的结构化 PDF、兼容打印与既有 PPTX 提示。

R3C 的桌面交互和冻结快照脚本兼容新草稿入口。可用以下方式定向复验；历史 `mobile` 模式仍用于 R3C 布局，R4A 前后对照由本目录的脚本采集。

```sh
export CV_AUDIT_BROWSER_API=http://127.0.0.1:3161/api/rewrite
CV_PPTX_MODE=interaction CV_AUDIT_OUTPUT="$CV_AUDIT_OUTPUT/r3c-interaction" \
  node --experimental-transform-types tests/cvflow-r3c/browser.mjs
CV_PPTX_MODE=snapshots CV_AUDIT_OUTPUT="$CV_AUDIT_OUTPUT/r3c-snapshots" \
  node --experimental-transform-types tests/cvflow-r3c/browser.mjs
```
