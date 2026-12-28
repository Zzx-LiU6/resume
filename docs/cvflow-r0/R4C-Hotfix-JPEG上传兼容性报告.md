# CVFlow R4C Hotfix｜JPEG 上传兼容性专项修复与验收

## 基线与结论

PR #16 在核对时仍为 OPEN，目标为 `main`。主动 fetch 后，远端功能分支与本地 `feat/r4c-module-sort-photo` 均指向 `2d0f4d9c4f7a35a2182341b5325cebcb046e2d99`，远端 main 为 `bbbabfc25bbc9cf70b664184f958bada35fe56c6`。实施前工作区干净。原 B 封版批准已撤回，专项工程与自动化验收通过，仍待产品负责人审核并在新预览人工复验。 [PR #16](https://github.com/Zzx-LiU6/resume/pull/16)

## 已复现的根因

Close 版本的 `jpeg()` 用 `data.getUint16(size - 2) === 0xffd9` 判断 JPEG 是否完整。它要求实际图像的结束标记 EOI 恰好为文件最后两字节。给一份正常 JPEG 添加尾部零填充后，原版在 JPEG 容器检查时就抛出 `PhotoError("decode")`，还没有读 SOF 尺寸，也没有调用 `createImageBitmap`。追加纯填充、包含另一个标记字节序列的尾部、以及渐进 JPEG 带尾部填充的 3 个样本均复现。Chromium 的两种解码 API 均能读取这些样本。此结果证实一种会产生人工验收同款报错的代码缺陷。未收集原始照片或设备诊断，无法确认人工反馈中的全部失败均由此引起。 [处理代码](../../lib/resume-photo.ts) · [逐样本证据](/workspace/cvflow-r4c-hotfix-evidence/jpeg-matrix-results.json)

另有 4 个实际内容可安全解码的样本曾因文件标签被拒绝，包括 JPEG 的 `image/pjpeg`、错误 MIME、错误扩展名，以及命名为 .jpg 的真实 PNG。这些触发原版的格式提示，和上述解码提示是独立路径。

## 原错误与当前分类

| 阶段 | 原版行为 | 修复后反馈类别 |
| --- | --- | --- |
| 选中文件读取 | `file.arrayBuffer()` 失败被组件兜底为解码失败 | 文件读取失败 `read` |
| 签名识别 | 不认识的签名报格式不支持 | 格式不支持 `format` |
| JPEG SOF、段或结束标记，PNG／WebP 容器检查 | 结构问题和零尺寸均报解码失败 | 图片结构异常或不完整 `structure`。非零尺寸但超上限仍为 `pixels` |
| 扩展名与 MIME | 与实际内容不匹配报格式不支持 | 以签名、容器和安全解码判断，输出用实际 MIME |
| `createImageBitmap` / EXIF | 浏览器拒绝解码统一报解码失败。方向由浏览器 API 处理，没有独立的 EXIF 解析步骤 | 浏览器解码失败 `decode`。方向处理仍由 API 执行，单独以像素测试验证 |
| Canvas 绘制、重新编码、读取编码结果为 Data URL | 编码或输出序列化失败报 `encode` | 保留编码反馈 `encode` |
| 草稿写入 | 写入返回失败报 `storage`。若意外抛出，走解码兜底 | 写入失败反馈 `storage` |
| 其他意外处理异常 | 一律走解码兜底 | 处理失败 `process` |

错误反馈提供中英文，处理失败或写入失败继续保留原图和当前正文。没有新增线上诊断、记录照片内容或采集 EXIF 数据。 [界面](../../components/resume/photo-controls.tsx) · [草稿写入](../../components/resume/use-resume-draft.ts)

## 修复与安全边界

JPEG 解析先按段长度跳过 APP 等元数据，再按扫描数据的转义与 restart 标记规则定位第一张完整静态图的 EOI。元数据内嵌 JPEG 或尾部出现 `FF D9` 不会冒充主图结束标记。主图不完整仍拒绝。只把完整主图切片交给原有严格位图解码并保存，尾部字节不进入照片数据。JPEG 去尾保留有效主图字节，无需为小图重新编码。

仍先对整个原始文件检查 10 MiB，再在解码前从实际容器检查 4000 万像素。超过 10 MiB 的带尾部 JPEG 仍拒绝。保留最长边 1200px、等比缩放、透明度、方向、小图原样及原有异步写入保护。SVG、GIF、APNG 及动画 WebP 仍拒绝，即使文件名伪装成 JPEG 也无法通过签名或动画检查。历史草稿导入、导出语义及限额未放宽。

两种解码 API 的对照将损坏 PNG 和截断 JPEG 的差异复现了出来。Cloud Chromium 的 `img.decode()` 可对这些样本返回成功，而 `createImageBitmap` 拒绝。生产代码未增加宽松回退。极端编码、位图内存不足与系统图库的选取行为仍受运行环境影响。

## 前后兼容性矩阵

Cloud Chromium 156，在同一页面直接运行 Close 和工作树的处理逻辑，并独立探测两种解码 API。共 45 个样本，29 个一直通过，7 个误拒恢复通过，9 个按设计拒绝或因浏览器边界而拒绝。两个解码 API 对支持且完整的 36 个样本均可解码。

| 合成样本 | 数量 | Close | Hotfix |
| --- | ---: | --- | --- |
| Baseline 4:2:0／4:2:2／4:4:4、含 restart 标记、Progressive 4:2:0／4:4:4 | 6 | 接受 | 接受 |
| 原生 RGB 分量、灰度、Adobe CMYK | 3 | 接受 | 接受 |
| JFIF＋EXIF＋ICC＋XMP、不同 APP 顺序且段中含 EOI 字节 | 2 | 接受 | 接受 |
| EXIF 方向 1–8 | 8 | 接受 | 接受，四角像素验证镜像和旋转 |
| 4032×3024 手机尺寸、354×472 证件照尺寸 | 2 | 接受 | 接受，分别输出 1200×900 和原始 354×472 |
| .jpeg、大写 .JPG、空 MIME、octet-stream、image/jpg、无扩展名 | 6 | 接受 | 接受 |
| JPEG 的 image/pjpeg、错误 MIME、错误扩展名，以及命名为 .jpg 的真实 PNG | 4 | 拒绝，格式标签检查 | 接受，使用真实格式 |
| Baseline 尾部填充、附加含伪 EOI 的尾部、Progressive 尾部填充 | 3 | 拒绝，JPEG 容器检查未达到位图解码 | 接受，输出与对应无尾部样本的图像字节一致 |
| ImageMagick、FFmpeg MJPEG | 2 | 接受 | 接受 |
| FFmpeg 无损 JPEG | 1 | 拒绝，位图解码 | 拒绝，两个浏览器 API 均失败，FFmpeg 可解码 |
| 元数据自带 EOI 但主图截断、非法段长度、截断 Progressive | 3 | 拒绝，JPEG 容器检查 | 拒绝，结构检查 |
| 损坏 PNG 压缩数据 | 1 | 拒绝，位图解码 | 拒绝，位图解码 |
| APNG、动画 WebP、伪装成 JPEG 的 SVG 和 GIF | 4 | 拒绝，动画或签名 | 拒绝，动画或签名 |

## 定向验收

| 项目 | 结论 | 证据 |
| --- | --- | --- |
| 兼容性与尺寸 | PASS | 45 项矩阵，涵盖小图字节、方向 1–8、各类元数据和编码器输出 |
| 输入及失败反馈 | PASS | 320px 中文界面覆盖读取失败、超限、损坏、动画、位图失败、编码失败及存储异常。有效错名 PNG 按真实 MIME 保存 |
| 压缩、透明度、竞态和历史草稿 | PASS | 保留小 JPEG／PNG／WebP、透明图和方向。两次选图竞态、文档新建／加载／导入／清除、草稿写入失败、旧图与正文保留、自动保存、刷新和 JSON 往返通过 |
| 实际 PDF / PPTX | PASS | 共 4 份文件。验证冻结 PDF 透明照片、冻结 PPTX 使用带尾部且为 image/pjpeg 的 EXIF JPEG 仍方向正确，隐藏／删除样本无照片。A4、栏位、PDF 文本及 PPTX 可编辑对象检查通过 |
| 工程检查 | PASS | `npm run lint`、`npm run typecheck`、`npm run build` 和 `git diff --check` |
| 其它回归 | 复用 | 使用 R4C 已存模块排序、工作台、AI Mock 证据。本轮真实 AI 请求为 0 |
| 原人工样本与实体设备 | NOT COVERED | 原预览失败样本未取得。实际系统选图、移动 Safari、Firefox、低内存设备及不同手机厂商私有编码待复验 |

## 修改范围及复现

- `lib/resume-photo.ts` 和 `components/resume/photo-controls.tsx`，限照片输入与错误分类。
- `tests/cvflow-r4c-hotfix/`，合成矩阵、双解码 API 对照和复现说明。
- `tests/cvflow-r4c/browser.mjs` 与 `tests/cvflow-r4c/fixtures.py`，读取与错名图片、超过上限的带尾部 JPEG、实际导出覆盖。
- 本报告。证据与实际文件保存在独立证据目录，无生产依赖或锁文件变更。本轮未提交、推送、更新 PR、合并或部署。

[复现说明](../../tests/cvflow-r4c-hotfix/README.md) · [证据索引](/workspace/cvflow-r4c-hotfix-evidence/INDEX.md)
