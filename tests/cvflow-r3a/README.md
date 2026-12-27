# CVFlow R3A 本地验收

使用 Node 24、Chromium、Playwright、Python 3、Poppler（`pdftotext` 和 `pdftoppm`）、LibreOffice Impress 及可用的 CJK 字体。Playwright 可以由独立工具目录通过 `NODE_PATH` 提供，应用依赖无需安装测试工具。用 `CV_AUDIT_CHROMIUM` 指定本机 Chromium，`CV_AUDIT_OUTPUT` 指定本次文件证据目录。浏览器测试只向本地站点发出实际请求，AI v2 请求在测试中拦截并由 Mock 应答。

先构建并在独立终端启动静态站点。

```sh
npm ci
npm run lint
npm run typecheck
npm run build
npm start -- 3100
```

用合成数据检查标题配置、有效内容、出生年月、草稿和备份、窄屏，以及语言和标题设置与 AI 请求范围的交叉影响。

```sh
export CV_AUDIT_OUTPUT=/workspace/cvflow-r3a-evidence/exports
node --test tests/cvflow-r3a/browser.mjs
python3 tests/cvflow-r3a/inspect-exports.py "$CV_AUDIT_OUTPUT"
node tests/cvflow-r1b/draft-lifecycle.mjs
node --test tests/cvflow-r2a/field-edits.mjs tests/cvflow-r2a/browser.mjs tests/cvflow-r2b/browser.mjs
git diff --check
```

浏览器测试执行 PDF 菜单操作并检查打印回调，通过同一 Chromium 页面和打印样式生成 PDF。PPTX 由真实下载取得。文件检查覆盖中文双栏、英文单栏、出生年月开关两个状态、可编辑文本框、分隔线数量及多行段落。LibreOffice 渲染输出保留 PDF 样本、PNG 和提取文本，结果见输出目录的 `export-inspection.json`。PPTX 页面尺寸沿用当前实现，记录在 JSON 中供 R3C 复核。

跨仓 Mock 和浏览器真实 CORS 入口沿用 [R2B 前端指引](../cvflow-r2b/README.md)。保留 [R0 原始矩阵](../../docs/cvflow-r0/审计报告.md)，本组用例聚焦 R3A 需求。
