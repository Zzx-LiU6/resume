# CVFlow R2B 实施与验收报告

**本地验收 B，可进入收尾。** 当前实现覆盖单模块润色、最小外发、提示词保真约束、活动路由及实例防护。D06 仍为 PARTIAL。可靠跨实例限流、每日配额、实际生产费用上限及真实模型质量须单独验证。

## 1. Git 与工作区

| 仓库 | 云环境初始 HEAD（`work`） | 最新服务器 main、`origin/main` 和开发基线 |
| --- | --- | --- |
| resume | `842e42e1c003ad5e5e9e540722ce5d001ffd6b0a` | `d852d9a162cec910454a38187d460f626b6439da` |
| rewrite | `61068fe9a3ccca9f55d6de8180fe24d710b767b7` | `0d18e82fce54ed278c81d8c726e495971a134d37` |

原工作区均落后且干净。分别核对远端、分支及 HEAD 并执行 `git fetch origin`。前端 #2–#5、后端 #1–#3 均为 MERGED，基线分别是前端 #5、后端 #3 的合并提交。分别在 `/workspace/cvflow-r2b/resume` 和 `/workspace/cvflow-r2b/rewrite` 独立检出。在比较 HEAD、`origin/main` 和服务器 SHA 完全一致后创建 `feat/r2b-ai-governance`。原工作区仅更新远端跟踪引用，分支、HEAD 和工作文件保留，最终仍干净。 [resume #5](https://github.com/Zzx-LiU6/resume/pull/5) · [rewrite #3](https://github.com/Zzx-LiU6/rewrite/pull/3)

两仓开发 HEAD 仍在起始 SHA，本轮成果均为未暂存的工作区变更。未改依赖或锁文件、R1B 持久化结构及 R0 原始历史判定，也未提交、推送、建 PR、部署、访问真实计费模型或进入 R3A。

## 2. 产品交互、网络与隐私

- 全局润色只收集当前可见模块的白名单原文。展开自我介绍、自我评价、工作、实习、项目、技能的编辑区可润色当前模块。单模块请求只包含本模块已填写的白名单目标。空白范围本地提示，不发请求。教育、校园、荣誉、个人信息没有入口。
- 全局与单模块共用 JD 和同一活跃请求。JD 去掉首尾空白后为空即普通润色，否则定向。入口附近有双语模式和隐私说明，等待及预览期间显示本次实际模式和目标范围。JD 输入上限 16,000 个字符单位，原 v2 校验继续生效。
- 模块在请求中或预览时隐藏，则标记该次请求排除该模块，即使重新显示，同一批建议也保持排除。仍可见且无冲突的建议可应用，预览和确认反馈标明跳过原因。重新显示后可主动发起新请求。已经发送的数据无法撤回。
- 两端契约文件内容一致，v2 网络体仍为 `{version,requestId,mode,lang,jd,targets}`，目标仅含模块、稳定 ID（适用时）、字段和值。新版不发送姓名、联系方式、照片、整份简历、排版状态、隐藏或无关模块及备注快照。自由文本和 JD 可能包含用户自行写入的个人信息。
- 本地编辑不会自动上传，AI 文本及 JD 会经 CVFlow 后端送至 SiliconFlow。JD 保留在当前页面内存，不进入草稿、备份、简历区域、PDF 或 PPTX。应用和撤销复用 R2A 校验、冲突保护、文档代次与单次撤销，沿用 R1B 保存机制。
- 两仓活动路径无 JD、整份简历、模型正文、服务密钥或含用户内容的异常堆栈日志。已审计并移除前端历史开发路由及后端无独立配置与仓库内调用的嵌套示例。旧协议继续执行相同的服务端白名单、日志与限额。旧请求缺少显隐信息，无法对这些旧客户端提供隐藏模块保证。平台或提供商自身日志和数据留存未验证。

## 3. 路由、配置与防护

Cloudflare Pages 仍发布静态 `out/`，Vercel 后端使用根目录 `POST /api/rewrite`。前端 `NEXT_PUBLIC_CVFLOW_REWRITE_URL` 在构建时读取，缺省仍为 `https://rewrite-psi.vercel.app/api/rewrite`。配置错误时前端停止发请求。允许 HTTPS 或本机 HTTP，排除 URL 凭据、查询和片段。前端省略浏览器凭据并拒绝重定向。后端 `SILICONFLOW_API_KEY` 仅为服务端秘密，样例留空。

| 层次 | 已实施 |
| --- | --- |
| 方法与格式 | POST 接受 JSON UTF-8（可带 charset），拒绝其他类型或压缩编码。OPTIONS 校验预检方法及请求头，其余标准路由方法返回 405 |
| 浏览器来源 | 默认仅允许 `https://cvflow.pages.dev`，明确配置可追加精确来源。开发模式允许 loopback。已允许来源的错误响应也携带 CORS 头。没有 Origin 的非浏览器调用仍可用 |
| 入站限制 | 复核旧有目标数（200）、文本与 JD（16,000 单位）、子项数量及 ID 长度。声明长度超限立即拒绝，实际请求流分块累计至 256 KiB，超限取消读取，4 秒读取截止。越限在调用模型前拒绝 |
| 模型限制 | 序列化输入至多 64 KiB，`max_tokens` 设 4096，响应流至多 256 KiB。保留模型、温度与 JSON 模式，模型调用与响应读取上限仍为 20 秒，浏览器仍为 25 秒，不自动重试 |
| 实例保护 | 每个 warm 实例默认每分钟 12 次模型调用、并发 2，变量可调。429 返回 `Retry-After`，拒绝不触发模型，失败或取消释放并发槽。配置无效时拒绝调用。计数不依赖来源或任何用户标识头 |

CORS 只约束浏览器，公开匿名调用可以绕开浏览器边界。实例计数重启即清空，多实例各自计数，固定窗口边界可能集中放行。应用未读取 `X-Forwarded-For`、`Referer` 或任意客户端提供的代理头来发放额度。Vercel 是否提供可靠代理标识及当前 Hobby 项目是否具备适用的防火墙规则、生产有效时限和账单控制，需有权限的项目所有者核对。公开文档从当前执行环境不可达，GitHub 的 deployments API 返回 403。已合并 R2A PR 的预览检查只能说明当时前端 Cloudflare Pages 通过，两仓 Vercel 预览失败；这些状态不足以判定当前生产部署。SiliconFlow 的模型费率、可用预算功能及账户策略未核实。

**建议起步阈值（未启用为全局策略）**

| 目标 | 建议 | 依赖与成本 |
| --- | --- | --- |
| 入口频率 | 针对 `POST /api/rewrite` 按平台可信客户端标识 3 次/60 秒。先观察共享出口误伤 | 核实 Vercel Firewall 当前 Hobby 权益与可配置的速率维度。须核对代理覆盖语义、直连绕行、规则计费及 429 回包后再启用 |
| 每访客额度 | 20 次/UTC 日。额度标识由可信网关产生，应用拒绝自行声明的身份 | 若现有平台不能持久聚合，需批准支持原子 TTL 计数的托管存储或网关。确认免费额度、超额成本和保留期。没有账户体系时仍有共享 IP 或更换网络限制 |
| 全站与并发 | 初始评估 200 次/日、全站 4 个并发槽。以预算及真实平均 token 用量校准 | 跨实例需要中央原子计数与并发租约，超额拒绝。先查 SiliconFlow 项目/密钥预算、阈值告警及是否为硬截止，再决定是否需要批准外部设施 |
| 费用 | 初步按输入 token × 输入费率 + 输出 token × 输出费率核算，另计可能的缓存定价和平台费用 | 公开匿名流量可能在多个实例持续产生费用。取消传递、账单到账延迟、当前费率和硬限额均待有权限核实 |

## 4. F07 质量评估与发布

提示词要求保留语言、事实、所有权与个人贡献层级。用语示例覆盖协助不升级为主导、录入不升级为分析、整理不升级为体系建设、简单原型不升级为独立流程设计。定向润色仅允许调整受原文支持的重点。无安全改写空间可省略对应建议。结构验证可自动检查 JSON、ID、范围、句位和原空白保护。句内新增事实、贡献升级、流畅度、专业度、JD 相关性与过度润色需人工判断。

复用 [合成基础样本](../../tests/cvflow-r0/fixtures/ai-evaluation.json)，增加 [五个中英文事实保真样本及评分标准](../../tests/cvflow-r2b/f07-evaluation.json)。真实 A/B 对照建议在获得授权后以相同模型、配置和合成样本比较两版提示词，最多 10 次（5 份 × 2）。建议每次输入 1,500 tokens、输出 500 tokens 作为测试估算，共约 15,000 / 5,000 tokens，再按授权时当前每百万输入、输出单价分别乘以 0.015、0.005，另留重测预算。该调用未执行。人工盲评优先记录事实及贡献升级，之后评表达是否更清晰。用户已有样本中的日期为人工填写，本轮不作为 AI 润色失败证据。

建议先发布后端，验证生产 allowed origins、预检、旧协议、429、Vercel 有效时限及 Mock/授权检查，再发布前端确认默认地址和活动 v2。在 R2A 后端上，新前端的 v2 可工作，但该后端缺少 R2B 限额与限流。新后端对生产来源旧前端保留旧包装并执行本轮防护。先回滚前端再回滚后端。旧协议撤除需确认旧静态页面及缓存退场并获得项目所有者授权。

## 5. 验收与复现

| 项目 | 结果与证据 |
| --- | --- |
| 工程 | 两仓 `npm ci --cache /workspace/cvflow-r1a/npm-cache --no-audit --no-fund`、`npm run lint`、`npm run typecheck`、`NEXT_TELEMETRY_DISABLED=1 npm run build`、`git diff --check` 通过。两仓契约经 `cmp` 逐字节一致。前端生产产物没有 API 路由 |
| 前端单仓 | R2A 16 项，R2B 10 项。覆盖中英文、六模块、JD、空白、隐私范围、预览取消、显隐冲突、批准后的撤销、清稿/新建/加载/导入等。单仓按设计跳过直接 CORS 用例 |
| 前端直连本地 HTTP | 设置公开变量独立构建静态站，浏览器真实跨站向本地后端完成同一模块请求，拿到允许来源和结果。供应商由本地预加载 Mock 替换。另一组既有 JD 跨仓转发冒烟与旧包装 HTTP 兼容也通过 |
| 后端 | R2A 26 项，R2B 6 项。覆盖 CORS 及预检、方法、编码类型、流量/字段/模型限制、内容日志检查、限流、并发释放、旧协议及超时 |
| 持久化 | R1B 14 组，含崩溃恢复。磁盘空间不足中断最后一组后，释放本轮构建缓存，补跑崩溃恢复通过 |
| R0 相关 | CRUD、普通中英文各一份 PDF/PPTX 和 Mock 联调共 4 项冒烟。PDF/PPTX 实际解包检查，已知 PPTX 尺寸与中英问题保留原判定。未重跑完整 R0 |
| 生产及模型 | BLOCKED。未访问生产模型、平台防火墙或计费后台。跨实例限流及全局预算未实现，效果需模型实测和人工评审 |

日志在 `/workspace/cvflow-r2b/evidence/`。主要文件为 `resume-regression-final.log`、`resume-direct-final.log`、`rewrite-tests.log`、`resume-r1b.log`、`resume-r1b-crash.log`、`resume-r0.log`、`exports/export-inspection.json` 和 `mock-server.log`、`legacy-http.log`。较早的浏览器/导出尝试遇到磁盘不足；清理本轮生成的缓存后重新验证。单仓与跨站用例用不同运行模式，有意跳过对方模式的浏览器用例。

```sh
# 两仓同级
cmp resume/lib/ai-contract.ts rewrite/lib/ai-contract.ts

# rewrite
node --test tests/cvflow-r2a/contract.mjs tests/cvflow-r2b/guards.mjs
SILICONFLOW_API_KEY=synthetic-local-mock REFINE_ALLOWED_ORIGINS=http://127.0.0.1:3100 \
  node --require ./tests/cvflow-r0/local-model-mock.cjs ./node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3104

# resume 默认静态构建，独立终端启动 npm start -- 3100
node --test --test-concurrency=1 tests/cvflow-r2a/field-edits.mjs tests/cvflow-r2a/browser.mjs tests/cvflow-r2b/browser.mjs
node tests/cvflow-r1b/draft-lifecycle.mjs
CV_AUDIT_CASES=crud,01-zh,02-en,joined-local CV_AUDIT_JOINED_ORIGIN=http://127.0.0.1:3104 node tests/cvflow-r0/browser-audit.cjs
python3 tests/cvflow-r0/inspect-exports.py

# resume 用本地 endpoint 重建，静态服务指向新产物
NEXT_PUBLIC_CVFLOW_REWRITE_URL=http://127.0.0.1:3104/api/rewrite npm run build
CV_R2B_DIRECT_ORIGIN=http://127.0.0.1:3104 node --test tests/cvflow-r2b/browser.mjs
```

## 6. 逐项结论与变更清单

| 项目 | 结论 |
| --- | --- |
| D05 | PASS（新版应用路径），旧客户端显隐限制及平台/模型留存待核实 |
| D06 | PARTIAL，流量与模型调用边界、CORS 和实例 429 已通过本地验证。可靠平台限流、日配额及全站费用控制未实现 |
| D12 剩余 | PASS（本地），静态默认 URL 和可配置直连验证通过，遗留重复入口清理，线上仍要验证发布环境 |
| F01、F02（AI） | PASS（本地双语、模式和隐私告知） |
| F04 | PASS（单模块请求、安全应用、冲突、撤销与草稿生命周期） |
| F07 | 评估体系、样本、提示词与结构测试已交付，真实模型质量 BLOCKED |

前端变更 18 个文件。交互为 `app/page.tsx`、`components/resume/{ai-request-settings,ai-suggestions,edit-panel}.tsx`、`components/resume/use-ai-rewrite.ts`、`lib/{ai-edits,rewrite-url}.ts`。移除旧 `app/api/rewrite/route.ts` 和其唯一使用的 `lib/resume-schema.ts`。配置、文档与验收为 `.env.example`、`README.md`、`docs/cvflow-r0` 下本报告及开发路线、`tests/cvflow-r2a/{browser,field-edits}.mjs`、`tests/cvflow-r2b/{README.md,browser.mjs,f07-evaluation.json}`。

后端变更 10 个文件。活动入口为 `app/api/rewrite/route.js`、`lib/{rewrite-guards,rewrite-prompt}.js`，移除 `siliconflow-api/app/api/rewrite/route.js`。其余为 `.gitignore`、`.env.example`、`README.md`、`tests/cvflow-r2a/contract.mjs` 与 `tests/cvflow-r2b/{README.md,guards.mjs}`。证据单独保存在工作区，生成样本及日志未加入仓库。

## 7. Close 发布前人工核对

- [ ] 先合并并部署 rewrite。核对现有生产域名和允许来源，确认 `https://cvflow.pages.dev` 可完成 OPTIONS、POST 和错误响应。额外来源仅在确有需要时配置。使用合成样本确认旧协议包装及同等输入和实例限制，发放计费调用授权后方可使用真实模型。
- [ ] 在 Vercel 核实生效执行时限、取消传播与可用的平台防火墙。D06 仍为 PARTIAL。实例限流不提供跨实例限流、可靠每日访客配额或全站费用硬上限。没有 Origin 的直接请求仍能调用公开 API。
- [ ] 核实 SiliconFlow 账户预算、告警和硬截止能力。F07 真实模型事实保真改进仍为 BLOCKED，需授权后按合成样本人工复验。
- [ ] 后端兼容与来源验证完成后，再合并并部署 resume。旧协议无法识别隐藏模块，继续记录差异并在旧客户端退场后评估清理。

Close 仅补充发布核对清单。两仓基线、完整待提交差异、契约文件及已有证据均已复核。未修改实现或测试代码，复用第 5 节的本地测试结果。
