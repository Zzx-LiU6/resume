# CVFlow R1A｜工程与依赖基线验收

**本地工程与功能冒烟通过。D11 部分完成。** 两仓的 Next.js 与其余本轮可修复公告已退出受影响范围。前端仍有两个由 PPTX 依赖链产生的高危包条目，完整安全复查未通过。Vercel 前端重复集成的远端失败原因尚待有权限的项目成员核对。本轮未提交、创建 PR、部署或进入 R1B。

## 1. 双仓库基线

| 仓库 | 已核实合并的 R0-B PR | R1A 基线和最终本地 HEAD |
| --- | --- | --- |
| resume | [#2](https://github.com/Zzx-LiU6/resume/pull/2) | `3d9f5fd34b5c5f431130535a2296e7fd16b5389f` |
| rewrite | [#1](https://github.com/Zzx-LiU6/rewrite/pull/1) | `dac09f3ececed1633523c504010405a92007cc7d` |

GitHub 显示两个 PR 均为 MERGED，合并 SHA 与执行前及验收时读取的远端 `main` 一致。已确认联合审计、路线、两个 README 与对应 Mock/浏览器资产在远端基线中。本轮建立两个独立的 `fix/r1a-engineering-baseline` 检出。原云前端 `work` 仍在 `842e42e`，原云后端 `work` 仍在 `61068fe`，原工作区和 R0-B 检出干净。保留 [R0 原始矩阵](审计报告.md) 的 84 项及 41 PASS、30 FAIL、5 BLOCKED、2 NOT COVERED、6 NOT IMPLEMENTED。

## 2. D11｜依赖与安全复查

前端原仓无锁，使用同次注册表解析的临时基线树比较。后端用原锁文件比较。统计为 npm 报告的受影响**包条目**，其中包含传递影响，不能作为公告数量。

| 仓库 | `npm audit --omit=dev` | `npm audit` 全量 |
| --- | --- | --- |
| resume | 6（1 critical、5 high）→ 2 high | 6（1 critical、5 high）→ 2 high |
| rewrite | 6（1 critical、4 high、1 moderate）→ 0 | 17（2 critical、7 high、8 moderate）→ 0 |

| 依赖 | resume | rewrite | 处理原因 |
| --- | --- | --- | --- |
| Next.js | 16.2.6 → 16.4.5 | 16.2.12 → 16.4.5 | 16.4.5 是注册表可用的第一个超出本次 Next.js 公告上界 16.4.4 的稳定版本，同代升级。 |
| Next.js 带入的 PostCSS、Sharp | 8.4.31 → 8.5.23，0.34.5 → 0.35.6 | 同左 | Next.js 16.4.5 的兼容依赖解析。公告涉及 PostCSS ≤8.5.22 与 Sharp <0.35.5。前端顶层 PostCSS 8.5.35 保持原解析。 |
| React、React DOM | 19.3.1 保持 | 19.2.4 保持 | 既有版本通过原有兼容范围，避免升级 UI 运行时。 |
| ESLint、Next ESLint 配置 | 新增 9.39.5、16.4.5 | 9.39.5 保持，配置 16.2.12 → 16.4.5 | 恢复前端 Lint，两仓使用同代配置。npm 对 ESLint 9.39.5 提示维护期警告，本轮保留现有主版本。 |
| Zod | 已解析的 4.6.7 变为直接声明 | 开发依赖树中的 4.4.3 → 4.6.7 | 前端服务端路由直接导入 Zod。后端间接版本退出 <4.6.6 的公告范围。 |
| PptxGenJS、image-size | 4.0.1、1.2.1 保持 | 无 | 有兼容性风险的残留，见下文。 |
| html-to-pptx、Vercel Analytics SDK | 移除原 1.1.0、1.6.1 | 无 | 代码无调用。实际导出仍用 PptxGenJS。静态页面未挂载 Analytics SDK。移除 SDK 不改变托管平台集成。 |
| shadcn、TypeScript、Tailwind | shadcn 4.24.1 改列构建依赖，TS 5.7.3、Tailwind 4.3.5 保持 | TS 5.9.3、Tailwind 4.3.3 保持 | shadcn 只提供构建时 CSS 导入。 |

后端生产传递修复还包括 nanoid 3.3.16 → 3.3.20、source-map-js 1.2.1 → 1.3.0、Sharp 路径的 semver 7.8.5 → 7.8.6，对应本轮发现的 <3.3.18、<1.2.2、<7.8.6。后端开发链的 cross-spawn 7.0.6 → 7.1.2、js-yaml 4.3.0 → 4.3.3、typescript-eslint 8.65.0 → 8.76.0，随之解析到已更新的 brace-expansion（1.1.22、5.1.6）和 minimatch（新路径 11.0.20）。未使用强制审计修复或手工忽略公告。[Next.js 范围示例](https://github.com/advisories/GHSA-vc7v-qv4w-wrv8) · [PostCSS](https://github.com/advisories/GHSA-fxqj-rqcc-2cmp) · [Sharp](https://github.com/advisories/GHSA-wq5f-xc86-pv6w) · [nanoid](https://github.com/advisories/GHSA-2v37-7h3g-55p8) · [source-map-js](https://github.com/advisories/GHSA-68fv-2mgg-jv7q) · [semver](https://github.com/advisories/GHSA-rfgr-cjwv-66j6)

### 前端剩余风险

依赖路径为 `resume → pptxgenjs@4.0.1 → image-size@1.2.1`。两个公告范围分别为 `>=1.2.0 <=2.0.2` 和 `>=0.6.3 <=2.0.2`。受影响的 `image-size` 和依赖它的 `pptxgenjs` 各计一个高危包条目。4.0.1 的上游约束是 `image-size ^1.2.1`，没有同范围修复。审计建议回退至 PptxGenJS 4.0.0，但该版仍声明 `image-size ^1.1.1`，仅依建议回退不能保证排除受影响版本。跨主版本覆盖 Image Size 或改换导出器均需单独验证，尤其需要覆盖 R3C 计划的照片写入。优先跟踪 PptxGenJS 发布兼容修复，若时间要求提前解决，评估带补丁的上游版本或明确范围的适配。当前 PPTX 代码只添加文本和形状，未向该生成链提供照片，而经 Cloudflare 发布的静态前端也没有 Next.js 服务端 API 运行时。两点降低当前可见的暴露范围，审计条目仍保留。后端在 Next.js 运行时提供动态路由，框架生产依赖优先修复。[Image Size 公告一](https://github.com/advisories/GHSA-5p2g-fcmc-qvqq) · [Image Size 公告二](https://github.com/advisories/GHSA-w3rx-r6r6-pgpr)

## 3. D21 与 D12 工程部分

- 两仓以 `npm ci` 从锁文件安装。逐项比较两份清单与锁根记录的 `name`、`version`、`engines`、`dependencies`、`devDependencies`，结果一致。推荐 Node 24 和 npm 11.19.1，本轮以 Node 24.22.3 验证。两仓最低声明为 Node 22.13 和 npm 10，未单独在最低版本运行。前端本地静态预览需 Python 3，构建需要 Google Fonts 资源可达。
- 前端新建 ESLint 配置。初次运行 8 处显式 `any`、11 处既有 CommonJS 测试导入触发错误，另有 5 条未使用声明警告。两个业务文件只收紧 TypeScript 类型。CommonJS 导入例外仅覆盖四个原有 `tests/cvflow-r0/**/*.cjs` 运行脚本的模块形式，其他规则照常执行。未扩大 Lint 忽略范围。保留前端 5 条、后端 1 条历史警告。
- 两仓提供 `npm run typecheck`，先 `next typegen` 再运行 `tsc --noEmit --incremental false`。前端移除跳过构建类型检查的配置，两个生产构建均记录了实际类型检查。前端停止跟踪 TS 构建缓存，忽略生成的 `out/`、`next-env.d.ts` 和 `*.tsbuildinfo`。
- 前端生产产物为 `out/`。保留清理历史 `out/index.txt` 的行为并改为 Node 文件 API。前端 `npm start -- 3100` 通过 Python 启动回环静态服务器。后端仍使用 `next start`，README 补全本地启动及工程检查入口。Next.js 16.4.5 开发运行生成的仓库内 `AGENTS.md` 版本文档块已保留在候选改动中。
- D12 的 AI 服务地址、活动路由、请求与响应契约及相关配置仍归 R2B。草稿、润色写回、PPTX/PDF 排版与 UI 行为未改。

## 4. 验证命令与结果

以下命令使用本轮两仓检出，审计命令记录原始退出码。

| 实际命令 | resume | rewrite |
| --- | --- | --- |
| `npm ci --no-audit --no-fund` | 0，锁定安装 | 0，锁定安装 |
| `npm run lint` | 0，0 错误、5 警告 | 0，0 错误、1 警告 |
| `npm run typecheck` | 0，路由类型生成和 TS 均成功 | 0，同左 |
| `npm run build` | 0，类型检查通过，`out/index.html` 存在，`out/` 无 API 路由 | 0，类型检查通过，`/api/rewrite` 为动态路由 |
| `npm audit --omit=dev --json` | 1，2 high | 0，0 条目 |
| `npm audit --json` | 1，2 high | 0，0 条目 |
| 前端 `npm start -- 3100`；后端 `npm start -- --hostname 127.0.0.1 --port 3102` | 首页 HTTP 200 | 首页 HTTP 200，API OPTIONS 200 |
| `npm run dev -- --hostname 127.0.0.1 --port 3101` / 后端使用 3103 | 首页 HTTP 200，前端开发模式 Mock 生效 | 首页及 API OPTIONS HTTP 200 |
| `node tests/cvflow-r0/rewrite-audit.mjs` | 不适用 | 0，保留历史异常响应观察 |
| `CV_AUDIT_CASES=crud,01-zh,02-en,joined-local CV_AUDIT_JOINED_ORIGIN=http://127.0.0.1:3104 node tests/cvflow-r0/browser-audit.cjs` | 0，CRUD/预览、两组导出、联调通过 | 预加载 Mock 替换提供商，收到联调 POST 并返回 HTTP 200 |
| `python3 tests/cvflow-r0/inspect-exports.py`、LibreOffice Impress 转换 | 均为 0，两份 PPTX 可读可渲染 | 不适用 |

### R1A 增量结果

| 原记录 | 本轮补充 |
| --- | --- |
| A-01、A-02、A-03、A-04 | PASS。基线、两份锁、安装、静态产物/运行时与类型检查已复核。 |
| A-05、A-06 | PASS。两仓 Lint 实际退出 0，原警告和 R0 历史判定保留。 |
| A-08、A-09 工程部分、A-10 | PASS。开发与生产启动、静态首页、核心编辑和两仓 Mock 可用。A-09 的 AI 配置部分留 R2B。 |
| A-11 | 后端 PASS，前端 FAIL（PPTX 传递链仍命中）。 |
| A-12 | 部分取得 GitHub 检查证据。平台后台、实际配置与网关检查仍 BLOCKED。 |
| B-01、H-01、J-01 抽样 | PASS。CRUD、触屏编辑、开发模式预览及实际本地 HTTP Mock 联调。菜单偏移仍为 R0 历史行为。 |
| G-01、G-02、G-10 抽样 | PASS。中、英文各一页 PDF 与原样的尺寸、完整文本及栅格渲染像素一致。两份 PPTX 的文档尺寸和首张幻灯片 XML 与原样一致，并经 Impress 打开。原先的 PPTX 尺寸与映射缺陷保持。 |

其余原矩阵未重跑。本轮测试均用合成数据，生产模型请求由本地 Mock 替换，未使用真实计费模型。运行输出和样本在 R1A 检出同级的 `evidence/`。入口及退出码见 `*-engineering-status.tsv`，联调见 `smoke-run.log` 和 `rewrite-mock.log`，文档逐项比较见 `export-compare.log`。

## 5. Vercel 专项核查

| 对象 | GitHub 已核实事实 | 对正式链路的判断 |
| --- | --- | --- |
| 前端 | R0-B 预览和合并 SHA 的 Cloudflare Pages 检查均成功。并行 Vercel 项目的预览和合并 SHA 对应 Production 记录均失败，描述仅为部署失败并指向 Vercel 日志。 | 前端配置为静态导出，README 正式地址为 Cloudflare Pages，两边均有 GitHub 集成。Vercel 前端失败未阻塞已观测的 Cloudflare Pages 检查。Vercel 是否承担其他域名或备用流量，以及失败是否源于构建或平台设置，须通过后台日志核实。 |
| 后端 | R0-B PR 的 Vercel 提示 “GitHub couldn’t verify an account for the commit.”。合并 SHA 的 Vercel 状态为 “Deployment has completed”。GitHub 部署列表返回 403。 | 旧失败属于提交身份验证或项目协作权限信号，已有合并 SHA 成功状态。后台不可见，无法区分 GitHub 邮箱关联与 Vercel 团队权限，也无法核对部署记录环境或生产域名映射。 |

两仓没有受版本控制的 Vercel 配置或部署工作流。前端由 `next.config.mjs` 给出静态模式，后端保留 Next.js 默认运行时。公网根路径的读取尝试被当前 Cloud 网络代理拒绝，未据此判断站点可用性。未访问真实模型、修改平台账号或部署配置，未触发 R1A 部署。

需要平台权限时，前端项目管理员可在 Vercel **Project → Deployments** 打开失败记录，并在 **Settings → Domains / Git** 核对它是否承担正式域名、关联的仓库及分支。Cloudflare **Workers & Pages → cvflow → Deployments / Settings** 可核对本次合并记录、`main` 和 `out/`。后端项目管理员可在 Vercel **Project → Deployments / Settings → Git** 确认失败提交对应的 GitHub 账号、团队成员权限及正式域名；提交者可在 GitHub **Settings → Emails** 检查该提交的邮箱是否已验证。是否保留前端 Vercel 集成由项目所有者决定。[前端 R0-B 检查](https://github.com/Zzx-LiU6/resume/pull/2/checks) · [前端合并 SHA 检查](https://github.com/Zzx-LiU6/resume/commit/3d9f5fd34b5c5f431130535a2296e7fd16b5389f/checks) · [后端 R0-B 检查](https://github.com/Zzx-LiU6/rewrite/pull/1/checks) · [后端合并 SHA 检查](https://github.com/Zzx-LiU6/rewrite/commit/dac09f3ececed1633523c504010405a92007cc7d/checks)

## 6. 文件与交付状态

| 仓库 | 变更 |
| --- | --- |
| resume | 修改 `.gitignore`、`README.md`、`app/page.tsx`、`lib/export-ppt.ts`、`next.config.mjs`、`package.json`。删除跟踪的 `tsconfig.tsbuildinfo`。新增 `AGENTS.md`、`eslint.config.mjs`、`package-lock.json` 和本验收报告。 |
| rewrite | 修改 `AGENTS.md`、`README.md`、`package.json`、`package-lock.json`。后端路由及测试源码与基线相同。 |

两个 R1A 分支均保留未暂存改动，HEAD 仍各自指向本轮基线。没有改动原始报告、测试脚本和合成样本，没有提交、推送、创建 PR 或部署。测试服务器已关闭。

**独立验收状态**。D21 和 D12 工程部分满足本地标准，后端依赖安全复查通过。D11 的前端残留与平台权限事项继续挂起并交用户审核，因此本轮只能认定工程部分通过，不能将 D11 整项判为通过。PPTX 历史功能缺陷归 R3C，AI 地址及契约的 D12 剩余部分归 R2B。
