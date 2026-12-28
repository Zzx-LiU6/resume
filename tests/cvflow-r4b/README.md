# CVFlow R4B 定向验收

## 静态环境

使用 Chromium 与独立 Playwright 安装。本地静态构建的 AI 地址指向回环端口。测试只在浏览器拦截并响应该端口的 AI 请求，其他外站请求会被阻断。使用合成简历。

```sh
npm ci
npm run lint
npm run typecheck
NEXT_PUBLIC_CVFLOW_REWRITE_URL=http://127.0.0.1:3171/api/rewrite npm run build
git diff --check
CV_STATIC_PORT=3171 node tests/cvflow-r3b-plus-d/serve.mjs
```

在另一终端运行，`NODE_PATH` 可指向独立 Playwright 安装。可用逗号分隔的 `CV_R4B_CASES` 仅执行指定场景。

```sh
export CV_AUDIT_CHROMIUM=/usr/bin/chromium
export CV_AUDIT_FRONTEND=http://127.0.0.1:3171
export CV_AUDIT_OUTPUT=/absolute/path/to/r4b-evidence
node tests/cvflow-r4b/browser.mjs
node --experimental-transform-types --test tests/cvflow-r2a/field-edits.mjs tests/cvflow-r3b-plus-b2/rules.mjs
```

`late-response` 将脚本中的 25 秒定时回调推迟至 90 秒并推进墙钟 25,001ms，再释放已挂起的 Mock 响应。用同一端口配置构建基线并运行此场景，可观察基线错误打开建议预览并使断言失败。该场景是确定性的调度模拟，实体设备冻结需单独验证。
