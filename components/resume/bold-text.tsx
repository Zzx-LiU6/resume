import { boldRuns, type BoldRange } from "@/lib/resume-bold"

export function BoldText({ text, ranges }: { text: string; ranges?: readonly BoldRange[] }) {
  if (!ranges?.length) return text
  return boldRuns(text, ranges).map((run, i) => run.bold ? <strong key={i}>{run.text}</strong> : run.text)
}
