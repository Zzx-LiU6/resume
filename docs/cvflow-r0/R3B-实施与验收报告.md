# CVFlow R3B｜PDF 导出与分页实施验收

## 基线与检出

| 仓库 | 原工作区 | 最新远端 main 与本轮基线 | 本轮检出 |
| --- | --- | --- | --- |
| `Zzx-LiU6/resume` | `/workspace/resume`，`work`，`e24e78a5caa050912f245055248f72f6b2dcdfb9`，干净 | `85194917446c82504e5de80631675763ac2ae3b3` | `/workspace/resume-r3b`，`cvflow-r3b` |
| `Zzx-LiU6/rewrite` | `/workspace/rewrite`，`work`，`0750a488dbfa81e91601997495d6834cf580b407`，干净 | `dc3766693f7e0db2e84c1c3be4660527d02fdc00` | `/workspace/rewrite-r3b`，`main`，只读核对 |

两个远端均为 GitHub HTTPS。分别 clone 到独立目录、执行 `git fetch origin` 并核对 HEAD 与 `origin/main`。确认前端 PR #7 已合并，合并 SHA 即当前 main，文件树与已验收的 R3A 提交 `81141967923141e51423159077673acbe067b903` 相同。原检出和 R3A 结项检出保持原分支及工作文件。[R3A PR #7](https://github.com/Zzx-LiU6/resume/pull/7)

## 基线复现与根因

- **D07 分页。** 在前端最新 main 的锁文件生产构建上，R0 样本 04 导出 13 页，普通扩展合成样本导出 4 页，两份文件的首页均无简历文本，渲染也无简历内容。较短的普通中文样本正常输出 1 页。生产用户原始简历未提供，本轮用普通长度的合成资料及扩展版本复测。打印时主工作区仍是 flex，预览包裹层仍为 794px，包裹层和双栏结构参与分页。两组 `@page` 规则分别指定 12mm 与 5mm 边距，后者覆盖前者。整节和每条经历均带避免分页规则，内容在可用空间不足时推移。对同一基线只解除整节限制仍有空白首页，同时解除条目限制变为 10 页且首页有内容。单独将外层改为正常块流并解除纸张包裹宽度也消除了空白首页。两项单独验证显示外层布局和嵌套分页限制均参与该现象。
- **D08 暗色打印。** 旧打印 CSS 将简历纸张强制设为白底，同时保留暗色主题的浅色墨水、强调色、侧栏和标签。实际渲染中的姓名或正文与白底近乎同色，两个背景设置下最弱文本对白底均约为 1.05:1。全局强制保留颜色也使命令行打印的背景开关难以区分。
- **D14 长文本。** R0 样本 07 的无空格姓名、邮箱和自由文本链接按正常断行处理，flex 行的文字与图标缺少明确的可收缩文本盒，文字穿过侧栏和纸张。基线屏幕测得文本最远超出侧栏约 2996px，实际 PDF 的姓名及邮箱尾部缺失，并出现文本重叠。正文中无空格段落和技能也需要相同的断词规则。

## 实施与修改文件

| 文件 | 变更 |
| --- | --- |
| `app/globals.css` | A4 纵向与 10mm 页面边距合并为单一 `@page`。打印时移除外层固定宽度、滚动约束、工作区 flex 和纸张最小高度。双栏使用可碎片化的 CSS Grid，栏内模块与列表按块流分页。 |
| `app/page.tsx` | 标记打印工作区和预览包裹层，屏幕仍使用既有 A4 预览宽度。 |
| `components/resume/resume-preview.tsx` | 联系方式与求职意向使用可收缩文本盒，图标及照片维持尺寸。正文、标签、姓名及联系文本在纸张内断词。主题变量供打印样式覆盖，屏幕继续使用原配色。 |
| `tests/cvflow-r3b/` | 合成样本、浏览器采集、真实 PDF 检查和复现说明。 |
| 本报告 | 保留基线复现、实际文件验收及本轮结论。 |

标题和条目首行尽量与后续内容同页。短条目保留避免分页提示。打印判断按可见内容的 400 个字符与 10 个显式行限值设置该提示，较长条目可用剩余空间开始并跨页。限值只影响分页偏好。字号、简历原始数据、R3A 共用投影以及 PDF 菜单的浏览器打印入口沿用当前设计。暗色打印用白纸、浅色侧栏与标签、深色文字和一组蓝灰强调色。其他主题保留原本色系，对浅色弱文本及低对比强调色使用更深的打印色。

## 修复前后对比

| 样本 | R3A 基线 | R3B 实际输出 |
| --- | --- | --- |
| 普通中文短样本，双栏 | 1 页 | 1 页，保持首屏内容与双栏。 |
| 普通扩展合成样本，双栏 120% | 4 页，首页空白，第二页内容较少 | 3 页，首页有正文，全部条目保留。末页继续显示奖项和评价。 |
| R0 样本 04，45 条工作经历、商务蓝、双栏、130% | R0 原证据 12 页。R3A 重现 13 页，首页空白 | 11 页，无空白页。45 条经历标记、长介绍尾标和最后评价完整。 |
| 长单栏、独立超长经历和项目段落 | 8 页，末页无文本，工作与项目的标题分别留在独立页面 | 5 页，每页有内容。两段均跨页，标题和开头同页，短经历首尾同页。 |
| R0 样本 08，暗色打印 | 两种背景设置均为 1 页，最弱文本对白底对比度约 1.05:1 | 两种背景设置仍为 1 页，最弱文本对白底对比度约 7.56:1。暗色双栏启用背景时有浅色侧栏，关闭时无底色。 |
| R0 样本 07，超长联系方式与照片 | 1 页，预览文本越过侧栏约 2996px，PDF 丢失姓名和邮箱尾部 | 2 页，侧栏内容延续至第 2 页。照片仅出现 1 次，姓名、邮箱、电话与链接尾部均可提取，无图文越界。 |

修复前和修复后文件分别保存在 `/workspace/cvflow-r3b-evidence/before`、`before-stacked` 与 `after`。R0 历史证据和 84 项判定原样保留。[R0 原始审计](审计报告.md)

- 历史长样本的逐页比较。[修复前联系表](/workspace/cvflow-r3b-evidence/before/rendered/r0-04-long-overview.png) · [修复后联系表](/workspace/cvflow-r3b-evidence/after/rendered/r0-04-long-overview.png) · [修复后文本 PDF](/workspace/cvflow-r3b-evidence/after/r0-04-long.pdf)
- 暗色关闭背景对照。[修复前渲染](/workspace/cvflow-r3b-evidence/before/rendered/theme-dark-off-01.png) · [修复后渲染](/workspace/cvflow-r3b-evidence/after/rendered/theme-dark-off-01.png) · [开启背景 PDF](/workspace/cvflow-r3b-evidence/after/theme-dark-on.pdf)
- 长联系方式与照片。[修复前预览](/workspace/cvflow-r3b-evidence/before/r0-07-photo-preview.png) · [修复后预览](/workspace/cvflow-r3b-evidence/after/r0-07-photo-preview.png) · [修复后文本 PDF](/workspace/cvflow-r3b-evidence/after/r0-07-photo.pdf)

## 专项验收

共生成 35 份 A4 PDF、68 页。逐页渲染并检查联系表，放大核查暗色正文及照片场景中的侧栏尾部。检查器验证每页文本、页尺寸、边界及图文相交，以及关键内容的出现、顺序或排除。报告中的背景开关结果来自 Chromium 的 `printBackground` 两种配置，暗色双栏侧栏实际取样分别约为 RGB 239/245/251、255/255/255。

| 场景 | 实际结果 |
| --- | --- |
| A01–A03 | 中文与英文单双栏各 1 页，混排样本 1 页。符号、日期及关键字段可提取。 |
| A04 | 长双栏精确复用 R0 的 45 条工作经历、商务蓝与 130% 设置。普通扩展场景也消除空白首页。 |
| A05 | 超长单条与项目段落分别经过单栏 5 页、双栏 7 页验证。关键起止标记跨页完整，标题与首内容同页，短条目保持完整。 |
| A06 | 八种主题各验证背景开、关，另验证历史暗色单栏的两种模式。 |
| A07–A08 | 历史超长样本及扩展中英文无空格样本，覆盖单双栏、照片开关、完整邮箱和电话、URL 及段落尾部。 |
| A09–A10 | 验证自定义标题、隐藏标题后正文保留、隐藏模块、空模块、已删除标记排除、出生年月、英语日期、重排及保存刷新。 |
| A11–A12 | 覆盖 80%–130% 相关字号及 390px 窄屏。在替代打印对话框的回调结束后编辑姓名并再次打印，两份实际输出均为单页。 |

[文件级结果](/workspace/cvflow-r3b-evidence/after/pdf-results.json) · [浏览器结果](/workspace/cvflow-r3b-evidence/after/browser-results.json) · [逐页概览 1](/workspace/cvflow-r3b-evidence/after/rendered/all-pages-1.png) · [概览 2](/workspace/cvflow-r3b-evidence/after/rendered/all-pages-2.png) · [概览 3](/workspace/cvflow-r3b-evidence/after/rendered/all-pages-3.png) · [概览 4](/workspace/cvflow-r3b-evidence/after/rendered/all-pages-4.png) · [概览 5](/workspace/cvflow-r3b-evidence/after/rendered/all-pages-5.png)

普通样本可直接打开检查。[中文双栏 PDF](/workspace/cvflow-r3b-evidence/after/ordinary-zh-split.pdf) · [英文单栏 PDF](/workspace/cvflow-r3b-evidence/after/ordinary-en-stacked.pdf)

## 工程与回归

| 检查 | 结果与证据 |
| --- | --- |
| 锁文件安装 | `npm ci --cache /workspace/scratch/npm-cache --no-audit --no-fund` 通过。[安装日志](/workspace/cvflow-r3b-evidence/npm-ci.log) |
| Lint、独立 Typecheck、生产 Build | 通过。将新测试夹具换成 ES 模块后通过 Lint，夹具序列化结果逐字节相同。生产构建提供测试用静态站点。[Lint](/workspace/cvflow-r3b-evidence/lint-final.log) · [Typecheck](/workspace/cvflow-r3b-evidence/typecheck.log) · [Build](/workspace/cvflow-r3b-evidence/build-second.log) |
| R1B 生命周期 | 6 项通过，覆盖刷新恢复、手动与自动保存、清除、新建、JSON 往返及照片配置。[R1B 日志](/workspace/cvflow-r3b-evidence/r1b-regression.log) |
| R2A/R2B | 4 项浏览器 Mock 冒烟通过，覆盖编辑冲突、安全应用与撤销、共享 JD、单模块与隐藏数据排除。[R2A/R2B 日志](/workspace/cvflow-r3b-evidence/r2-regression.log) |
| R3A | 9 项通过，覆盖标题、正文显隐、空模块、出生年月和双语规则，并有 3 组实际导出文件通过文本、PPTX 原生形状 XML 及 LibreOffice 渲染检查。[R3A 日志](/workspace/cvflow-r3b-evidence/r3a-regression.log) · [文件复核](/workspace/cvflow-r3b-evidence/r3a-export-regression.log) |
| R3B 普通中英文 PPTX 冒烟 | 两份真实下载通过 ZIP 结构与可编辑文本核查。[中文样本](/workspace/cvflow-r3b-evidence/after/ordinary-zh-split.pptx) · [英文样本](/workspace/cvflow-r3b-evidence/after/ordinary-en-stacked.pptx) |
| 差异与工作区 | `git diff --check` 通过。R0 报告及 84 项历史判定、锁文件、导出数据投影、PPTX 实现、草稿生命周期和 AI 代码与基线相同。[工作区日志](/workspace/cvflow-r3b-evidence/worktrees.log) |

夹具换成 ES 模块后，重新生成并核对了暗色背景开关与窄屏连续导出的 4 份文件，均通过。[最终测试入口复核](/workspace/cvflow-r3b-evidence/final-harness-pdf.log)

完整复现命令和阶段选项见 [R3B 测试说明](../../tests/cvflow-r3b/README.md)。运行环境为 Node 24、Chromium 156、Playwright、PyMuPDF 与 LibreOffice。AI 回归全部使用合成数据与本地拦截 Mock。

## 判定与交付

**项目所有者正式接受 B 级验收，限已验证的 Chromium 场景。**

- **D07 通过。** 已复现并消除两个双栏样本的空白首页。短项与标题在验收样本中同页，长段落、超长条目可跨页。内容极端不对称时，较长的一栏会继续占用后续页，另一栏位置保留。
- **D08 通过。** 八种主题均经背景开关两种模式的实际输出核对。暗色屏幕预览继续使用原配色。
- **D14 的预览及 PDF 部分通过。** 测试覆盖中英文长姓名、邮箱、电话、自由文本链接、无空格正文、混排及照片两种状态。PPTX 部分留至 R3C。

系统打印对话框中的取消、系统驱动选项及其他浏览器的 CSS Grid 和分页实现未做原生实测。窄屏测试验证的是浏览器打印入口及对话框返回后的编辑与再次导出。R0 完整 84 项复验仍留至 R5。

## R3B Close 决议

项目所有者确认 D07 在已验证的 Chromium 场景通过，D08 在已验证的打印配色及背景开关场景通过，D14 的预览及 PDF 部分通过。接受极端双栏内容不对称时较长一栏继续跨页且另一栏保留位置，排版沿用分栏流。D14 的 PPTX 部分留至 R3C，系统打印对话框及其他浏览器的实际兼容性留至 R5。R0 原始 84 项判定及历史证据保留。

收尾核对确认远端 `main` 仍为 `85194917446c82504e5de80631675763ac2ae3b3`，包含 R3A PR #7。产品与测试沿用已验收版本，收尾更新本报告与迭代路线并复用实施证据。两个原始工作区与后端只读检出均干净。

R3C 启动前重新执行 `git fetch origin`，核对 R3B PR 已合并且合并结果包含于最新 `origin/main`，再从该提交建立独立工作区与开发基线。
