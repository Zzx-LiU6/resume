# CVFlow R4C 定向验收

准备系统 Chromium、独立 Playwright 安装及 Python 的 Pillow、PyMuPDF。测试图像由程序生成，浏览器测试仅访问指定回环静态站点。真实 AI 不在本组用例的网络路径中。测试目录可由 `CV_AUDIT_OUTPUT` 指向仓库之外。

```sh
npm ci
npm run lint
npm run typecheck
NEXT_PUBLIC_CVFLOW_REWRITE_URL=http://127.0.0.1:3181/api/rewrite npm run build
git diff --check
CV_STATIC_PORT=3181 node tests/cvflow-r3b-plus-d/serve.mjs
```

在另一终端运行。通过 `CV_R4C_CASES` 传递逗号分隔的场景，例如 `touch-sort-320,photo-failures`。

```sh
export CV_AUDIT_CHROMIUM=/usr/bin/chromium
export CV_AUDIT_FRONTEND=http://127.0.0.1:3181
export CV_AUDIT_OUTPUT=/absolute/path/to/r4c-evidence
python3 tests/cvflow-r4c/fixtures.py "$CV_AUDIT_OUTPUT/fixtures"
node tests/cvflow-r4c/browser.mjs
python3 tests/cvflow-r4c/inspect-exports.py "$CV_AUDIT_OUTPUT/exports"
```

基线复现使用包含 R4B 的 `bbbabfc25bbc9cf70b664184f958bada35fe56c6` 同树静态产物。用已有静态服务在 3180 端口启动基线后，设置 `CV_AUDIT_FRONTEND=http://127.0.0.1:3180`，并在 R4C 工作区执行 `node tests/cvflow-r4c/baseline.mjs`。基线脚本刻意确认旧行为，例如无 drop 仍写入顺序及先选文件可覆盖后选文件。

历史定向复核复用 R2A 与 B2 规则测试，并用已有 R4A、R4B 浏览器脚本筛选对应场景。AI 回归需使用上文的回环构建及脚本 Mock。

```sh
node --experimental-transform-types --test tests/cvflow-r2a/field-edits.mjs tests/cvflow-r3b-plus-b2/rules.mjs
CV_R4A_CASES=appearance-and-tabs,zoom-anchor-320,zoom-anchor-390,draft-and-privacy \
  CV_AUDIT_OUTPUT="$CV_AUDIT_OUTPUT/r4a" node tests/cvflow-r4a/browser.mjs
CV_R4B_CASES=partial-history,cancel-and-replace \
  CV_AUDIT_OUTPUT="$CV_AUDIT_OUTPUT/r4b" node tests/cvflow-r4b/browser.mjs
```
