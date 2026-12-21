# CVFlow resume｜R0 回归资产

[原始审计、缺陷和矩阵](../../docs/cvflow-r0/审计报告.md) · [迭代需求与验收](../../docs/cvflow-r0/迭代需求与开发路线.md)

## 环境与输出

使用 Node.js 24、现有项目依赖、可解析的 Playwright 和其 Chromium。允许用 `CV_AUDIT_CHROMIUM` 指定兼容的本机 Chromium。可从独立工具目录提供 Playwright，例如将该目录的 `node_modules` 加入 `NODE_PATH`，避免改动应用依赖声明。导出文件检查使用 Python 3、PyMuPDF 与 lxml。联系表另外需要 Pillow，PPTX 视觉检查可用 LibreOffice。中文渲染需 CJK 字体。归档样本只含合成内容。

结果默认写入此目录的 `artifacts/`，可用 `CV_AUDIT_OUTPUT` 指定独立目录。一次运行覆盖同名结果文件，建议不同跑次使用不同目录。保存的 R0 观测在文档的证据目录。浏览器测试脚本保留 R0 的观察逻辑，JSON 记录实际产品行为并可包含已知缺陷，脚本退出 0 不等于原矩阵重验通过。

## 单仓库入口

在 resume 根目录运行。已有生产构建可直接提供静态文件。基础前端入口绑定本机，浏览器主动拦截外部请求，AI 测试个案使用合成 Mock。页面被审计的 API URL 如变更，可用 `CV_AUDIT_BROWSER_API` 指定拦截目标。基础 URL 可通过 `CV_AUDIT_FRONTEND` 和 `CV_AUDIT_DEV` 设定，仅支持 loopback HTTP。

```bash
# 终端 1，从项目根运行。若没有 out，先运行已有 npm run build。
python -m http.server 3100 --bind 127.0.0.1 --directory out

# 终端 2，从项目根运行。
CV_AUDIT_CASES=01-zh,crud node tests/cvflow-r0/browser-audit.cjs
python tests/cvflow-r0/inspect-exports.py
```

不设置 `CV_AUDIT_CASES` 会运行全部前端观察用例。未提供后端 Mock 地址时，全量入口会把跨仓用例记录为跳过。可单独选 `01-zh` 到 `08-dark` 中的样本名、`crud`、`draft-settings`、`ai-overwrite` 等，具体名称见脚本。触屏与开发模式补充脚本为 `node tests/cvflow-r0/additional-browser.cjs`，需要静态和开发服务器同时运行，开发服务器可用 `npm run dev -- --hostname 127.0.0.1 --port 3101`。

如需复核 PPTX 渲染，把 LibreOffice 转出的 PDF 放入输出目录的 `office/`。运行 `python tests/cvflow-r0/screenshot-sheet.py` 生成联系表。XML 与文本坐标检查无需 Office。

## 跨仓库入口

按 [rewrite 基线及测试说明](https://github.com/Zzx-LiU6/rewrite) 中候选路径 `tests/cvflow-r0/README.md` 启动本机 Mock 后端，并保持前端静态服务器运行。两个候选分支尚未入库时直接从同级 rewrite 检出读取上述说明。

```bash
CV_AUDIT_CASES=joined-local CV_AUDIT_JOINED_ORIGIN=http://127.0.0.1:3104 \
  node tests/cvflow-r0/browser-audit.cjs
```

浏览器以当前 UI 请求驱动 rewrite 的实际本地 HTTP 路由；后端用预加载器替换模型。只将 `CV_AUDIT_JOINED_ORIGIN` 指向上述 Mock 进程。退出服务时用 Ctrl+C。单模块/真模型效果还有独立验收条件。合成简历在 `fixtures/resumes.cjs`，合成 JD 和评价维度在 `fixtures/ai-evaluation.json`。
