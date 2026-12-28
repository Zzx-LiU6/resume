export type PdfErrorCode =
  | "PDF_FONT_LOAD"
  | "PDF_FONT_UNSUPPORTED"
  | "PDF_WORKER_UNAVAILABLE"
  | "PDF_WORKER_INIT"
  | "PDF_WRITE_FAILED"
  | "PDF_RESOURCE_LIMIT"
  | "PDF_PAGINATION"
  | "PDF_DOWNLOAD"
  | "PDF_CANCELLED"

export type PdfField = { field: string; entryId?: string }
export type PdfErrorDetail = Partial<PdfField> & { codes?: string[]; offset?: number }
export type PdfFailure = { code: PdfErrorCode; detail?: PdfErrorDetail }

export class PdfExportError extends Error {
  constructor(readonly code: PdfErrorCode, readonly detail?: PdfErrorDetail) {
    super(code)
  }
}

export function pdfFailure(error: unknown): PdfFailure {
  return error instanceof PdfExportError
    ? { code: error.code, detail: error.detail }
    : { code: "PDF_WRITE_FAILED" }
}
