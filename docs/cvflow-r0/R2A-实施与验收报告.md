# CVFlow R2A 实施与验收报告

**验收结论 A（本地，可进入收尾）。** D03、D04、D13 在两仓单测、Chromium 和实际本地 HTTP Mock 联调通过。本轮成果保留在两份独立开发检出，等待审核。线上模型质量、Vercel 生效的执行时限和取消传播留待授权核验。

## 1. Git 基线

| 仓库 | 云环境初始分支与 HEAD | 最新 GitHub main、`origin/main` 与实际开发基线 | 初始落后 |
| --- | --- | --- | --- |
| resume | `work`，`842e42e1c003ad5e5e9e540722ce5d001ffd6b0a` | `e24e78a5caa050912f245055248f72f6b2dcdfb9` | 是 |
| rewrite | `work`，`61068fe9a3ccca9f55d6de8180fe24d710b767b7` | `0750a488dbfa81e91601997495d6834cf580b407` | 是 |

在原工作区核对远端地址、分支、HEAD 和状态并分别运行 `git fetch origin`。PR 查询确认前端 R0-B #2、R1A #3、R1B #4 及后端 R0-B #1、R1A #2 均为 MERGED，且目标均为 main。前端 #4 的合并提交即本轮前端基线。

在 `/workspace/cvflow-r2a/resume` 和 `/workspace/cvflow-r2a/rewrite` 使用独立检出，分别 fetch 并从最新 main 建立 `fix/r2a-ai-contract`。用 `git rev-parse HEAD origin/main` 与 `git ls-remote origin refs/heads/main` 核对三个 SHA 一致。合并和审计资产均在基线内。原工作区的 Git 远端跟踪引用因 fetch 更新，原分支、HEAD 和工作文件都保留，最终仍干净。开发分支 HEAD 仍等于起始基线，resume 17 个文件、rewrite 8 个文件的变更均未暂存。 [resume #2](https://github.com/Zzx-LiU6/resume/pull/2) · [resume #3](https://github.com/Zzx-LiU6/resume/pull/3) · [resume #4](https://github.com/Zzx-LiU6/resume/pull/4) · [rewrite #1](https://github.com/Zzx-LiU6/rewrite/pull/1) · [rewrite #2](https://github.com/Zzx-LiU6/rewrite/pull/2)

## 2. 修改文件

| 仓库 | 分类 | 文件 |
| --- | --- | --- |
| resume | 页面与 AI 交互 | `app/page.tsx`、`components/resume/toolbar.tsx`、`components/resume/draft-controls.tsx`、新增 `components/resume/ai-suggestions.tsx`、`components/resume/use-ai-rewrite.ts` |
| resume | 字段契约与写回 | 新增 `lib/ai-contract.ts`、`lib/ai-edits.ts` |
| resume | 工程 | `tsconfig.json` 允许 TypeScript 扩展名导入以共用源码和 Node 测试 |
| resume | 回归 | `tests/cvflow-r0/{README.md,additional-browser.cjs,browser-audit.cjs}`、`tests/cvflow-r1b/draft-lifecycle.mjs`、新增 `tests/cvflow-r2a/{README.md,browser.mjs,field-edits.mjs}` |
| resume | 审计文档 | `docs/cvflow-r0/迭代需求与开发路线.md`、新增本报告 |
| rewrite | 活动路由与契约 | `app/api/rewrite/route.js`、新增 `lib/ai-contract.ts`、`lib/ai-legacy.ts` |
| rewrite | 工程与回归 | `tsconfig.json`、`tests/cvflow-r0/{README.md,local-model-mock.cjs}`、新增 `tests/cvflow-r2a/{README.md,contract.mjs}` |

两仓契约文件经 `cmp` 校验完全一致。依赖、锁文件、部署配置及 R0 原始 84 项判定均保留。原始 ZIP 保留于 `/workspace/cvflow-r0/R0-原始证据归档.zip`。

## 3. 调用链与契约

旧前端将七类非空简历数据组成 `{fullResume,jd}`。模型返回整块模块时前端直接写回，撤销加载整份旧快照。旧路由可以将 Markdown 中截出的 JSON 或纯文本回退为结果，也会记录完整模型响应。

现在，前端从 R1B 当前快照提取目标，保留原始值与文档代次，向原 Vercel 路由发送 v2。后端按版本、请求形状、模式、大小和目标范围校验，将允许的文本与必要参数传给既有 SiliconFlow DeepSeek-V3。模型输出必须为裸 JSON `{changes}`。后端校验每个补丁后回显请求 ID，前端独立校验整个响应。只有用户确认后，字段变更才进入 R1B 快照及自动保存。既有简历内容和模型响应的完整日志已从活动路径移除。

请求示例

```json
{"version":2,"requestId":"1","mode":"general","lang":"zh","jd":"","targets":[{"section":"work","id":"w1","field":"bullets","value":["维护合成测试用例"]}]}
```

成功响应示例

```json
{"version":2,"requestId":"1","changes":[{"section":"work","id":"w1","field":"bullets","value":["维护项目的合成测试用例"]}]}
```

JD 去空白后为空时为 `general`，有文本时为 `targeted`。单个请求体上限 256 KiB UTF-8，最多 200 个目标。单段文本与 JD 至多 16,000 个 JavaScript 字符单位，条目 ID 最长 128 个字符单位，经历要点至多 100 条。请求 ID 用于回显匹配，文档代次仅存前端。服务端检查声明长度并在读取后复核实际字节数。这些校验用于契约正确性，网关流量治理留在 R2B。

| 目标 | 允许改动 | 条件 |
| --- | --- | --- |
| 自我介绍、自我评价 | `intro.text`、`evaluation.text` | 原文和结果有非空内容 |
| 工作、实习 | `work[].bullets`、`internship[].bullets` | 按稳定 ID 匹配。要点数一致，保留空白位置。提示词要求维持顺序和原有事实 |
| 项目 | `project[].intro` | 按稳定 ID，只改已有项目简介 |
| 技能 | `skills[].desc` | 按稳定 ID，只改已有技能描述 |

保护姓名、联系方式、照片、教育与学校、公司、职位、日期、项目名称/角色/技能、技能名称、获奖、校园经历、条目 ID 与条目增删、模块顺序和显隐及其他排版设置。新版请求仅包括白名单字段、稳定 ID、语言、模式与用户填写的 JD，没有附带整行事实字段。已隐藏模块中的允许文本仍按原全局润色范围取值，隐私告知及隐藏模块外发政策归 R2B。自由文本自身可能包含事实和个人信息，提示词和人工核对降低造假风险。

未知或重复 ID、重复补丁、越权/多余字段、错误类型、非法路径、错误要点结构、空白回填，以及 Markdown、纯文本和非法 JSON 均整包拒绝。完全合法但内容未变的字段被过滤。`changes:[]` 得到「没有需要应用的变化」提示。

## 4. 生命周期、冲突、撤销与保存

| 转换 | 行为 |
| --- | --- |
| 空闲 → 请求中 | 从当前 R1B 快照记录目标原值、文档代次和本次请求对象。请求期间编辑、排版、保存和导出照常可用。重复点击不会发第二个请求 |
| 返回 → 待确认 | 判断请求是否仍有效，校验响应及请求 ID。展示原文和建议，标出已编辑或删除的目标，可继续编辑。确认前没有简历写回 |
| 确认 → 应用 | 在同一次 `draft.edit` 中检查最新状态。可用字段按稳定 ID 更新，冲突字段跳过，反馈实际应用和跳过数量。全部冲突时应用按钮禁用 |
| 最近一次应用 → 撤销 | 只保留实际应用字段的前后值。目标仍等于实际应用后值方可恢复。再次编辑或删除的目标跳过，无关修改保留。比较采用字段值相等语义，没有编辑历史追踪 |
| 取消、超时、错误、文档失效 | 退出等待，废弃请求，迟到响应无效，不自动重试。成功加载、新建、导入或清稿使旧请求、预览、撤销失效，即使新草稿有相同 ID。失败或取消的草稿操作保持当前文档 |

应用与撤销通过 `draft.edit` 走既有约 1 秒防抖及多标签页保护。只消费建议、取消或得到无修改结果时，AI 自身不引发写入。AI 状态、原文基线及撤销记录仅在当前编辑器会话内存。草稿及备份仍为 `cvflow.resume.draft.v1`、JSON schema 1。本轮没有修改 R1B 存储结构、持久化 hook 和旧键策略。

前端等待上限 25 秒，覆盖请求与读取响应体。后端模型调用和响应读取上限 20 秒，为处理和传输留约 5 秒。后端使用 Next Route Handler 的请求信号和自身时限组合控制本地上游等待。用户取消会终止浏览器等待，端到端取消传播和提供商实际停止生成取决于代理与提供商，取消后仍可能计费。应用内没有自动模型重试。仓库未配置路由 `maxDuration`，Vercel 的生效时限需在发布验收时确认。

前端区分取消、断网或无法连接、超时、无效输入、拒绝、限流、后端故障、模型故障、无效响应和文档失效。服务端整形响应包含稳定错误码和通用文案，例如 `400 invalid_input` / `unsupported_version`、`429 rate_limited`、`499 cancelled`、`500 service_failure`、`502 upstream_failure` / `invalid_response`、`504 timeout`。网关实际返回的 HTTP 401/403 归为拒绝，若网关响应缺少 CORS 导致浏览器隐藏状态，则按连接失败提示。模型端鉴权故障对用户归为模型服务异常，不回传内部细节。

## 5. 双端发布顺序

| 组合 | 行为与证据 |
| --- | --- |
| 旧前端 + 旧后端 | 既有生产协议，原审计中的直接写回与整份撤销风险仍在 |
| 旧前端 + 新后端 | 接受旧形状，投影到同一字段白名单，经过同一模型校验，再生成 `result` 与 `choices[0].message.content`。保留请求中的事实值与 ID。旧页面本身仍保留直接写回行为。本地 Handler 与 HTTP Mock 已验证实际旧形状可读 |
| 新前端 + 旧后端 | v2 缺少旧路由要求的 `fullResume`，旧后端正常配置时返回旧格式 HTTP 400。若出现旧版成功包装也会拒绝。浏览器已 Mock 这两种返回，均保留编辑内容并提示版本不兼容 |
| 新前端 + 新后端 | v2 请求、严格响应、人工确认、安全应用及撤销。本地静态站点、真实 Next HTTP 路由和模型 Mock 验证通过 |

**建议先合并并发布 rewrite，再合并及发布 resume。** 在前端发布之前核实后端版本、中转错误、时限和旧协议兼容。在回滚时先回滚前端再回滚后端。等待旧静态资源和旧会话退场后，再由 R2B 或发布治理决定移除旧协议。保留当前线上 URL、部署配置和模型供应商。前端仓内旧开发 API 与后端仓内嵌套示例路由的整理属于 D12 的 R2B 剩余工作。

## 6. 验证结果与复现

运行环境为 Node 24.22.3、npm 11.19.1、独立安装的 Playwright 1.58.2、本机 Chromium 与 Python 3。两仓分别运行 `npm ci --cache /workspace/cvflow-r1a/npm-cache --no-audit --no-fund`、`npm run lint`、`npm run typecheck`、`NEXT_TELEMETRY_DISABLED=1 npm run build` 和 `git diff --check`。工程命令均退出 0。构建修复未涉及依赖升级，本轮未重做 R1A 依赖审计。npm 安装输出保留现有 ESLint 弃用和后端安装脚本提示。专项目录见 [复现说明](../../tests/cvflow-r2a/README.md)。

| 范围 | 结果 | 验证方式与证据 |
| --- | --- | --- |
| 前端 R2A 专项 | PASS · 16 项 | Chromium 13 组和 Node 3 项。中英文预览、取消零写入、局部应用、同字段和无关编辑、工作条目删除及稳定 ID 重排、四种草稿操作、同 ID 的替换、乱序/取消/超时、错误提示、显式再试、完整/部分撤销及自动保存。 `resume-r2a-final.log`、`browser-r2a-final/browser-r2a-results.json` |
| 后端 R2A 专项 | PASS · 26 项 | Node Handler Mock。通用与定向输入、结构与范围、旧协议保护、限流/鉴权/故障归类、取消和时限信号、无上游重试。 `rewrite-contract.log` |
| R1B 专项 | PASS · 14 组 | Chromium。空白打开、保存和恢复、损坏和存储异常、清稿防复活、新建、备份、照片、主题、语言、跨标签页、模型 Mock 与文档替换等。 `resume-r1b.log`、`browser-r1b/draft-lifecycle-results.json` |
| 受影响的 R0 功能回归 | PASS · 6 组冒烟 | 静态首页、简历 CRUD、中文和英文 PDF/PPTX、重排、照片以及 JD 联调。实际生成样本并通过 PyMuPDF 与解包 XML 复核。这里的 PASS 指本轮各项冒烟预期。PPTX 尺寸、非英文标题、技能和照片遗漏，以及超长联系方式的历史判定保留。 `resume-r0-regression.log`、`exports/export-inspection.json` |
| 开发模式补充 | PASS · AI Mock 冒烟 | Chromium 在 Next 开发入口通过建议预览和确认。390px 触屏基本编辑和导出可执行，观测到菜单左缘越界与 Escape 未关闭，沿用 R4 已知交互范围。 `resume-additional.log`、`browser-additional/additional-browser.json` |
| 本地 HTTP 兼容 | PASS | 预加载 Mock 的真实路由对旧形状、v2 通用与 v2 JD 联调均返回 HTTP 200。JD 联调明确校验展示预览后才修改简历。 `legacy-http.log`、`v2-generic-http.log`、`rewrite-mock-server.log` |
| Vercel 和真实模型 | BLOCKED | 本轮无平台验收与真实计费调用授权。验证 Vercel 实际时限、代理断连以及提供商行为需要平台权限，进行真模型质量评估需要用户授权和合成样本 |
| 完整 R0 矩阵 | NOT COVERED | 按范围抽查相关用例，原始 84 项结果继续保留 |

客户端和后端用可控的短计时分别触发超时，并校验配置传入 25 秒和 20 秒。最初浏览器试跑有两项因删除控件选择器同时匹配多个模块而失败，修正为工作经历区内定位后最终 16 项通过。

复跑命令从对应仓库根执行。静态预览与 Mock 后端应在独立终端启动。

```bash
# resume
npm start -- 3100
node --test tests/cvflow-r2a/field-edits.mjs tests/cvflow-r2a/browser.mjs
node tests/cvflow-r1b/draft-lifecycle.mjs
CV_AUDIT_CASES=crud,01-zh,02-en,05-reordered,07-photo,joined-local \
CV_AUDIT_JOINED_ORIGIN=http://127.0.0.1:3104 node tests/cvflow-r0/browser-audit.cjs
python3 tests/cvflow-r0/inspect-exports.py

# rewrite
node --test tests/cvflow-r2a/contract.mjs
SILICONFLOW_API_KEY=synthetic-local-mock node --require ./tests/cvflow-r0/local-model-mock.cjs \
  ./node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3104
```

运行日志和导出证据在 `/workspace/cvflow-r2a/evidence/`。前端纯函数覆盖条目重排，浏览器覆盖现有模块拖拽。测试浏览器只通信于本地站点或拦截脚本，后端 Mock 只接收合成请求。

## 7. 缺陷状态及后续事项

| 项目 | 本轮结果 | 后续事项 |
| --- | --- | --- |
| D03 | PASS。确认写回、冲突字段跳过、文档隔离和安全撤销均通过相关测试 | R2B 单模块入口复用同一写回链 |
| D04 | PASS。两端严格结构及范围校验，字段与稳定 ID 白名单，拒绝解析回退 | 文字内部事实无法靠结构校验判断。后续人工效果评估归 F07 |
| D13 | PASS。本地验证取消、等待时限、HTTP/模型分类、错序隔离和显式重试 | 发布前核实 Vercel 限制和取消传播，生产限流和配额归 R2B |
| D05、D06、D12 剩余部分及 F01/F04/F07 | 保留后续归属 | R2B 处理正式告知、隐藏模块发送、日志/访问防护、路由配置、JD 提示、单模块与效果评估 |
| 导出、标题、照片、移动端 | 保留历史结果 | R3A、R3B、R3C、R4 依现有路线 |

本轮未暂存、提交、推送、创建 PR、合并或部署，未调用真实计费模型，未进入 R2B。
