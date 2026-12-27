# R2B 前端与联调

测试使用 Node 24、Playwright 和 Chromium。Playwright 可用独立工具目录并通过 `NODE_PATH` 提供。设置 `CV_AUDIT_CHROMIUM` 指定本机浏览器。导出检查沿用 R0 资产。

```sh
npm run build
npm start -- 3100
# 在另一终端
node --test tests/cvflow-r2a/field-edits.mjs tests/cvflow-r2a/browser.mjs tests/cvflow-r2b/browser.mjs
node tests/cvflow-r1b/draft-lifecycle.mjs
```

按 rewrite 的 `tests/cvflow-r2b/README.md` 启动 3104 Mock 后端，追加开发站来源 `http://127.0.0.1:3101`。以本地开发启动测试可配置地址和浏览器 CORS。

```sh
NEXT_PUBLIC_CVFLOW_REWRITE_URL=http://127.0.0.1:3104/api/rewrite npm run dev -- --hostname 127.0.0.1 --port 3101
# 在另一终端
CV_AUDIT_FRONTEND=http://127.0.0.1:3101 CV_R2B_DIRECT_ORIGIN=http://127.0.0.1:3104 \
  node --test tests/cvflow-r2b/browser.mjs
```

独立运行单仓用例和真实 CORS 用例，二者只访问 loopback 或已拦截的请求。合成样本和人工语义评分见 `f07-evaluation.json` 与实施报告。Mock 覆盖调用与结构，真实模型质量需另行授权。
