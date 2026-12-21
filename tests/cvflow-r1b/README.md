# R1B 草稿生命周期专项测试

测试使用合成简历，依赖 Node.js 24、现有 Playwright 环境和 Chromium。按 [R0 浏览器环境说明](../cvflow-r0/README.md) 提供 Playwright。若使用本机 Chromium，设置 `CV_AUDIT_CHROMIUM`。启动前端静态预览后执行：

```bash
npm ci
npm run build
npm start -- 3100
```

在另一个终端执行：

```bash
CV_AUDIT_OUTPUT=tests/cvflow-r1b/artifacts node tests/cvflow-r1b/draft-lifecycle.mjs
```

测试默认访问 `http://127.0.0.1:3100`，可用 `CV_AUDIT_FRONTEND` 指定其他回环地址。可用 `CV_DRAFT_CASES` 运行逗号分隔的指定用例。结果写入 `draft-lifecycle-results.json`。崩溃测试在输出目录下创建独立 Chromium 配置，确认成功保存后强制终止该测试进程，再重开同一配置验证恢复。该用例需要可在本机启动 Chromium 子进程的环境。

继承的编辑、预览与导出冒烟命令如下。R0-B 测试运行器已改用当前版本草稿夹具，R0 原始审计矩阵和证据保留原样。

```bash
export CV_AUDIT_OUTPUT=tests/cvflow-r1b/artifacts/exports
CV_AUDIT_CASES=crud,01-zh,02-en,05-reordered,07-photo node tests/cvflow-r0/browser-audit.cjs
python3 tests/cvflow-r0/inspect-exports.py
```

联调前按 [rewrite 测试说明](https://github.com/Zzx-LiU6/rewrite/tree/main/tests/cvflow-r0) 在端口 3104 启动本机 Mock。仅向运行预加载器的本机后端发出合成请求。

```bash
CV_AUDIT_CASES=joined-local CV_AUDIT_JOINED_ORIGIN=http://127.0.0.1:3104 \
  node tests/cvflow-r0/browser-audit.cjs
```
