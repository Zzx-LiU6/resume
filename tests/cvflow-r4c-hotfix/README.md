# R4C JPEG Hotfix 定向复现

需要项目现有 Node 依赖、Cloud 验收使用的 Playwright 和 Chromium，以及 Python 3、Pillow 13、PyMuPDF、ImageMagick 的 `convert`、FFmpeg。样本仅含程序生成的图形和元数据。输出目录保存在工作区外侧的独立证据目录。

```sh
export CV_AUDIT_OUTPUT=/workspace/cvflow-r4c-hotfix-evidence
export CV_AUDIT_CHROMIUM=/usr/bin/chromium
export CV_AUDIT_FRONTEND=http://127.0.0.1:3181
python3 tests/cvflow-r4c/fixtures.py "$CV_AUDIT_OUTPUT/fixtures"
python3 tests/cvflow-r4c-hotfix/fixtures.py "$CV_AUDIT_OUTPUT/fixtures"
node tests/cvflow-r4c-hotfix/jpeg-matrix.mjs
```

矩阵在同一个 Chromium 中加载 Close 提交 `2d0f4d9c4f7a35a2182341b5325cebcb046e2d99` 和当前工作树的处理模块，分别记录应用结果、失败是否发生在调用位图解码前，以及两个浏览器 API 的独立解码结果。对 EXIF 1–8 检查缩放后四角像素，验证旋转及镜像。设 `CV_R4C_BASELINE_ONLY=1` 可只运行基线。输出只包含合成样本标签、结果及尺寸。

```sh
NEXT_PUBLIC_CVFLOW_REWRITE_URL="$CV_AUDIT_FRONTEND/api/rewrite" npm run build
CV_STATIC_PORT=3181 node tests/cvflow-r3b-plus-d/serve.mjs
```

在另一终端使用相同环境变量运行以下命令。浏览器测试拦截所有非本地静态页面 GET 请求。

```sh
CV_R4C_CASES=photo-format-and-compression,photo-failures,photo-races-and-draft,actual-export \
  node tests/cvflow-r4c/browser.mjs
python3 tests/cvflow-r4c/inspect-exports.py "$CV_AUDIT_OUTPUT/exports"
npm run lint
npm run typecheck
git diff --check
```
