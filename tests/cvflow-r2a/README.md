# CVFlow R2A 前端回归

使用 Node 24、Python 3、可解析的 Playwright 和 Chromium，合成数据复用 R0-B 夹具。按 [R0 浏览器工具说明](../cvflow-r0/README.md) 提供 Playwright。设置 `CV_AUDIT_CHROMIUM` 可使用本机 Chromium，`CV_AUDIT_OUTPUT` 可将证据保存在独立目录。两仓根目录均需先 `npm ci`。

在 resume 根目录运行。第一条命令启动静态站点，在另一终端执行测试。

```bash
npm run build
npm start -- 3100
```

```bash
node --test tests/cvflow-r2a/field-edits.mjs tests/cvflow-r2a/browser.mjs
node tests/cvflow-r1b/draft-lifecycle.mjs
CV_AUDIT_CASES=crud,01-zh,02-en,05-reordered,07-photo node tests/cvflow-r0/browser-audit.cjs
python3 tests/cvflow-r0/inspect-exports.py
```

浏览器测试封锁外部请求，并用合成数据响应润色请求。超时用例验证实际配置为 25 秒，再缩短测试计时。结构检查需要 Python 的 PyMuPDF 和 lxml。CJK 字体有助于中英文导出检查。

## 跨仓联调

在 rewrite 根目录按 [后端测试说明](https://github.com/Zzx-LiU6/rewrite) 中的 `tests/cvflow-r2a/README.md` 启动本机 Mock 后端，再在 resume 运行下列命令。R2A 正式入库前，请从对应的本地 rewrite 检出读取同一路径。

```bash
CV_AUDIT_CASES=joined-local CV_AUDIT_JOINED_ORIGIN=http://127.0.0.1:3104 node tests/cvflow-r0/browser-audit.cjs
```

四项针对旧 AI UI 和协议的 R0 观察脚本在新版前端标记为跳过，历史原始结果仍见 R0 审计报告。新协议、预览及异常的判定由本目录测试负责。
