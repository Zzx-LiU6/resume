# CVFlow R3B+ A 定向验收

使用锁文件依赖构建静态前端。浏览器测试复用 R0/R3B 合成夹具和浏览器运行器。Playwright、Chromium、PyMuPDF 与 Pillow 由独立测试工具环境提供。浏览器拦截非本地请求。历史 AI 回归使用现有 Mock 响应。

```sh
npm ci
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run typecheck
NEXT_TELEMETRY_DISABLED=1 npm run build
npm start -- 3100
```

在独立终端执行，按本机路径配置 `NODE_PATH` 和 `CV_AUDIT_CHROMIUM`，详见 [R0 浏览器工具](../cvflow-r0/README.md)。

```sh
export CV_AUDIT_FRONTEND=http://127.0.0.1:3100
export CV_AUDIT_OUTPUT=/workspace/cvflow-r3b-plus-a-evidence/after
node --test tests/cvflow-r3b-plus-a/rules.mjs
node tests/cvflow-r3b-plus-a/browser.mjs
python3 tests/cvflow-r3b/inspect-pdf.py "$CV_AUDIT_OUTPUT"
python3 tests/cvflow-r3b-plus-a/inspect-exports.py "$CV_AUDIT_OUTPUT"

CV_AUDIT_OUTPUT=/workspace/cvflow-r3b-plus-a-evidence/after-pdf node tests/cvflow-r3b/browser.mjs
python3 tests/cvflow-r3b/inspect-pdf.py /workspace/cvflow-r3b-plus-a-evidence/after-pdf
git diff --check
```

专项覆盖 16 个主题／布局组合、独立技能容器、80%–130% 字号、纯文本邮箱、真实下载及技能压力 PDF。设置 `CV_R3BA_CASES` 可选择以逗号分隔的场景。实际 PDF 由 Chromium 从当前页面按打印 CSS 生成。菜单调用 `window.print` 时测试替换系统对话框。PDF 检查器保存逐页渲染、文本提取、范围、重叠、分页和关键字段记录。PPTX 检查原生形状、可编辑文本及关系文件。

基线从独立的 `778f7edf412b5b3dd7f9ef570353a3a996749aac` 静态产物启动在另一回环端口。用同一采集器切换基线模式。复用 R3B 采集器收集基线 PDF，具体选项见 [R3B 专项](../cvflow-r3b/README.md)。

```sh
CV_AUDIT_FRONTEND=http://127.0.0.1:3101 \
  CV_AUDIT_OUTPUT=/workspace/cvflow-r3b-plus-a-evidence/before \
  CV_R3BA_BASELINE=1 node tests/cvflow-r3b-plus-a/browser.mjs
python3 tests/cvflow-r3b-plus-a/compare-previews.py /workspace/cvflow-r3b-plus-a-evidence
```

历史定向回归使用 [R1B](../cvflow-r1b/README.md)、[R2A](../cvflow-r2a/README.md)、[R2B](../cvflow-r2b/README.md) 和 [R3A](../cvflow-r3a/README.md) 的入口。为每组设置独立的 `CV_AUDIT_OUTPUT`。R1B 的保存与冲突用例含时序断言，适合在独立浏览器跑次复核。
