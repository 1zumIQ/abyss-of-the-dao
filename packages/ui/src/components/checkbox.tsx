'use client';

import * as React from "react"
import { Checkbox as CheckboxPrimitive } from "radix-ui"

import { cn } from "@daoyuan/ui/cn"
import { CheckIcon } from "lucide-react"

/**
 * The mark enters when the reader checks the box, not on the checked state: a keyframe on the state would replay
 * whenever the box renders again or a scroll region remeasures. The flag clears when the mark's animation ends
 * (see [data-mark-entering] in @daoyuan/ui/motion.css).
 */
function markEntering(event: React.MouseEvent<HTMLButtonElement>) {
  if (!event.defaultPrevented && event.currentTarget.getAttribute("data-state") !== "checked") {
    event.currentTarget.dataset.markEntering = "true"
  }
}

function endMarkEntering(event: React.AnimationEvent<HTMLButtonElement>) {
  if (event.target instanceof Element && event.target.getAttribute("data-slot") === "checkbox-indicator") {
    delete event.currentTarget.dataset.markEntering
  }
}

function Checkbox({
  className,
  onAnimationEnd,
  onClick,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      onClick={(event) => {
        onClick?.(event)
        markEntering(event)
      }}
      onAnimationEnd={(event) => {
        onAnimationEnd?.(event)
        endMarkEntering(event)
      }}
      className={cn(
        "peer relative flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-input transition-colors outline-none group-has-disabled/field:opacity-50 after:absolute after:-inset-x-3 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 aria-invalid:aria-checked:border-primary dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:border-primary data-checked:bg-primary data-checked:text-primary-foreground dark:data-checked:bg-primary",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="grid place-content-center text-current transition-none [&>svg]:size-3.5"
      >
        <CheckIcon
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
