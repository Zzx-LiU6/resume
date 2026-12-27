# CVFlow R3A 实施与验收报告

**封版建议 B（有非阻塞遗留，待用户审核）。** D15、D16、F05 的 R3A 实施与本地验收通过。已知导出布局与平台风险留在对应后续轮次。

## Git 基线

| 仓库 | 原工作区 `work` 的 HEAD | 最新 `origin/main` 与实际基线 | 工作区是否过期 | 检出方式 |
| --- | --- | --- | --- | --- |
| `Zzx-LiU6/resume` | `e24e78a5caa050912f245055248f72f6b2dcdfb9` | `9dd5a70e3757add0b017e5b4991faa8fb64760fe` | 是，原 HEAD 与 main 不同 | `/workspace/resume-r3a` 独立 HTTPS clone，执行 `git fetch origin` 后由 main 创建分支 `cvflow-r3a` |
| `Zzx-LiU6/rewrite` | `0750a488dbfa81e91601997495d6834cf580b407` | `dc3766693f7e0db2e84c1c3be4660527d02fdc00` | 是，原 HEAD 与 main 不同 | `/workspace/rewrite-r3a` 独立 HTTPS clone，执行 `git fetch origin` 后保持 main，只读核对 |

GitHub 确认两个 R2B PR 已合并至 main，合并 SHA 分别等于上述远端基线。两个原工作区在核对前均干净，仍保留原分支、HEAD 与远端。后端本机 Mock 从已核验的后端 SHA 用 `git archive` 导出到隔离运行目录。前后端的 `lib/ai-contract.ts` 通过逐字节比较。[前端 PR #6](https://github.com/Zzx-LiU6/resume/pull/6) · [后端 PR #4](https://github.com/Zzx-LiU6/rewrite/pull/4)

## 标题与语言

可配置的九个固定模块为自我介绍、教育背景、工作经历、实习经历、校园经历、项目经历、专业技能、荣誉奖项、自我评价。每个模块的编辑折叠面板内有原生 **标题设置**，可用键盘打开并依序访问当前语言的标题输入、恢复默认和显示模块标题开关。个人信息区域有独立的出生年月开关。

- 中英文分别保存在模块稳定 ID 下。当前语言的空值或纯空白按原系统标题展示。恢复默认仅清除当前语言的标题。标题显隐跨语言共用，默认显示。
- 模块整体隐藏时从展示排除。仅关闭标题时，正文、条目和日期照常显示，标题分隔线和标题占用空间同时省去。编辑面板和模块管理始终使用系统名称。
- 自定义标题按纯文本展示。输入和草稿校验均限制 48 个 UTF-16 代码单元，允许常见中英文标题。预览可折行，PPTX 长标题按标题栏宽度下调字号，防止普通标题挤占正文。投影压缩标题内部空白，原始输入保存在草稿。
- 系统标题沿用现有双语字典，语言切换更新编辑器文案、无障碍标签、页面语言及 PPTX 文件名。日期共享格式，中文如 `2023年2月` 和 `至今`，英文如 `Feb 2023` 和 `Present`。起止只写一端时仅展示已有端点。项目成果的输出标签统一沿用编辑器字段含义，内部字段名继续为 `skills`。用户输入的内容与专名原样保存。
- 出生年月沿用既有 `personal.birthDate`，默认关闭。开启时仅展示有效年月，沿用同一日期规则。关闭或缺值时个人信息区省略该项。AI 润色继续使用 v2 白名单，标题及出生年月留在本地。

## 共享展示规则

| 模块 | 一条可显示内容的条件 |
| --- | --- |
| 自我介绍、自我评价 | 去除首尾空白后仍有正文。 |
| 教育背景 | 学校、专业、学位、绩点、课程或有效日期区间任一项。 |
| 工作、实习、校园经历 | 组织、职位、有效日期区间或任一非空要点。 |
| 项目经历 | 名称、角色、有效日期区间、简介或成果任一项。 |
| 荣誉奖项 | 奖项名称、颁发机构或有效月份任一项。 |
| 专业技能 | 名称或描述任一项。 |

勾选“至今”是一个有效的当前状态，即使起始月为空也可单独显示。空字段、空要点及无有效字段的条目从展示投影中省略。没有有效条目的模块也省略，用户之后补写内容时按原模块开关恢复。两侧都有字段才加入分隔符。正文去除首尾空白，保留内部换行和段落，工作等经历仍按每条要点只添加一枚项目符号。

`projectResume` 输出可见、有效且已解析语言的内容。预览直接渲染该投影，PDF 打印同一 DOM。两种 PPTX 版式共用一个文本渲染循环，生成原生可编辑文本框。投影不会修改原始数据或模块开关。PPTX 的固定页面、已知问题和后续验收边界见末节。

## 草稿、备份与 AI

- 保持存储键 `cvflow.resume.draft.v1`、`schemaVersion: 1`、现有时间戳和状态信封。合法旧 v1 草稿及 JSON 通过原严格结构校验，缺失的 `sections[].title` 和 `showBirthDate` 由编辑与投影分别按原标题可见、出生年月关闭解释。启动时先读取并校验存储，再启用编辑。无改动读取不触发重新保存，以免空白默认状态覆盖原草稿。
- `title` 存在时要求完整的 `zh`、`en` 文本及布尔 `visible`，并检查字符长度。出生年月开关存在时必须为布尔值。原有严格校验、损坏数据反馈、原记录保留和覆盖确认继续生效。废弃键 `resume_editor_draft` 不参与恢复。
- 新配置随现有草稿编辑入口自动保存、手动保存、刷新恢复和 JSON 往返。跨标签页冲突暂停自动保存并保护未存编辑。保留设置的新建操作沿用当前快照配置并清空正文和个人信息。恢复默认的新建使用系统缺省值。原有确认、可选备份、原子替换及失败保护由原生命周期处理。
- AI 请求、JD、建议预览、应用与撤销沿用 R2A/R2B。关闭标题不改变正文资格，隐藏整个模块或没有可润色字段则按现有规则排除。标题与出生年月没有进入请求契约。额度及后台等待问题已记录在迭代路线。

## 文件清单

| 路径 | 用途 |
| --- | --- |
| `app/layout.tsx`、`app/page.tsx` | 初始化并同步页面语言，写入草稿偏好，连接两条导出路径。 |
| `components/resume/edit-panel.tsx`、`fields.tsx`、`section-manager.tsx`、`toolbar.tsx` | 标题入口、出生年月开关，模块管理、工具栏、日期、照片、删除及导出文案。 |
| `components/resume/resume-preview.tsx` | 渲染已解析的内容、条件标题及保留换行的正文，并由现有 PDF 打印入口复用。 |
| `lib/resume-types.ts`、`resume-draft.ts`、`resume-display.ts` | 新偏好类型与严格校验，现有双语字典，共享内容投影。 |
| `lib/export-ppt.ts` | PPTX 单栏和分栏使用共享内容，保留可编辑文本、标题线和原布局范围。 |
| `tests/cvflow-r3a/README.md`、`browser.mjs`、`inspect-exports.py` | 复现步骤、A–F 浏览器覆盖及真实文件、XML、渲染验收。 |
| `tests/cvflow-r1b/draft-lifecycle.mjs` | 更新英文切换后的模块及开关选择器，原有断言照常执行。 |
| `docs/cvflow-r0/迭代需求与开发路线.md`、本报告 | 归档生产观察、R4 后续需求和 R3A 验收。历史 R0 到 R2B 的报告及证据保留。 |

## 生产验收与后续归档

迭代路线区分 R2B 的自动化验收、用户生产测试和待确认项。用户观察包括两轮实际模型调用、三种润色使用场景及隐藏自我介绍后的 Network 请求范围。生产空白限制、建议应用、撤销和自动保存仍缺完整专项复测。504 根因待确认，两版之后均恢复，诊断 Hotfix 暂不合并，跨实例限流仍为遗留风险。

F07 补双向事实保真，F08 撤销与恢复、F09 工作台宽度、F10 润色范围摘要及 D22 后台等待纳入 R4。D07、D08 补普通简历的用户生产证据，R3B 验收同时覆盖普通样本和 R0 长样本。[迭代需求与开发路线](迭代需求与开发路线.md)

## 复现命令

前端由 `npm start -- 3100` 提供静态生产产物。Chromium 通过 `CV_AUDIT_CHROMIUM=/usr/bin/chromium` 选择，Playwright 由独立工具目录提供。用例使用合成文本和联系方式，AI 通过浏览器拦截或本地后端的模型 Mock，没有真实付费请求。

```sh
npm ci --cache /workspace/scratch/npm-cache --no-audit --no-fund
npm run lint
NEXT_TELEMETRY_DISABLED=1 npm run typecheck
NEXT_TELEMETRY_DISABLED=1 npm run build
node --test --test-reporter=tap tests/cvflow-r3a/browser.mjs
python3 tests/cvflow-r3a/inspect-exports.py "$CV_AUDIT_OUTPUT"
node tests/cvflow-r1b/draft-lifecycle.mjs
node --test --test-concurrency=1 tests/cvflow-r2a/field-edits.mjs tests/cvflow-r2a/browser.mjs tests/cvflow-r2b/browser.mjs
git diff --check
```

本地后端从已核验的 SHA 另行导出，用合成占位值和既有预加载 Mock 启动在 `127.0.0.1:3104`。前端开发入口使用 `NEXT_PUBLIC_CVFLOW_REWRITE_URL=http://127.0.0.1:3104/api/rewrite` 启动在 `127.0.0.1:3101`。

```sh
CV_AUDIT_FRONTEND=http://127.0.0.1:3101 CV_R2B_DIRECT_ORIGIN=http://127.0.0.1:3104 \
  node --test --test-name-pattern='configured client' tests/cvflow-r2b/browser.mjs
CV_AUDIT_CASES=joined-local CV_AUDIT_JOINED_ORIGIN=http://127.0.0.1:3104 \
  node tests/cvflow-r0/browser-audit.cjs
```

## 实际验收结果

证据位于 `/workspace/cvflow-r3a-evidence`。首次并行浏览器运行受云环境资源争用影响，部分新用例也沿用了切换语言或模块显隐前的定位。串行复跑使用修正后的选择器。首轮 npm 使用默认缓存目录失败，换用工作区缓存后完成干净安装。

| 组别 | 实际结果及覆盖 | 证据 |
| --- | --- | --- |
| A–F R3A 浏览器 | 9 项通过。含标题两种语言独立切换、复位、空白、特殊字符及长度，键盘焦点，整模块显隐，初始全空、部分条目、出生年月开关、合法旧备份与非法新字段、手动与自动保存、刷新、冲突、新建、Mock 请求和 390px 冒烟。 | `r3a-acceptance.log`，`exports-final/mobile-390.png` |
| E 真实文件 | 三组通过。中文分栏与英文单栏出生年月开启，英文单栏另有关闭样本。实际 PDF 各 1 页，实际 PPTX 各 1 张，包含原生可编辑的文字段落。核对了应展示及应排除字段、英文与中文日期、标题线、段落及出生年月。 | `exports-final-inspection.log`，`exports-final/export-inspection.json`，`exports-final/rendered/` |
| F R1B 生命周期 | 14 项通过，包括废弃键、手动和自动保存、读写异常、导入导出、跨标签页冲突、新建和浏览器崩溃恢复。 | `r1b-regression-final.log` |
| F R2A/R2B 原有静态站点回归 | 26 项通过。安全确认、冲突跳过、撤销、自动保存、隐藏和空字段排除、全局及单模块范围、JD 和超时回归。CORS 用例按环境条件在静态跑次跳过。 | `r2-regression-final.log`，`r2/browser-r2a-results.json` |
| F 本地后端联调 | 2 项通过。浏览器按配置向本地 rewrite 发出实际 CORS 单模块请求，返回 HTTP 200、允许来源及建议。JD 定向经同一个本地 Mock 后端返回 HTTP 200，确认后应用建议。 | `r2b-cors.log`，`ai-joined-local.log`，`mock-rewrite-server.log` |
| F 工程 | `npm ci`、Lint、独立类型检查、生产构建及 `git diff --check` 通过。 | `npm-ci.log`，`lint-final.log`，`typecheck-final.log`，`build-verified.log`，`worktrees.log` |

Chromium PDF 按内容流提取文本，LibreOffice 渲染 PDF 按空间顺序提取文本，以处理两种工具对混排文字间距的差异。另查看两种输出的渲染图。PPTX 联系方式改用纯文本，修复验证中发现的中文地点随图标渲染时不可见的问题。最终中文地点、出生年月、隐藏标题的正文和分段文本均可见。

## 验收边界与遗留

- R3B 仍处理 PDF 空白首页、深色主题打印可读性、长文本溢出及跨页布局。普通简历生产观察与历史极端样本已列入路线。
- R3C 仍处理 PPTX A4 尺寸、分页、形状越界、照片、导入模块失败反馈与依赖安全专项。布局仍使用现有固定单页，恢复展示原先漏掉的内容后，长样本仍可能超出画布。此次以 Chromium 和 LibreOffice 检查输出，原生 Microsoft PowerPoint 和其他查看器未在本轮覆盖。
- R1B–R2B 旧数据可导入 R3A。旧前端的 v1 严格校验可能拒绝包含 R3A 新字段的备份，使用这些设置的备份应由 R3A 及之后的兼容版本读取。
- R4 交互、系统拖拽键盘支持、极窄屏、各生产平台状态、真实模型保真及完整 R0 84 项矩阵均留在既有阶段。当前范围覆盖 390px 的基本编辑和导出菜单、目标导出样本及本地 AI 和草稿回归。


## 最终工作区状态

两处原工作区仍在原 SHA 的 `work` 分支，均干净。后端核对工作区位于远端 main 的 SHA，保持干净。前端开发分支 `cvflow-r3a` 的 HEAD 仍等于最新 `origin/main`，保留 12 个已跟踪文件的修改及 5 个新增文件以供审核。两仓在验收后再次查询远端 main，SHA 与开始时一致。变更范围限前端 R3A 功能、专项回归及路线归档，未发现范围外修改。平台配置、依赖、AI 契约及提示词沿用既有版本。仓库操作止于本地未提交改动，等待用户审核，不进入 R3A Close 或 R3B。[工作区与基线证据](/workspace/cvflow-r3a-evidence/worktrees.log)

## R3A Close 项目所有者决议

项目所有者正式接受 B 级验收结论，并授权提交、推送和创建指向 `main` 的 PR。收尾核对的前端基线仍为 `9dd5a70e3757add0b017e5b4991faa8fb64760fe`。收尾仅补记决议，沿用上文的实施验收证据。R0 原始 84 项判定保留。

- R3B 处理 PDF 空白首页、深色主题可读性和分页。启动时先重新执行 `git fetch origin`，核对 R3A PR 的合并状态以及合并结果已进入最新 `origin/main`，再以该远端提交建立独立的 R3B 基线。
- R3C 处理 PPTX A4 尺寸、照片、内容分页、越界与依赖安全。
- F08、F09、F10、D22 及其他交互问题留至 R4。
- D06 保持 PARTIAL，F07 的真实模型事实保真改善保持 BLOCKED。平台防护、跨实例限流及模型效果沿用既有生产验收边界。
- 旧版前端可能拒绝包含 R3A 新字段的备份。该限制保留，旧版前端的读取机制沿用原实现。

提交后进入 PR 审核阶段，合并及发布由项目所有者另行决定。
