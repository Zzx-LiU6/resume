# R3C PPTX 验收复现

运行环境使用 Node 24、Chromium、独立安装的 Playwright、LibreOffice Impress、Python 3、PyMuPDF 与 Pillow。Playwright 可通过环境变量 `NODE_PATH` 解析。验收使用合成简历及回环地址。Mock AI 在浏览器中截获。

```sh
npm ci
npm run lint
npm run typecheck
npm run build
git diff --check
npm audit
npm audit --omit=dev
```

在一个终端启动静态产物。以下测试目录可以位于仓库外。

```sh
evidence=/absolute/path/to/r3c-evidence
mkdir -p "$evidence"
CV_STATIC_PORT=3153 CV_STATIC_LOG="$evidence/static-requests.jsonl" node tests/cvflow-r3b-plus-d/serve.mjs
```

在测试终端提供相同的证据路径。图片资源上限测试生成一张 40,960,000 像素的合成 PNG。通过 `CV_PPTX_CASES` 选择同一模式下的逗号分隔场景。

```sh
export CV_AUDIT_CHROMIUM=/usr/bin/chromium
export CV_AUDIT_FRONTEND=http://127.0.0.1:3153
export CV_STATIC_LOG="$evidence/static-requests.jsonl"
export CV_LARGE_PHOTO="$evidence/large-photo.png"
python -c 'from PIL import Image; import os; Image.new("RGB",(6400,6400),"white").save(os.environ["CV_LARGE_PHOTO"])'
for mode in files interaction snapshots faults mobile performance; do
  CV_PPTX_MODE="$mode" CV_AUDIT_OUTPUT="$evidence/$mode" \
    node --experimental-transform-types tests/cvflow-r3c/browser.mjs
done
```

用 Impress 实际打开每份文件并逐页转换。用 PDF 回归生成的文件作并排对照。

```sh
mkdir -p "$evidence/files/render-pdf"
libreoffice --headless --convert-to pdf --outdir "$evidence/files/render-pdf" "$evidence/files"/pptx/*.pptx
python tests/cvflow-r3c/inspect-pptx.py "$evidence/files" --pdf-reference "$evidence/pdf-files/pdf"
```

OOXML 校验读取实际浏览器下载，验证 ZIP CRC、内部关系、A4 EMU、原生对象、文本框边距、加粗区段、照片及分栏内容。渲染校验读取 Impress 输出的页面颜色、边界及正文，并生成逐页 PNG。持续观察正文在纸面上的位置及字形。Unicode 抽取和字体使用信息保存在 `inspection.json`。PPTX 文件生成和手动编辑均可在本地套件复核。

PDF 回归使用 [D 验收脚本](../cvflow-r3b-plus-d/README.md)。保留原始 `historical-all-left` 的同一份夹具及照片。性能模式应在其他测试空闲时单独执行，`CV_STATIC_LOG` 记录响应正文大小与 304。移动测试截图和 DOM 数据可供 R4A 审计。
