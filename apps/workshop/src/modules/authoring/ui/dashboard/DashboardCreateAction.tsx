'use client';

import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { ChevronDown } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';

import { Button } from '@daoyuan/ui/button';

import {
  WorkshopNavigationLink,
} from '@/modules/shell/ui/WorkshopNavigationLink';

import { createCharacterPath, createDlcPath, createModPath } from '../routes';
import { PlusIcon } from './DashboardIcons';

type CreatePermission = Readonly<{
  canCreateMod: boolean;
  canCreateDlc: boolean;
  disabled?: boolean;
}>;

type CreateOption = Readonly<{
  key: 'character' | 'mod' | 'dlc';
  label: string;
  href: Route;
}>;

const CREATE_OPTIONS: readonly CreateOption[] = [
  { key: 'character', label: '快速上传角色', href: createCharacterPath },
  { key: 'mod', label: '创建 MOD', href: createModPath },
  { key: 'dlc', label: '创建官方 DLC', href: createDlcPath },
];

function createOptions({
  canCreateDlc,
  canCreateMod,
}: CreatePermission): readonly CreateOption[] {
  return CREATE_OPTIONS.filter((option) => (
    option.key === 'dlc' ? canCreateDlc : canCreateMod
  ));
}

/**
 * 创作中心的新建入口:桌面页头按钮与移动端顶栏 action 共享同一份
 * 「创建 MOD / 创建官方 DLC」选项与权限过滤。
 */
export function DashboardCreateAction(permissions: CreatePermission) {
  const options = createOptions(permissions);
  const router = useRouter();

  if (options.length === 0) return null;
  if (options.length === 1) {
    return (
      <Button asChild>
        <WorkshopNavigationLink href={options[0].href} aria-disabled={permissions.disabled} onClick={(event) => { if (permissions.disabled) event.preventDefault(); }}>
          {options[0].label}
          <PlusIcon data-icon="inline-end" />
        </WorkshopNavigationLink>
      </Button>
    );
  }

  return (
    <DropdownMenuPrimitive.Root key={permissions.disabled ? 'paused' : 'active'}>
      <DropdownMenuPrimitive.Trigger asChild>
        <Button type="button" disabled={permissions.disabled}>
          新建作品
          <ChevronDown data-icon="inline-end" aria-hidden="true" />
        </Button>
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          align="end"
          className="c-dashboard-menu__panel"
          collisionPadding={12}
          sideOffset={6}
        >
          {options.map((option) => (
            <DropdownMenuPrimitive.Item
              key={option.key}
              disabled={permissions.disabled}
              className="c-menu__item"
              onSelect={() => { if (!permissions.disabled) router.push(option.href); }}
            >
              {option.label}
            </DropdownMenuPrimitive.Item>
          ))}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}

/** 移动端顶栏独立 action:与桌面按钮行为一致,注册为 `c-mobile-topbar__action`。 */
export function DashboardCreateTopbarAction(permissions: CreatePermission) {
  const options = createOptions(permissions);
  const router = useRouter();

  if (options.length === 0) return null;
  if (options.length === 1) {
    return (
      <WorkshopNavigationLink
        aria-label={options[0].label}
        className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
        href={options[0].href}
        aria-disabled={permissions.disabled}
        onClick={(event) => { if (permissions.disabled) event.preventDefault(); }}
        title={options[0].label}
      >
        <PlusIcon aria-hidden="true" />
      </WorkshopNavigationLink>
    );
  }

  return (
    <DropdownMenuPrimitive.Root key={permissions.disabled ? 'paused' : 'active'}>
      <DropdownMenuPrimitive.Trigger asChild>
        <button
          type="button"
          disabled={permissions.disabled}
          className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
          aria-label="新建作品"
          title="新建作品"
        >
          <PlusIcon aria-hidden="true" />
        </button>
      </DropdownMenuPrimitive.Trigger>
      <DropdownMenuPrimitive.Portal>
        <DropdownMenuPrimitive.Content
          loop
          align="end"
          side="bottom"
          sideOffset={6}
          collisionPadding={12}
          className="c-mobile-menu"
          aria-label="新建作品"
        >
          {options.map((option) => (
            <DropdownMenuPrimitive.Item
              key={option.key}
              disabled={permissions.disabled}
              className="c-mobile-menu__item"
              onSelect={() => { if (!permissions.disabled) router.push(option.href); }}
            >
              <span className="c-mobile-menu__item-label">{option.label}</span>
            </DropdownMenuPrimitive.Item>
          ))}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
