export type PptxFailure =
  | "PPTX_LOAD" | "PPTX_INIT" | "PPTX_PHOTO" | "PPTX_LAYOUT" | "PPTX_RESOURCE_LIMIT"
  | "PPTX_UNICODE" | "PPTX_WRITE" | "PPTX_DOWNLOAD"

export class PptxExportError extends Error {
  constructor(public readonly code: PptxFailure) {
    super(code)
  }
}
