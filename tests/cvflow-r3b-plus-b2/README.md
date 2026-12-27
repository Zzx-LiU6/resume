# CVFlow R3B+ B2 定向验收

沿用 R3B+ B 的 Chromium 运行器、合成数据与本地请求隔离。Playwright、PyMuPDF、pypdf 与 Pillow 从独立测试工具环境取得。AI 用例使用浏览器拦截 Mock。

```sh
npm ci
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run typecheck
NEXT_TELEMETRY_DISABLED=1 npm run build
npm start -- 3120
```

在另一终端按本机路径配置 `CV_AUDIT_CHROMIUM` 与 `NODE_PATH`，详见 [R0 浏览器工具](../cvflow-r0/README.md)。

```sh
export CV_AUDIT_FRONTEND=http://127.0.0.1:3120
evidence=/workspace/cvflow-r3b-plus-b2-evidence
node --experimental-transform-types --test tests/cvflow-r3b-plus-b2/rules.mjs
CV_AUDIT_OUTPUT="$evidence/ui-release" node --test tests/cvflow-r3b-plus-b2/browser.mjs
CV_AUDIT_OUTPUT="$evidence/ai-complete" node tests/cvflow-r3b-plus-b2/ai.mjs
CV_AUDIT_OUTPUT="$evidence/exports-final" node tests/cvflow-r3b-plus-b2/exports.mjs
python3 tests/cvflow-r3b-plus-b2/inspect-exports.py "$evidence/exports-final"
git diff --check
```

历史基线从与 `c4982cabd11a4dd06e4a9157d2af904cd45365a1` 同树的静态构建运行在另一回环端口。用同一浏览器脚本切换基线模式。

```sh
CV_AUDIT_FRONTEND=http://127.0.0.1:3121 CV_R3BB2_BASELINE=1 \
  CV_AUDIT_OUTPUT="$evidence/baseline-awards" node --test tests/cvflow-r3b-plus-b2/browser.mjs
```

浏览器专项执行真实鼠标拖选、键盘与剪贴板操作。组合输入由 Chromium CDP 模拟，移动端由原生输入选区加触控事件模拟。实际 PDF 由 Chromium 对同一页面执行打印，测试代替系统打印对话框。PDF 检查包含逐页渲染、文本提取、栏位、页尺寸及字体描述符。PPTX 检查实际下载的原生文本框与内容。

历史定向入口见 [R1B](../cvflow-r1b/README.md)、[R2A](../cvflow-r2a/README.md)、[R2B](../cvflow-r2b/README.md)、[R3A](../cvflow-r3a/README.md)、[R3B](../cvflow-r3b/README.md)、[R3B+ A](../cvflow-r3b-plus-a/README.md) 和 [R3B+ B](../cvflow-r3b-plus-b/README.md)。每组使用独立输出目录。
