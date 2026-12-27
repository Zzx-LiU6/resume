# CVFlow R3B+ B 定向验收

使用锁文件依赖构建静态前端。浏览器测试复用 R0/R3B 合成夹具和浏览器运行器。Playwright、Chromium、PyMuPDF 与 Pillow 从独立测试工具环境取得。浏览器封锁非本地网络，AI 用例由 Playwright 直接回应 Mock。

```sh
npm ci
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run typecheck
NEXT_TELEMETRY_DISABLED=1 npm run build
npm start -- 3110
```

在另一终端按本机路径配置 `NODE_PATH` 和 `CV_AUDIT_CHROMIUM`，详见 [R0 浏览器工具](../cvflow-r0/README.md)。

```sh
export CV_AUDIT_FRONTEND=http://127.0.0.1:3110
evidence=/workspace/cvflow-r3b-plus-b-evidence
CV_AUDIT_OUTPUT="$evidence/ui-final" node --test tests/cvflow-r3b-plus-b/browser.mjs
python3 tests/cvflow-r3b-plus-b/inspect-exports.py "$evidence/ui-final" --pptx
CV_AUDIT_OUTPUT="$evidence/pdf-final" node tests/cvflow-r3b-plus-b/print.mjs
python3 tests/cvflow-r3b-plus-b/inspect-exports.py "$evidence/pdf-final"
git diff --check
```

使用 `CV_R3BB_PDF_CASES=all-left,left-long,right-long,both-long` 可选择指定 PDF 样本。测试先核对导出入口调用 `window.print`，再由 Chromium 对同一页面按打印 CSS 生成实际 PDF。检查器复用 R3B 的逐页渲染、A4、裁切和重叠检查，另外沿栏核对尾标和重复。PPTX 检查真实下载的原生文本、形状、模块显隐、全局顺序及旧版内容栏坐标。

基线用 `074288ea6eba6f4bfd91350edc17148e82326db0` 的文件树或相同文件树的 R3B+ A 静态产物。用另一个回环端口启动基线，并执行下列采集命令。

```sh
CV_AUDIT_FRONTEND=http://127.0.0.1:3111 \
  CV_AUDIT_OUTPUT="$evidence/baseline" CV_R3BB_BASELINE=1 \
  node --test tests/cvflow-r3b-plus-b/browser.mjs
```

历史回归入口见 [R1B](../cvflow-r1b/README.md)、[R2A](../cvflow-r2a/README.md)、[R2B](../cvflow-r2b/README.md)、[R3A](../cvflow-r3a/README.md)、[R3B](../cvflow-r3b/README.md) 与 [R3B+ A](../cvflow-r3b-plus-a/README.md)。每组使用独立输出目录。
