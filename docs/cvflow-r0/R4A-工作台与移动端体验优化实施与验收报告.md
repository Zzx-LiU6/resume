# R4A 工作台与移动端体验优化实施与验收报告

## 1. 总体结论

**B，核心功能和定向回归通过，产品负责人已批准进入 Close 和 PR 审核。** D18 移动端工作台、F09 桌面分隔线、F14 空白预览引导、F15 草稿入口精简及 Made by LiU 已实施。16 组 R4A 浏览器检查和 9 组 R3C 定向回归通过。Chromium 模拟触屏下，320–430px 的 A4 默认铺满可用预览宽度，工具栏高 100px，首个实际编辑字段的顶部距页面顶端约 401px。两份代表性简历在基线、适应宽度及放大状态生成的 PDF、PPTX 和兼容打印产物通过对照。实体设备、系统软键盘和跨浏览器验收有明确覆盖限制。

## 2. 双仓 Git 基线及同步

| 仓库 | 原检出及 HEAD | 主动 fetch 后的 origin/main | 本轮工作区 |
| --- | --- | --- | --- |
| `Zzx-LiU6/resume` | `/workspace/resume`，`work`，`fc49736f168036d1aadbf3461002c4a340d678f1`，干净 | `d36b78e025f7fffcefa819e49316c2aea05e8a72` | `/workspace/cvflow-r4a` 与 `/workspace/cvflow-r4a-baseline`，均由该提交新建 detached worktree |
| `Zzx-LiU6/rewrite` | `/workspace/rewrite`，`work`，`dc3766693f7e0db2e84c1c3be4660527d02fdc00`，干净 | `dc3766693f7e0db2e84c1c3be4660527d02fdc00` | 原检出只读核对 |

两个远端均指向对应仓库的 GitHub HTTPS。执行 `git fetch origin main:refs/remotes/origin/main`，确认前端原检出落后的两个提交分别为 #12 和 #13。GitHub 确认 #13 已合并至 `main`，合并 SHA 即上表 SHA。另取 `refs/pull/13/head`，得到指定的 `1ebe08169c3c46f1b1029103599002bd3aa156ab`，与 `origin/main` 的文件树对比为空。双仓前置基线 PASS。 [PR #13](https://github.com/Zzx-LiU6/resume/pull/13)

## 3. 原移动端问题及根因

复核 R0–R3C 入库报告、正式工作台、共享展示投影、R1B 草稿状态及 R2B JD/AI 入口、R3B+ D 和 R3C 冻结挂载。基线静态构建复测到整页无横向溢出，预览横向滚动由 `.print-region` 的 `overflow-x-auto` 承担。其子框固定 794px，纸张固定 210mm。手机能看到的纸张横向范围只有容器的 288–398px。工具栏以 flex 多行排列四类外观设置、AI 和导出。320px 的工具栏、JD 和草稿区合计 801px。 [R0 审计](审计报告.md) · [R1B 草稿](R1B-实施与验收报告.md) · [R2B AI 与隐私](R2B-实施与验收报告.md) · [R3B+ D](R3B-plus-D-实施与验收报告.md) · [R3C](R3C-PPTX-导出重构实施与验收报告.md)

## 4. 信息架构与断点

小于 1024px 时，品牌与自动保存状态在首行，外观、AI、分体式导出在次行，其下依次为 JD、草稿操作、编辑／预览 Tab 与对应内容。品牌名称下方显示署名。1024px 起使用桌面双区和现有外观工具栏。以 1024px 为例，左右各 24px 外边距及 20px 拖动区之外剩 956px，默认 440px 编辑区及 516px 预览区，拖动时可保证至少 336px 编辑区、360px 预览区。编辑字段按编辑区自身宽度决定一列或两列。

## 5. 外观 Bottom Sheet

以项目已有 Base UI 依赖的 Dialog 实现，包含标题、遮罩、顶部短横条、关闭和完成。桌面与 Sheet 复用布局、语言、字号和八个主题控件。字号仍为 80%–130%，步长 5%。修改即时写到现有草稿设置。完成按钮用于关闭面板，关闭按钮、遮罩、Escape 均可退出。面板使用动态可视高度、安全区域内边距和内部滚动。默认约 180ms 移动及淡入退场，减少动态效果偏好下无过渡。模拟器验收了中英文 320px 与 667×280px 横屏滚动。

## 6. 编辑／预览 Tab

页面刷新默认编辑。两个区域持续挂载，CSS 控制手机视口显示。可用键盘操作左右箭头、Home、End，也可直接触摸切换。滚过 Tab 后记录各视图的页面位置，返回时恢复可用滚动范围。编辑器、照片、模块展开、字段及任务仍由原组件维护。切换与当前页面滚动记录属于临时工作台状态。

## 7. A4 视觉缩放及导出隔离

ResizeObserver 观察可用宽度和未变换的纸张框尺寸。默认比例取容器宽度除以实际 A4 宽度，上限 100%。舞台宽高同步乘以该比例，长内容重新测量高度。手机可在完整纸张下方的工具栏逐级放大、缩小与恢复适应宽度，只有主动放大时在预览区内可横向平移。

PDF 和 PPTX 继续将冻结快照的共享 `ResumePreview` 直接挂到 `document.body` 下的独立测量节点。工作台的变换层、引导和署名处于该节点之外。兼容打印恢复普通块流并清除工作台缩放，可从编辑 Tab 或放大后的预览 Tab 打印原有排版。

## 8. 桌面分隔线及偏好

分隔线使用 Pointer Events 和指针捕获，有 20px 命中区、分隔符语义、可访问名称和实时比例。拖动范围由 30%–70% 和两侧最小宽度共同约束。支持方向键、Shift 快调、Home / End 和双击重置。指针取消或窗口失焦回到拖动前宽度。组件移除时释放抓取及监听，容器变化重新计算有效宽度。偏好独立保存在 `cvflow.workbench.editor-ratio.v1`。存储失败时可继续在当前标签页调整。新建、导入、清除对该偏好无影响。

## 9. JD 与隐私说明

JD 默认折叠，标题旁显示是否已设置，进行中显示实际润色模式和作用域。紧邻 JD 有可独立展开的隐私摘要，全局及模块按钮提供相应可访问说明。打开 JD 或点击模块隐私入口可看到完整说明，涵盖本地草稿和文件导出、主动 AI 时 CVFlow 后端和硅基流动的数据接收范围、自由文本的个人信息及取消后的数据边界。原 JD 上限、页面内生命周期及请求协议沿用原实现。

## 10. 草稿管理精简

常驻新建、JSON 备份、JSON 导入及更多入口。更多菜单含立即保存、加载本地草稿及危险样式的清除本地草稿。新建保留原生确认、备份后新建和保留当前排版选项。清除仅处理本地记录，当前编辑继续保留。保存异常、损坏、跨标签页冲突在操作行下显示文字和恢复操作。自动保存、导入事务、草稿键、schemaVersion 和 AI 写回冲突保护沿用 R1B/R2B 的数据逻辑。

## 11. 空白引导与署名

按共享展示投影中可见的个人信息、照片和模块判定空白。只有可展示内容为空时叠加双语引导，内容出现后自动消失。引导位于纸张外。Made by LiU 位于工具栏的 CVFlow 品牌名称正下方，两行左对齐，间距 2px。署名为 11px，Made by 采用低强调度文字色及 400 字重，LiU 采用更高强调度文字色及 600 字重。文字、引导及工作台偏好均在导出内容和 JSON 之外。

## 12. 移动端前后量化

本节保留首轮 R4A 的完整验收数据。人工审核后的品牌调整见第 21 节。

与 R3C 相同的 320/360/390/430px、820px 高度及交替中英文配置。数值为 CSS px，百分比除外。A4 可见指纸张与预览容器的横向交集。基线纸张按 100% 排版并裁在容器内，这四档均需横向滚动才能看全。R4A 默认显示整张纸宽。

| 视口／语言 | 页面 clientWidth／scrollWidth 前 → 后 | 工作台宽度前 → 后 | 预览容器宽度前 → 后 | A4 实际排版前 → 后 | A4 视觉宽度前 → 后 | 默认比例前 → 后 |
| --- | --- | --- | --- | --- | --- | --- |
| 320 / EN | 320/320 → 320/320 | 320 → 320 | 288 → 288 | 793.69 → 793.69 | 793.69 → 288 | 100% → 36.29% |
| 360 / 中文 | 360/360 → 360/360 | 360 → 360 | 328 → 328 | 793.69 → 793.69 | 793.69 → 328 | 100% → 41.33% |
| 390 / EN | 390/390 → 390/390 | 390 → 390 | 358 → 358 | 793.69 → 793.69 | 793.69 → 358 | 100% → 45.11% |
| 430 / 中文 | 430/430 → 430/430 | 430 → 430 | 398 → 398 | 793.69 → 793.69 | 793.69 → 398 | 100% → 50.15% |

| 视口 | 工具栏前 → 后 | 折叠 JD 前 → 后 | 草稿区前 → 后 | 首个实际字段顶部前 → 后 | 编辑首屏前 → 后 |
| --- | --- | --- | --- | --- | --- |
| 320 / EN | 273 → 100 | 206 → 80 | 322 → 54 | 928 → 401 | 工具栏、JD、草稿 → 操作区、Tab、姓名至城市输入框 |
| 360 / 中文 | 229 → 100 | 150 → 80 | 264 → 54 | 770 → 401 | 草稿与姓名区 → 操作区、Tab、姓名至城市输入框 |
| 390 / EN | 229 → 100 | 166 → 80 | 280 → 54 | 802 → 401 | 个人卡片及姓名输入框起始 → 操作区、Tab、姓名至城市输入框 |
| 430 / 中文 | 193 → 100 | 134 → 80 | 206 → 54 | 660 → 401 | 个人卡片、姓名与性别区 → 操作区、Tab、姓名至城市输入框 |

320px 三个顶部区块合计由 801px 减至 234px，另有约 48px 的 Tab 区。所有数据及视口截图索引见下节。

## 13. 实际截图及证据

| 视口 | 基线 | R4A |
| --- | --- | --- |
| 320 | [首屏](/workspace/cvflow-r4a-evidence/final/screenshots/320-before.png) · [预览](/workspace/cvflow-r4a-evidence/final/screenshots/320-before-preview.png) | [编辑](/workspace/cvflow-r4a-evidence/final/screenshots/320-after-edit.png) · [预览](/workspace/cvflow-r4a-evidence/final/screenshots/320-after-preview.png) |
| 360 | [首屏](/workspace/cvflow-r4a-evidence/final/screenshots/360-before.png) · [预览](/workspace/cvflow-r4a-evidence/final/screenshots/360-before-preview.png) | [编辑](/workspace/cvflow-r4a-evidence/final/screenshots/360-after-edit.png) · [预览](/workspace/cvflow-r4a-evidence/final/screenshots/360-after-preview.png) |
| 390 | [首屏](/workspace/cvflow-r4a-evidence/final/screenshots/390-before.png) · [预览](/workspace/cvflow-r4a-evidence/final/screenshots/390-before-preview.png) | [编辑](/workspace/cvflow-r4a-evidence/final/screenshots/390-after-edit.png) · [预览](/workspace/cvflow-r4a-evidence/final/screenshots/390-after-preview.png) |
| 430 | [首屏](/workspace/cvflow-r4a-evidence/final/screenshots/430-before.png) · [预览](/workspace/cvflow-r4a-evidence/final/screenshots/430-before-preview.png) | [编辑](/workspace/cvflow-r4a-evidence/final/screenshots/430-after-edit.png) · [预览](/workspace/cvflow-r4a-evidence/final/screenshots/430-after-preview.png) |

- 外观面板及放大。 [320 中文 Sheet](/workspace/cvflow-r4a-evidence/final/screenshots/appearance-zh-320.png) · [320 英文 Sheet](/workspace/cvflow-r4a-evidence/final/screenshots/appearance-en-320.png) · [横屏内部滚动](/workspace/cvflow-r4a-evidence/final/screenshots/appearance-landscape-scroll.png) · [放大后横移](/workspace/cvflow-r4a-evidence/final/screenshots/390-zoomed.png)
- 桌面三档。 [默认](/workspace/cvflow-r4a-evidence/final/screenshots/desktop-default.png) · [宽编辑区](/workspace/cvflow-r4a-evidence/final/screenshots/desktop-wide-editor.png) · [宽预览区](/workspace/cvflow-r4a-evidence/final/screenshots/desktop-wide-preview.png)
- 草稿、空白与导出反馈。 [已保存](/workspace/cvflow-r4a-evidence/final/screenshots/draft-saved.png) · [跨标签页冲突](/workspace/cvflow-r4a-evidence/final/screenshots/draft-conflict.png) · [损坏草稿](/workspace/cvflow-r4a-evidence/final/screenshots/draft-invalid.png) · [保存失败](/workspace/cvflow-r4a-evidence/final/screenshots/draft-save-error.png) · [空白引导](/workspace/cvflow-r4a-evidence/final/screenshots/preview-empty.png) · [导出中](/workspace/cvflow-r4a-evidence/final/screenshots/390-export-busy.png) · [导出失败](/workspace/cvflow-r4a-evidence/final/screenshots/390-export-error.png)
- 文件与运行证据。 [证据索引](/workspace/cvflow-r4a-evidence/INDEX.md) · [文件检查结果](/workspace/cvflow-r4a-evidence/final/exports/inspection.json) · [复现说明](../../tests/cvflow-r4a/README.md)

## 14. 无障碍及响应式验收

| 范围 | 标记 | 实测 |
| --- | --- | --- |
| 320、360、390、430px 中英文主要操作 | PASS | 页面无横向溢出。外观、AI、导出、JSON 和 Tab 可操作，抽查按钮文字边界及导出菜单范围。 |
| 平板、横屏、桌面 | PASS | 768×1024、844×390、667×280、1024×768、1280×800、1440×900 覆盖。桌面保留两区，窄端只占用当前 Tab 的空间。 |
| Sheet 无障碍 | PASS | 对话框名称、初始与循环焦点、Escape、遮罩、关闭与完成、焦点恢复、背景滚动锁、即时主题和字号、内部滚动、减少动态效果。 |
| Tab、缩放、长预览 | PASS | 键盘、模拟触屏、适应宽度、放大后以模拟手势平移、缩小复位、返回预览滚动位置、正文变化后尺寸更新。 |
| 输入与局部加粗 | PARTIAL | Chromium 模拟触屏已用原生选区并点击加粗。通过输入聚焦、键盘输入和缩小视口检查字段可见性。操作系统软键盘及原生选择手柄未验证。 |
| 桌面分隔线 | PASS | 鼠标拖动、最小宽度、键盘、双击、刷新、偏好存储拒绝、窗口尺寸切换、pointercancel、失焦、预览适应及新建／导入／清除后偏好。 |
| 实体机及屏幕阅读器 | NOT COVERED | 本轮为 Chromium 自动化与截图，真实 VoiceOver、TalkBack、设备安全区域及原生触屏仍待人工核验。 |

## 15. 历史定向回归

| 范围 | 标记 | 实测 |
| --- | --- | --- |
| R1B 草稿 | PASS | 自动保存与刷新恢复、手动保存、新建、JSON 备份和导入、加载和清除确认、异常和跨标签页冲突、工作台偏好与 JSON 隔离。 |
| R2B AI | PASS | 仅用浏览器 Mock。核对全局及单模块目标、共享 JD、建议确认、取消和撤销。AI 进行时切换 Tab 及开关外观面板仍可继续操作。 |
| R3C 导出任务 | PASS | 分体按钮三入口、PDF 与 PPTX 互斥、继续编辑、加载、取消、迟到响应、错误与重试、文件名。PPTX 任务期间切换 Tab、开关外观、缩放、调整桌面宽度保持任务。 |
| R3C 冻结快照 | PASS | 复用六项快照检查。生成中编辑、AI 应用、新建、导入、加载和清除均验证冻结数据。 |
| PDF／PPTX／兼容打印 | PASS | 英文单栏薄荷色 1 页、中文分栏蓝色 3 页，包含自定义栏位和局部加粗。每份以基线、适应宽度、放大三种状态核对，可检索文字、字号、栏位、颜色、分页及每页渲染像素一致。 |
| 空白与隐藏内容 | PASS | 工作台有引导，结构化 PDF 和兼容打印的空白输出没有文字。空白 PPTX 在两版均保留既有 `PPTX_LAYOUT` 提示并无文件，测量节点无工作台文字。有正文的实际 PPTX 样本无署名或引导。 |
| 真实模型与有偿调用 | NOT COVERED | 请求仅由本地 Mock 响应，实际 AI 服务未调用。 |

实际文件共三种状态 × 两份简历 × 三种格式。A4 结构化 PDF 为 595.276 × 841.890 pt，PPTX 为 7,560,000 × 10,692,000 EMU。兼容打印比较了编辑 Tab 和放大预览 Tab，并复现 Chromium 约 594.96 × 841.92 pt 的 A4 取整。原生 PPTX 文本、形状、局部加粗语义与幻灯片 XML 一致。另外将四份 R4A PPTX 经 LibreOffice 转成八页，适应宽度与放大版逐页像素、正文一致。考虑生成时间等元数据，比较实际内容与渲染。复用已验收引擎，未重复完整 PDF 矩阵及 39 份 PPTX。

## 16. 工程检查

| 检查 | 结果 | 证据 |
| --- | --- | --- |
| `npm ci` | PASS | Node 24.22.3、npm 11.19.1，前端锁定安装 574 包。Cloud 默认 npm 缓存不可写，改用工作区缓存重跑成功。保有 eslint 弃用提示和仓库当前 npm 安装脚本策略。 |
| `npm run lint` | PASS | [Lint 日志](/workspace/cvflow-r4a-evidence/lint.log) |
| `npm run typecheck` | PASS | [类型检查日志](/workspace/cvflow-r4a-evidence/typecheck.log) |
| `npm run build` | PASS | App Router 静态导出，验收构建将 AI 公共端点设为回环 Mock。生产发布配置保持原值。 [构建日志](/workspace/cvflow-r4a-evidence/build.log) |
| `git diff --check` | PASS | 干净基线核对及改动清单。 [Git 核查](/workspace/cvflow-r4a-evidence/git-final.log) |
| 依赖及静态资源 | PASS | package.json、锁文件、Next 配置、重定向及字体树与基线相同。复用 R3C 全量和生产审计 0 条证据。三个导出脚本、字体清单和 `_headers` 的 SHA-256 与基线相同，运行时已通过静态服务加载。 [静态资源核查](/workspace/cvflow-r4a-evidence/static-check.log) |

## 17. 修改文件清单

| 路径 | 职责 |
| --- | --- |
| `app/page.tsx`、`app/workbench.css`、`app/globals.css` | 工作区装配、响应式布局、打印隔离、署名 |
| `components/resume/workbench.tsx`、`components/resume/workbench-preview.tsx` | 双 Tab、分隔线、宽度偏好、预览视觉缩放及空白引导 |
| `components/resume/toolbar.tsx`、`components/resume/ai-request-settings.tsx` | 顶部操作、外观 Sheet、JD 和隐私说明 |
| `components/resume/draft-controls.tsx`、`components/resume/edit-panel.tsx` | 草稿入口和恢复反馈、按编辑区宽度调整字段、模块隐私入口 |
| `tests/cvflow-r4a/`、`tests/cvflow-r3c/browser.mjs` | 定向验收、文件检查、R3C 桌面用例适配草稿入口 |
| 本报告 | 实施、量化及验收依据 |

## 18. 未覆盖环境及剩余限制

- **NOT COVERED**。真实 iOS Safari、Android Chrome、设备安全区域、系统软键盘、辅助技术和低性能设备。桌面浏览器主要覆盖 Chromium。
- **PARTIAL**。PPTX 结构和 LibreOffice 的实渲染通过定向对照。Microsoft PowerPoint、WPS 和跨设备字体替换未复测。全空简历的 PPTX 沿用上述既有提示。
- **NOT COVERED**。正式站资源响应、Cloudflare Pages 发布环境及真实 AI 服务。验收进程仅监听回环地址。

## 19. 正式部署后的人工验收建议

- 用 iOS Safari 和 Android Chrome 验证 320–430px 编辑与预览、Sheet 的遮罩和安全区域、横屏、系统输入法、局部加粗选择手柄及原生页面缩放。
- 用 VoiceOver 或 TalkBack 走一遍顶部操作、隐私详情、Tab、Sheet 焦点恢复及异常草稿恢复。
- 在生产配置中用合成简历验证 PDF 和 PPTX 下载、兼容打印及缓存资源，然后用 PowerPoint 或 WPS 打开代表性 PPTX。

## 20. 最终工作区状态

实施在 `/workspace/cvflow-r4a`，Close 分支为 `feat/r4a-responsive-workbench`。基线 worktree 和两个原检出均干净，后端保留只读状态。截图、实际文件和临时验收证据保存在独立的 `/workspace/cvflow-r4a-evidence`。人工视觉验收及 Close 核查完成后进入 PR 审核，等待产品负责人手动审核及合并。


## 21. 人工视觉审核后的定向调整

- 分隔线默认显示一条 1px 低强调度竖线，轨道中央的小型圆角手柄采用竖排三点。20px 命中区保持原有交互。悬停或拖动时加深线条和手柄，键盘焦点在手柄外显示 2px 描边。
- 桌面及移动端统一将署名移到 CVFlow 名称下。原底部署名及独立占位已移除。桌面 1440px 工具栏保持 63px，320px 和 390px 工具栏由 100px 增至 102px。
- Chromium 定向验收覆盖浅色和深色下的 1440、320、390px。分隔线默认、悬停、拖动、双击复位、键盘焦点及方向键均 PASS。六个组合均通过署名位置、字重、唯一性、无底部占位、无横向溢出及顶部操作按钮边界检查。390px 复检外观面板与编辑／预览切换。
- 导出隔离 PASS。用同一份合成简历各触发一次 PDF 与 PPTX，核对两个独立测量节点均包含纸张且无署名。屏幕预览纸张和 JSON 备份无署名。打印媒体模式隐藏品牌工具栏。
- 静态构建、Lint 和 `git diff --check` 通过。复用首轮 R4A 的全套验收结果。本次为 Chromium 定向检查，结论维持 B。产品负责人已批准此节两项视觉调整。 [视觉截图及检查日志](/workspace/cvflow-r4a-evidence/visual-review/INDEX.md)

## 22. Close 放行记录

产品负责人批准 R4A 结论 B 及第 21 节视觉调整，允许提交、推送并创建面向 `main` 的 PR。主动 fetch 后，前端 `origin/main` 仍为 `d36b78e025f7fffcefa819e49316c2aea05e8a72`，后端仍为 `dc3766693f7e0db2e84c1c3be4660527d02fdc00`，后端等同基线且工作区干净。

Close 复用 16 组 R4A 浏览器检查、9 组 R3C 定向回归、实际导出对照及第 21 节视觉证据。复核最终文件范围、构建和 Lint 记录、视觉证据及导出隔离。`git diff --check` 通过。实体手机、系统软键盘、跨浏览器及辅助技术仍未覆盖，正式部署后的人工验收仍待完成。

## 23. 实体手机审核后的缩放工具栏微调

产品负责人反馈实体手机人工验收基本通过，并确认将移动端缩放工具栏移至完整预览纸张下方。工具栏以正常文档流居中，距纸张区域 12px，随长简历及放大后的纸张一同排布。保留圆角样式、现有缩放功能、移动端预览 Tab 的显示条件及打印隐藏规则。桌面布局、纸张排版、原生页面缩放配置和导出测量逻辑沿用原实现。

320px 及 390px Chromium 模拟触屏定向验收覆盖工具栏位置、居中及间距、放大、缩小、横向平移、恢复适应宽度、编辑 Tab 隐藏及打印隐藏。390px 另复测长简历，纸张实际排版宽度保持 793.69px。复用原导出与设备验收证据。此节检查范围限于布局和缩放交互，原生缩放只核对配置。 [定向截图与日志](/workspace/cvflow-r4a-evidence/zoom-footer/INDEX.md)

## 24. 移动端缩放工具栏滚动锚点

实体手机验收发现，纸张下方的缩放工具栏会随着纸张增高离开原触点。在点击放大、缩小或适应宽度时记录工具栏的可视窗口位置，同步更新纸张高度后立即补偿文档滚动。补偿使用浏览器现有合法滚动范围，无滚动动画。对缩放前后的坐标分别取整，使小数像素误差在连续点按间抵消。该补偿仅由缩放按钮触发，并保留工具栏在纸张下方的文档流及浏览器原生缩放能力。

320px 和 390px Chromium 模拟触屏定向复验通过。同一坐标连续放大五级、连续缩小四级及恢复适应宽度，工具栏最大偏差为 0.71 CSS px。390px 长简历的预览滚动、横向平移和内容更新复验通过。静态构建通过，桌面布局、打印及导出测量沿用原实现。 [改动前复现、截图及测量记录](/workspace/cvflow-r4a-evidence/zoom-anchor/INDEX.md)
