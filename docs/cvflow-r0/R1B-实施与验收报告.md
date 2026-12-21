# CVFlow R1B｜草稿生命周期与 JSON 备份

**结论 A，通过，可进入收尾。** D01、D02、F02 持久化部分和 F03 当前版本功能已经实现。14 组 Chromium 专项测试全部通过，编辑、预览、常规 PDF/PPTX 以及本地 Mock 联调无新增退化。原始 R0 判定与 R1A 报告保留。

## 1. Git 基线

| 仓库 | 原云环境 `work` 初始 HEAD | 最新远端 `main` 与实际基线 | 工作分支 |
| --- | --- | --- | --- |
| [resume](https://github.com/Zzx-LiU6/resume) | `842e42e1c003ad5e5e9e540722ce5d001ffd6b0a` | `f23e8e3eb354a387279f5644a12cd26267aa7fb8` | `fix/r1b-draft-lifecycle` |
| [rewrite](https://github.com/Zzx-LiU6/rewrite) | `61068fe9a3ccca9f55d6de8180fe24d710b767b7` | `0750a488dbfa81e91601997495d6834cf580b407` | `verify/r1b-mock-baseline`，仅验证 |

两仓初始工作区均干净，HEAD 均落后。先在原检出核对分支、HEAD、HTTPS 远端地址和状态，并执行 `git fetch origin`。GitHub 显示四个 PR 均已合并至 `main`，R1A 合并提交即本轮读取的远端 SHA。分别重新克隆到 R1B 目录，再执行 `git fetch origin`，验证独立检出的 HEAD、`origin/main` 与服务器的 `refs/heads/main` 完全一致，也验证 R0-B 合并提交是祖先。随后建立分支。原工作区仅更新 Git 的远端跟踪引用，原分支、HEAD 与工作文件保持原样。[resume R0-B](https://github.com/Zzx-LiU6/resume/pull/2) · [resume R1A](https://github.com/Zzx-LiU6/resume/pull/3) · [rewrite R0-B](https://github.com/Zzx-LiU6/rewrite/pull/1) · [rewrite R1A](https://github.com/Zzx-LiU6/rewrite/pull/2)

## 2. 范围与文件

| 文件 | 变更 |
| --- | --- |
| `app/page.tsx`、`components/resume/edit-panel.tsx` | 页面统一持有快照，移除编辑区域中旧的手动草稿逻辑和已停用的自动保存。旧编辑器无一键清空入口，本轮增加独立新建。AI 正常回写仍走原字段行为，替换文档或清稿时阻止已经在途的旧编辑写入。 |
| `lib/resume-draft.ts`、`components/resume/use-resume-draft.ts`、`components/resume/draft-controls.tsx` | 新增严格版本格式、生命周期和冲突控制、中英文草稿与备份界面。 |
| `tests/cvflow-r0/browser-audit.cjs`、`additional-browser.cjs`、`runtime.cjs`、`fixtures/draft-v1.cjs`（位于 R0 测试目录） | 复用合成数据与现有浏览器运行器，使草稿夹具、按键名和照片选择器匹配当前版本。 |
| `tests/cvflow-r1b/{.gitignore,README.md,draft-lifecycle.mjs}` | 专项场景、运行说明与产物目录忽略规则。 |
| `README.md`、`docs/cvflow-r0/迭代需求与开发路线.md`、本报告 | 用户操作与存储限制，删除不准确的“数据 0 上传”表述，落实 A+ 及当前版本约定。 |

仅改动前端。后端代码、API 请求响应格式、依赖与锁文件、PDF/PPTX 渲染器、图片处理流程、R0 原报告及其 84 项判定均与基线相同。[历史报告](审计报告.md) · [开发路线](迭代需求与开发路线.md)

## 3. 持久化格式与字段

- 新键 `cvflow.resume.draft.v1`。本地记录为 `{schemaVersion: 1, savedAt, state}`，备份为 `{schemaVersion: 1, exportedAt, state}`。时间使用 ISO 8601 UTC。原 `resume_editor_draft` 不参与新版读写或删除。
- `state.data.personal` 包含姓名、性别、出生年月、电话、邮箱、城市、求职意向、照片 Data URL。内容还包含自我介绍与自我评价、教育、实习、工作、校园、项目、荣誉及技能的全部字段。经历中的时间、至今标识、描述及条目 ID 随内容保存。
- `state` 同时包含 `sections` 的顺序与可见性、`themeId`、`layout`、`lang`、`fontScale`、`showPhoto`。JD、AI 请求及回写历史、折叠/弹窗/拖拽临时状态、API 密钥未纳入格式。
- 恢复、保存和备份共用严格结构。验证完整固定模块集合、列表内 ID 非空且唯一、年月格式、现有主题/语言/布局/字号范围和照片 Data URL 结构，拒绝额外字段。只识别版本 1。JSON 上限 16 MiB，单个照片 Data URL 上限约 15 Mi 字符，普通文本上限 256 Ki 字符，单模块最多 2,000 条、单条经历最多 500 条要点。备份上限与浏览器配额分别计算。

## 4. 状态转换与冲突

| 事件 | 状态与保留规则 |
| --- | --- |
| 初始化 | 静态页水合后读新版草稿，校验完成才开放操作。初次无草稿时显示默认表单，保持存储为空。有效草稿自动恢复、无弹窗、无回写。读取、格式或版本失败会显示原因，存储原值保留。 |
| 用户编辑 | 变更以当前快照为基准，约 1 秒防抖。任务使用执行时最新快照，未改变或最终恢复为同一快照跳过写入。空内容作为有效用户修改。隐藏页面及 `pagehide` 对待写入内容做同步尽力保存。 |
| 手动保存 | 取消待执行的自动保存，验证并立即写入同一个键。确认后可覆盖外部更新或损坏草稿。成功才呈现保存状态和时间，失败保留当前编辑。 |
| 手动加载 | 先读和严格校验，再确认是否舍弃未保存修改，应用前复核读值。取消、无有效草稿或读取失败时保留当前编辑和存储。 |
| 清除 | 确认后仅删除新版键，取消待写入任务，当前表单保留。清除后直接刷新为初始状态，切后台、关闭页面或清除前的异步编辑不会使记录复活。后续主动编辑或手动保存可重新创建。 |
| JSON 导入 | 读文件、检查尺寸与版本并验证完整状态后才确认。确认后取消待写入任务，存储替换成功才应用编辑状态，失败保留原页面和原记录。 |
| 新建空白 | 原生对话框提供取消、先备份再新建、直接新建，默认保留排版。新简历个人字段为空，所有模块清空。检测到备份或存储失败时保留旧简历。成功后刷新仍是新简历。 |
| 跨标签页 | 监听新版键的写入或删除，每次写入/删除前比较最近观察到的原始记录。检测变化时取消自动保存并保留当前编辑，可加载最新、下载当前或明确确认覆盖。清除和确认期间也核对存储。 |

本地存储的终检与写入是分开的浏览器操作。同步写入和事件可以检测常见冲突，跨标签页几乎同时通过检查时仍无强事务保证。页面终止后能恢复浏览器已持久化的最近成功记录，此前的待保存修改可能丢失。JSON 下载以浏览器接收请求为准，应用可以捕获文件构造、Blob URL 等错误，但无法确认用户最后是否保留下载。

## 5. 验收

环境为 Node.js 24.22.3、npm 11.19.1、Chromium 156。两仓锁定安装退出 0。前端 `npm run lint`、`npm run typecheck`、`npm run build` 均退出 0。后端只为本地 Mock 执行锁定安装与构建，未改动源码。静态预览使用 `npm start -- 3100`，后端使用 R0-B 的预加载器和非秘密测试占位符启动在回环端口 3104。通过 Mock 标记确认模型请求已本地替换。

| 专项组 | 结果与覆盖 |
| --- | --- |
| 首次打开、完整恢复、手动加载 | PASS。无草稿不写入，旧键不访问，有效草稿自动恢复且不覆盖，加载取消/确认与完整设置往返正确。 |
| 防抖、手动立即保存和清空字段 | PASS。连续输入仅在防抖后写入，跨周期编辑继续保存，手动合并待写入任务，已保存状态可主动再保存，字段清空及无实际修改的行为符合预期。 |
| 后台、关闭与异常中止 | PASS。触发隐藏和 `pagehide` 验证尽力保存；独立 Chromium 配置在成功写入后经历进程强制终止，重启可恢复。 |
| 异常结构、读取、容量和操作失败 | PASS。损坏、缺字段、错误类型、未知版本拦截；合成读取拒绝、配额不足及清除失败保留当前内容，错误状态不冒报成功，可取得内存编辑的备份。 |
| 清除与新建 | PASS。清草稿保留当前状态，等待、切后台及刷新无复活，后续编辑可重建。新建取消、默认保留/恢复默认排版、先备份、待写入冲突与错误回滚均通过。 |
| 导入导出 | PASS。无草稿仍可导出，含未保存内容及完整设置。取消、非法结构、重复 ID、超尺寸、版本不符及持久化失败均被保护；导出、清空、导入、再导出状态一致。 |
| 两标签页 | PASS。保存、清除、导入、新建均可触发暂停。验证保留两处编辑、取消/明确覆盖、刷新最新以及无事件送达时的写入前核对。 |
| 照片、设置与 AI | PASS。实际照片上传、字号、主题、布局、语言和隐藏偏好保存并恢复。正常 Mock AI 结果进入草稿，替换文档后旧响应未写入。 |

整套专项共 14 组，覆盖上表合并展示的子场景。R0-B 额外抽跑了七类模块 CRUD、普通中文和英文 PDF/PPTX、重排、照片隐藏/显示，以及走实际后端路由的 `joined-local`。受影响的 R0-B 运行器最终 10 项完成，单独复验桌面开发模式及 390px 触屏流程。测试等待水合完成与折叠动画稳定后操作。联调返回 HTTP 200。基础中英文 PDF 与 R1A 样本的尺寸、完整文本及栅格渲染像素一致，两个 PPTX 的页面尺寸和幻灯片 XML 一致；历史 PPTX 尺寸与照片缺失仍归 R3C。未全量重跑 84 项。

```bash
# resume 主目录，前端及本机后端 Mock 已启动
CV_AUDIT_OUTPUT=tests/cvflow-r1b/artifacts node tests/cvflow-r1b/draft-lifecycle.mjs
CV_AUDIT_OUTPUT=tests/cvflow-r1b/artifacts/exports \
CV_AUDIT_CASES=crud,01-zh,02-en,05-reordered,07-photo,joined-local \
CV_AUDIT_JOINED_ORIGIN=http://127.0.0.1:3104 node tests/cvflow-r0/browser-audit.cjs
CV_AUDIT_OUTPUT=tests/cvflow-r1b/artifacts/exports python3 tests/cvflow-r0/inspect-exports.py
```

日志、合成导出与专项 JSON 结果位于 R1B 检出同级的 `evidence/`。测试环境配置和 Mock 启动方式见 [专项运行说明](../../tests/cvflow-r1b/README.md)。

## 6. 后续与结束状态

D01 和 D02 在 R1B 通过，F02 的本地存储范围与限制已有界面和 README 说明，F03 当前快照格式和恢复已通过。浏览器配额可能小于 16 MiB 的备份格式上限，本轮以合成拒写验证保护，未对设备配额承诺固定容量。导出格式内且超出本地配额的在途编辑，可用独立 JSON 备份。旧版数据不迁移。R3A 新增模块标题时应扩展版本格式并补往返测试。R2A/R2B 仍处理同一文档中 AI 的合并冲突、网络治理及隐私说明；R4 仍处理照片校验与压缩。

开发分支保留未暂存的前端改动，后端 Mock 分支与原工作区均干净。未创建 commit 或 PR，未合并、部署或调用计费模型，未开始 R2A。测试服务已停止。
