'use client';

import * as React from "react"
import { Tooltip as TooltipPrimitive } from "radix-ui"

import { cn } from "@daoyuan/ui/cn"

function TooltipProvider({
  delayDuration = 0,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Provider>) {
  return (
    <TooltipPrimitive.Provider
      data-slot="tooltip-provider"
      delayDuration={delayDuration}
      {...props}
    />
  )
}

function Tooltip(props: React.ComponentProps<typeof TooltipPrimitive.Root>) {
  return <TooltipPrimitive.Root data-slot="tooltip" {...props} />
}

function TooltipTrigger(props: React.ComponentProps<typeof TooltipPrimitive.Trigger>) {
  return <TooltipPrimitive.Trigger data-slot="tooltip-trigger" {...props} />
}

function TooltipContent({
  className,
  sideOffset = 6,
  collisionPadding = 8,
  children,
  ...props
}: React.ComponentProps<typeof TooltipPrimitive.Content>) {
  // Radix adds the arrow element's measured height to `sideOffset` and centres
  // it on the trigger, so the arrow must be the triangle it measures: a rotated
  // square measures twice what it shows, which pushed the bubble away from the
  // trigger and off-centre. The transparent border only becomes visible in
  // forced-colors mode.
  return (
    <TooltipPrimitive.Portal>
      <TooltipPrimitive.Content
        data-slot="tooltip-content"
        sideOffset={sideOffset}
        collisionPadding={collisionPadding}
        className={cn(
          "z-select-content w-fit origin-(--radix-tooltip-content-transform-origin) rounded-md border border-transparent bg-foreground px-3 py-1.5 text-xs text-balance text-background",
          className,
        )}
        {...props}
      >
        {children}
        <TooltipPrimitive.Arrow
          aria-hidden="true"
          width={12}
          height={6}
          className="block fill-foreground"
        />
      </TooltipPrimitive.Content>
    </TooltipPrimitive.Portal>
  )
}

/** A bold heading over quieter detail lines, inside a TooltipContent. */
function TooltipDetails({ title, children }: Readonly<{ title: React.ReactNode; children: React.ReactNode }>) {
  return (
    <div className="grid max-w-96 gap-0.5 text-start">
      <strong className="text-sm">{title}</strong>
      <div className="grid gap-0.5 opacity-72">{children}</div>
    </div>
  )
}

export { Tooltip, TooltipTrigger, TooltipContent, TooltipDetails, TooltipProvider }
