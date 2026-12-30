'use client';

import * as React from "react"
import { CheckIcon, CopyIcon, XIcon } from "lucide-react"

import * as Effect from "effect/Effect"

import { portStep } from "@daoyuan/effect-kit/ports"
import { useScopedEffect, useTimerSlot } from "@daoyuan/effect-kit/react"
import { fork } from "@daoyuan/effect-kit/run"

import { useTranslations } from "@daoyuan/i18n/react"
import { Button } from "@daoyuan/ui/button"
import { writeClipboardText } from "@daoyuan/ui/clipboard"
import { cn } from "@daoyuan/ui/cn"
import type { CodeLanguage, CodeTokenLines } from "@daoyuan/ui/code-block-highlighter"
import { uiMessages } from "@daoyuan/ui/messages"

function CodeBlock({
  className,
  size = "default",
  ...props
}: React.ComponentProps<"div"> & { size?: "default" | "sm" }) {
  return (
    <div
      data-slot="code-block"
      data-size={size}
      className={cn(
        "group/code-block relative flex w-full min-w-0 flex-col overflow-hidden rounded-lg border border-input text-sm text-foreground has-[>[data-slot=code-block-content]:focus-visible]:border-ring has-[>[data-slot=code-block-content]:focus-visible]:ring-3 has-[>[data-slot=code-block-content]:focus-visible]:ring-ring/50 data-[size=sm]:text-xs dark:bg-input/30",
        className
      )}
      {...props}
    />
  )
}

function CodeBlockHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="code-block-header"
      className={cn(
        "flex min-w-0 shrink-0 items-center gap-2 px-3 pt-3 text-muted-foreground group-data-[size=sm]/code-block:px-2.5 group-data-[size=sm]/code-block:pt-2.5 *:has-[>[data-slot=code-block-title]]:min-w-0",
        className
      )}
      {...props}
    />
  )
}

function CodeBlockTitle({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="code-block-title"
      className={cn(
        "min-w-0 truncate font-sans text-sm font-medium text-foreground group-data-[size=sm]/code-block:text-xs [&_svg]:pointer-events-none [&_svg]:inline-block [&_svg]:align-middle [&_svg:not([class*='size-'])]:size-3.5 *:[svg]:me-1.5",
        className
      )}
      {...props}
    />
  )
}

function CodeBlockActions({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="code-block-actions"
      className={cn(
        "-my-1 ms-auto -me-1.5 flex shrink-0 items-center gap-1",
        className
      )}
      {...props}
    />
  )
}

function CodeBlockCopyButton({
  value,
  variant = "ghost",
  size = "icon-xs",
  className,
  labelled = false,
  onClick,
  ...props
}: React.ComponentProps<typeof Button> & {
  value: string
  /** Names the action and its outcome in the button, where the control has the room. */
  labelled?: boolean
}) {
  const t = useTranslations(uiMessages)
  const [outcome, setOutcome] = React.useState<"copied" | "failed" | null>(null)
  const clearOutcome = useTimerSlot()
  const label = outcome === null ? t("copy") : outcome === "copied" ? t("copied") : t("copyFailed")

  return (
    <>
      <Button
        data-slot="code-block-copy-button"
        data-outcome={outcome ?? undefined}
        variant={variant}
        size={size}
        aria-label={labelled ? undefined : label}
        title={outcome === "failed" ? label : undefined}
        className={cn(className)}
        onClick={(event) => {
          onClick?.(event)
          fork(Effect.map(portStep(() => writeClipboardText(value, { operation: "copy-code-block" })), (result) => {
            setOutcome(result.ok ? "copied" : "failed")
            clearOutcome.arm(result.ok ? 2000 : 6000, () => setOutcome(null))
          }))
        }}
        {...props}
      >
        {outcome === null ? <CopyIcon aria-hidden="true" />
          : outcome === "copied" ? <CheckIcon aria-hidden="true" /> : <XIcon aria-hidden="true" />}
        {labelled ? <span>{outcome === "failed" ? t("copyFailedShort") : label}</span> : null}
      </Button>
      <span aria-live="polite" className={outcome === "failed" && !labelled ? "text-xs text-destructive" : "sr-only"}>
        {outcome === null ? "" : label}
      </span>
    </>
  )
}

function CodeBlockContent({
  className,
  children,
  style,
  wrap = false,
  lineNumbers = false,
  startLine = 1,
  ...props
}: React.ComponentProps<"pre"> & {
  wrap?: boolean
  lineNumbers?: boolean
  startLine?: number
}) {
  return (
    <pre
      data-slot="code-block-content"
      data-wrap={wrap || undefined}
      data-numbered={lineNumbers || undefined}
      dir="ltr"
      tabIndex={0}
      style={{ counterReset: `line ${startLine - 1}`, ...style }}
      className={cn(
        "min-h-0 min-w-0 overflow-auto [scrollbar-color:var(--scrollbar-thumb)_var(--scrollbar-track)] [scrollbar-width:thin] px-3 py-3 text-start font-mono leading-relaxed outline-none group-has-data-[slot=code-block-header]/code-block:pt-2 group-data-[size=sm]/code-block:px-2.5 group-data-[size=sm]/code-block:py-2.5 group-data-[size=sm]/code-block:group-has-data-[slot=code-block-header]/code-block:pt-1.5 data-wrap:wrap-break-word data-wrap:whitespace-pre-wrap",
        className
      )}
      {...props}
    >
      <code
        data-slot="code-block-code"
        className="grid min-h-lh min-w-max content-start in-data-numbered:grid-cols-[auto_1fr] in-data-wrap:min-w-0"
      >
        {children}
      </code>
    </pre>
  )
}

/** A run of code in one of the `--code-*` colours. */
function CodeBlockToken({ color, style, ...props }: React.ComponentProps<"span"> & { color?: string }) {
  return <span data-slot="code-block-token" style={{ color, ...style }} {...props} />
}

/** A part of a line of code; a marked one stands out in a colour of its own. */
type CodeLinePart = Readonly<{ text: string; mark: boolean }>

/** A line in its colours, which stop at a mark's edges wherever the tokens themselves end. */
function CodeBlockLineParts({ parts, tokens, markClassName }: Readonly<{
  parts: readonly CodeLinePart[]
  tokens?: CodeTokenLines[number]
  markClassName?: string
}>) {
  const runs: React.ReactNode[] = []
  let index = 0
  let used = 0
  let position = 0
  for (const { text, mark } of parts) {
    if (mark) runs.push(<mark className={markClassName} key={position}>{text}</mark>)
    for (let left = text.length; left > 0;) {
      const token = tokens?.[index]
      const length = Math.min(left, token ? token.content.length - used : left)
      if (!mark && length > 0) {
        const start = text.length - left
        const run = text.slice(start, start + length)
        runs.push(token ? <CodeBlockToken color={token.color} key={position}>{run}</CodeBlockToken> : run)
      }
      left -= length
      position += length
      used += length
      if (token && used === token.content.length) {
        index += 1
        used = 0
      }
    }
  }
  return runs
}

/**
 * The code's colours, once a highlighter loaded for them has read it; null until then, for text it
 * leaves plain and without a language. A newer code or an unmount interrupts the load, so no stale
 * colours land.
 */
function useCodeTokens(code: string, language: CodeLanguage | undefined): CodeTokenLines | null {
  const [highlighted, setHighlighted] = React.useState<Readonly<{
    code: string
    language: CodeLanguage
    tokens: CodeTokenLines | null
  }> | null>(null)
  useScopedEffect(() => language === undefined ? Effect.void : Effect.gen(function* () {
    const { highlightCodeTokens } = yield* portStep(() => import("@daoyuan/ui/code-block-highlighter"))
    const tokens = yield* highlightCodeTokens(code, language)
    setHighlighted({ code, language, tokens })
  }).pipe(
    // Colours are optional: plain text is a complete presentation of the code,
    // so a highlighter that cannot load or tokenize it only leaves a console record.
    Effect.catch((error) => Effect.sync(() => { console.warn("Code highlighting is unavailable.", error) })),
  ), [code, language])
  return highlighted?.code === code && highlighted.language === language ? highlighted.tokens : null
}

function CodeBlockLine({
  className,
  variant = "default",
  children,
  ...props
}: React.ComponentProps<"span"> & { variant?: "default" | "highlighted" }) {
  // An empty line holds a newline so copying a selection keeps blank lines.
  const empty =
    children === undefined ||
    children === null ||
    children === "" ||
    (Array.isArray(children) && children.length === 0)

  return (
    <span
      data-slot="code-block-line"
      data-variant={variant}
      className={cn(
        "relative -mx-3 block min-h-lh px-3 group-data-[size=sm]/code-block:-mx-2.5 group-data-[size=sm]/code-block:px-2.5 before:min-w-6 before:text-end before:text-muted-foreground in-data-numbered:col-span-2 in-data-numbered:grid in-data-numbered:grid-cols-subgrid in-data-numbered:gap-x-3 in-data-numbered:[counter-increment:line] in-data-numbered:before:content-[counter(line)] in-data-numbered:before:select-none in-data-numbered:supports-[content:counter(line)_/_'']:before:content-[counter(line)_/_'']",
        variant === "highlighted" && "bg-muted",
        className
      )}
      {...props}
    >
      <span data-slot="code-block-line-content" className="min-w-0">
        {empty ? "\n" : children}
      </span>
    </span>
  )
}

export {
  CodeBlock,
  CodeBlockHeader,
  CodeBlockTitle,
  CodeBlockActions,
  CodeBlockCopyButton,
  CodeBlockContent,
  CodeBlockLine,
  CodeBlockLineParts,
  useCodeTokens,
}
export type { CodeLanguage, CodeLinePart, CodeTokenLines }
