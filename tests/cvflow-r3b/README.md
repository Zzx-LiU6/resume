# CVFlow R3B PDF 专项

Chromium、Playwright、PyMuPDF 与 Pillow 可由独立工具目录提供。前端仍使用锁文件依赖。先以生产构建启动本地静态站点。

```sh
npm ci
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run typecheck
NEXT_TELEMETRY_DISABLED=1 npm run build
npm start -- 3111
```

在另一终端执行实际文件验收。设置 `NODE_PATH` 和 `CV_AUDIT_CHROMIUM` 可沿用 [R0 浏览器工具](../cvflow-r0/README.md)。指定工作区输出目录，重复验收时应为每次运行选择独立路径。

```sh
export CV_AUDIT_FRONTEND=http://127.0.0.1:3111
export CV_AUDIT_OUTPUT=/workspace/cvflow-r3b-evidence/after
node tests/cvflow-r3b/browser.mjs
python3 tests/cvflow-r3b/inspect-pdf.py "$CV_AUDIT_OUTPUT"
```

浏览器以合成样本经实际导出菜单触发 `window.print`。自动化替换系统对话框，通过同一页面打印真实文本 PDF，分别设置背景图形的启用和禁用。移动端测试验证关闭打印回调后可编辑并再次输出。本轮未验证系统打印对话框内的取消按钮或系统打印驱动。

检查脚本验证 A4、页数、图文坐标、重叠、尾部标记、可见性、照片数量、标题与条目分页、文本对比度，并逐页保存 PNG。多页文件附联系表。用 `CV_R3B_CASES` 选取指定样本。采集修复前证据时设置 `CV_R3B_CAPTURE=1`，并给 Python 检查传入 `--baseline`，以保留观察到的原缺陷。历史长样本与历史超长联系方式采用 R0 夹具和对应字段规则。

前端回归复用实现阶段的测试。浏览器测试封锁外部请求，由 Mock 回应 AI 请求。

```sh
CV_DRAFT_CASES=restore-layout-and-load-confirmation,debounce-manual-and-empty,clear-keeps-open-and-never-resurrects,blank-and-export-errors,backup-round-trip-and-invalid-imports,photo-and-settings-changes-persist \
  node tests/cvflow-r1b/draft-lifecycle.mjs

node --test --test-concurrency=1 \
  --test-name-pattern='edits during request|confirm and safe undo|one shared JD|global request excludes' \
  tests/cvflow-r2a/browser.mjs tests/cvflow-r2b/browser.mjs

node --test tests/cvflow-r3a/browser.mjs
git diff --check
```

R3A 文件检查器使用 LibreOffice 与 Poppler。将 `tests/cvflow-r3a/inspect-exports.py` 指向 R3A 测试单独的输出目录以核对 PPTX XML 和渲染。
