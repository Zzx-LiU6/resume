# 📄 AI 简历生成器

一个支持实时预览、多主题切换的简历制作工具，可导出为 PDF 和 PPTX。

在线地址: [https://cvflow.pages.dev](https://cvflow.pages.dev)  
源码: [https://github.com/Zzx-LiU6/resume](https://github.com/Zzx-LiU6/resume)

---

## 🧠 为什么做这个项目

在一门就业指导课程中，班级需要统一制作简历。我发现很多同学仍然使用非常简单的纯文本或 Word 格式，排版混乱且修改效率极低。

与此同时，市面上常见的在线简历制作工具往往存在模板限制、导出收费或功能臃肿的问题。

我想做一个 **简单、免费、打开浏览器就能使用** 的简历工具，让用户把精力花在内容打磨上，而不是排版调整上。

---

## ⚖️ 重要设计取舍

- **纯前端生成**：所有简历渲染、PDF/PPTX 导出均在浏览器端完成，不经过任何后端服务器。  
  代价是 **不支持服务端渲染**，但换来了数据 0 上传、完全免费且无并发限制的体验。

- **AI 润色独立为后端服务**：AI 润色功能通过独立的 Next.js API Route 提供，与前端编辑器解耦。  
  这样设计的好处是 **API Key 不暴露在前端**，同时便于后续替换不同的大模型提供商。

- **模板化布局 + 模块拖拽**：采用模块化数据结构，用户可以通过拖拽自由调整简历模块顺序。  
  这比固定模板更灵活，但代价是 **导出 PPTX 时需要额外处理布局计算**，部分复杂样式无法完美还原。

---

## 🚧 已知局限与未来计划

- **AI 润色依赖外部 API**：目前使用硅基流动大模型 API，免费额度用完后需要用户自行配置 Key。未来可考虑接入更多模型提供商，或提供本地小模型选项。
- **PPTX 导出样式还原度**：受限于 `pptxgenjs` 的能力，部分 CSS 样式在 PPTX 中无法完全一致。后续可探索更完善的 HTML-to-PPTX 转换方案。
- **移动端适配**：当前编辑器主要针对桌面端优化，移动端编辑体验有待提升。
- **模板数量**：目前仅有 5 种配色主题和 2 种布局，后续可扩展更多行业专属模板。

---

## ✨ 主要功能

### 📝 实时编辑与预览
- 左侧编辑区输入内容，右侧实时预览简历效果
- 支持分栏/单栏布局切换
- 所见即所得的编辑体验

### 🎨 多主题与样式
- 5 种配色主题，一键切换
- 模块拖拽排序，自由调整简历结构
- 每个模块支持独立的显示/隐藏控制

### 📤 多格式导出
- **PDF 导出**：一键导出高清 PDF 简历
- **PPTX 导出**：支持导出为 PowerPoint 格式（基于 `pptxgenjs`）

### 🤖 AI 润色
- 根据目标岗位描述，AI 自动优化简历内容
- 支持定向润色，精准匹配职位要求
- 后端基于硅基流动大模型 API

### ⚡ 技术亮点
- **零依赖后端渲染**：所有简历生成在浏览器端完成，无需服务器渲染
- **实时预览**：编辑内容即时反映在预览区
- **数据持久化**：编辑内容自动保存在浏览器本地

---

## 🛠 技术栈

### 前端（简历编辑器）
- **Next.js 16** — React 全栈框架
- **React 19** + **TypeScript** — 类型安全的组件开发
- **Tailwind CSS 4** + **shadcn/ui** — 样式与组件库
- **pptxgenjs** — PPTX 导出
- **Cloudflare Pages** — 部署托管

### AI 后端接口（独立服务）
- **Next.js API Route** — API 接口
- **硅基流动大模型 API** — AI 润色服务
- **Vercel** — 部署托管

---

## 📁 项目结构

```
/
├── app/
│   ├── api/rewrite/          # AI 润色 API 路由
│   ├── globals.css           # 全局样式
│   ├── layout.tsx            # 根布局
│   └── page.tsx              # 主页面
├── components/               # UI 组件
├── lib/                      # 工具函数
├── public/                   # 静态资源
├── .env                      # 环境变量
├── package.json
└── tsconfig.json
```

## 🚀 本地运行

使用 Node.js 22.13+（推荐 Node.js 24 LTS）与 npm 10+。本轮以 Node.js 24 和 npm 11.19.1 验证。按锁文件安装；生产构建需能读取 `next/font` 使用的 Google Fonts 构建资源。

```bash
npm ci
npm run dev
```

开发页面默认位于 `http://localhost:3000`。在项目根目录运行检查与生产构建：

```bash
npm run lint
npm run typecheck
npm run build
npm audit --omit=dev
npm audit
```

生产构建包含 TypeScript 检查，并生成 `out/`。Cloudflare Pages 的静态发布目录为 `out/`。本地预览需要 Python 3：

```bash
npm start -- 3100
```

访问 `http://127.0.0.1:3100`。该命令只提供静态文件。后端本地启动及 Mock 联调见 [回归测试说明](tests/cvflow-r0/README.md)。

## 🔧 环境变量

| 变量名 | 说明 |
|:---|:---|
| `DEEPSEEK_API_KEY` | 硅基流动 API 密钥（用于 AI 润色） |

## 📦 依赖说明

| 依赖 | 用途 |
|:---|:---|
| `next` | React 全栈框架 |
| `react` + `react-dom` | UI 渲染 |
| `tailwindcss` + `shadcn/ui` | 样式与组件 |
| `pptxgenjs` | PPTX 导出 |
| `zod` | 服务端路由的简历结构校验 |
