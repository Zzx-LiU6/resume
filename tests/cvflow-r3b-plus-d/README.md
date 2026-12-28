# CVFlow 结构化 PDF 验收

此目录适用于生产静态构建及合成简历。默认生成的报告与 PDF 放在环境变量指定的独立目录。

## 构建和签名校验

从仓库根目录使用 Node.js 24、npm 11，并按项目 README 安装和构建。

```sh
npm ci
npm run lint
npm run typecheck
npm run build
git diff --check
```

`prebuild` 校验每个字体分片的长度和内容哈希，再校验按清单重组的 WOFF／WOFF2 SHA-256。随后将 PDFKit Worker 写入 `public/pdf-worker.js`。Next.js 把 Worker、字体及 `_headers` 一并复制到 `out/`。

字体需要恢复时，从本地已审核的 C2 原型 ZIP 逐字节重建正式资产，然后运行构建校验。

```sh
python scripts/restore-pdf-fonts.py /absolute/path/CVFlow-R3B-plus-C2-prototype.zip
npm run build
```

C2 原型包含 `optimize-fonts.py` 和 `build.mjs`。重新派生时，在新的临时目录解包 C、C2 原型，使用 C 的 Noto Sans CJK SC 2.004／Geist 1.800 原始字库和 DejaVu Sans 2.37 Regular／Bold，按 C2 原型说明运行派生脚本及构建。常用字库来自 GB2312 和 Big5 的一级字符及常用标点。完整 CJK 保留全部 44,810 个映射。字体的固定时间戳、覆盖范围、字节、分片、完整 SHA-256 均由 C2 工具写入 `optimized.json`。经校验后只发布清单列出的分片、小字体及三个许可证文件。Git 中的 `public/pdf-fonts` 已包含现有发布所需资产。站点构建和导出均使用已存在的文件，导出时无外部字体查询。

## 浏览器和 PDF 文件

验收使用外部的 Playwright 测试安装。将 `NODE_PATH` 指向该 `node_modules`（可直接用 C2 工作目录的测试依赖）。Python 文件检查使用 PyMuPDF、Pillow、Poppler 的 `pdftotext` 和 `pdffonts`。PDF.js 验收另使用外部 `pdfjs-dist`，不随产品构建。

在一个终端启动静态文件服务。

```sh
CV_STATIC_PORT=3153 CV_STATIC_LOG=/tmp/cvflow-static.jsonl node tests/cvflow-r3b-plus-d/serve.mjs
```

在第二个终端运行以下脚本。需要使用其他 Chromium 时设置 `CV_AUDIT_CHROMIUM`。`CV_PDF_CASES` 可指定逗号分隔的场景名称。

```sh
export NODE_PATH=/absolute/path/to/cvflow-r3bc2/node_modules
export CV_AUDIT_CHROMIUM=/usr/bin/chromium
export CV_AUDIT_FRONTEND=http://127.0.0.1:3153
export CV_D_EVIDENCE=/absolute/path/to/new/evidence
for mode in files interaction snapshot; do
  CV_PDF_MODE="$mode" CV_AUDIT_OUTPUT="$CV_D_EVIDENCE/$mode" \
    node --experimental-transform-types tests/cvflow-r3b-plus-d/browser.mjs
done
python tests/cvflow-r3b-plus-d/inspect-pdf.py "$CV_D_EVIDENCE/files"
python tests/cvflow-r3b-plus-d/inspect-pdf.py "$CV_D_EVIDENCE/snapshot"
```

浏览器脚本记录真实下载、实际 Worker 收到的计划、导出前后的草稿和同时发生的用户操作。正常产品入口始终使用生产构建，故障注入和 Mock AI 仅由浏览器测试配置提供。PDF 检查读取下载的文件，按页与计划核对列、文字、字体、颜色、图片以及续页标记，并生成逐页 PNG 及代表性并排对照。

将 `CV_STATIC_OUT` 设为单独的 PDF.js 临时目录，创建空 `_headers`，再以 `CV_STATIC_PORT=3155` 启动同一文件服务。运行 PDF.js 选择、查找和键盘复制测试。

```sh
CV_AUDIT_FRONTEND=http://127.0.0.1:3155 CV_STATIC_OUT=/absolute/path/to/pdfjs-scratch \
  CV_AUDIT_OUTPUT="$CV_D_EVIDENCE/viewer" CV_PDF_FILES="$CV_D_EVIDENCE/files" \
  node tests/cvflow-r3b-plus-d/viewer.mjs
```

## 缓存、性能与历史回归

性能验证需要独立静态服务和单独的日志，避免其他场景混入传输统计。将 `out/` 复制到临时目录，用 `CV_STATIC_OUT` 启动该目录的静态服务。设置 `CV_STATIC_LOG`，并在第二个终端创建或预留日志。下例使用端口 3154。

```sh
CV_AUDIT_FRONTEND=http://127.0.0.1:3154 CV_STATIC_LOG=/tmp/cvflow-cache.jsonl \
  CV_AUDIT_OUTPUT="$CV_D_EVIDENCE/performance" \
  CV_PDF_SCRATCH_BUILD=/absolute/path/to/static-scratch \
  CV_PDF_REVISED_FONTS=/absolute/path/to/cvflow-r3bc2/dist/fonts \
  node tests/cvflow-r3b-plus-d/performance.mjs
```

字体版本测试修改临时静态副本，然后恢复其清单。请让 `CV_PDF_SCRATCH_BUILD` 与该测试服务的 `CV_STATIC_OUT` 一致。缺少 C2 的版本更新夹具时可省略两个变量。冷暖时间、长任务、页面计时器、可测 JS 堆、CDP 缓存记录与服务器实际响应字节分别记录。需要单独跑性能或缓存时使用 `CV_PDF_PERF=live` 或 `CV_PDF_PERF=cache`。

历史用例继续使用 `tests/cvflow-r1b`、`tests/cvflow-r2a`、`tests/cvflow-r2b`、`tests/cvflow-r3a`、`tests/cvflow-r3b` 和 `tests/cvflow-r3b-plus-{a,b,b2}` 各自的运行方式。R2 使用 Mock 恢复润色响应。兼容打印与 PPTX 文件使用原有打印或 Office 文件检查器。

复跑同机串行的 C2 对照时，另用 C2 原型自己的 `serve.mjs` 提供其现有 `dist/`，将 `CV_PDF_REFERENCE_ORIGIN` 设为该本地 HTTP 源。两套入口按样本依次运行普通和限速模式。
