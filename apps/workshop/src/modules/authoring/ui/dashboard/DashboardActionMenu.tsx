'use client';

import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import type { ComponentProps, ReactNode } from 'react';

interface DashboardActionMenuProps {
  children: ReactNode;
  label: string;
}

export function DashboardActionMenu({ children, label }: DashboardActionMenuProps) {
  return (
    <DropdownMenuPrimitive.Root>
      <DropdownMenuPrimitive.Trigger className="c-dashboard-menu-trigger" aria-label={label}>
        <span className="c-dashboard-menu-trigger__dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </span>
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          className="c-dashboard-menu__panel"
          align="end"
          sideOffset={6}
          collisionPadding={12}
        >
          {children}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}

export function DashboardActionMenuItem({
  className,
  ...props
}: ComponentProps<typeof DropdownMenuPrimitive.Item>) {
  return (
    <DropdownMenuPrimitive.Item
      className={className ? `c-menu__item ${className}` : 'c-menu__item'}
      {...props}
    />
  );
}

export function DashboardActionMenuSeparator(
  props: ComponentProps<typeof DropdownMenuPrimitive.Separator>,
) {
  return <DropdownMenuPrimitive.Separator className="c-menu__separator" {...props} />;
}
