'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { ChevronDown } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';

import { Button } from '@daoyuan/ui/button';
import { DropdownMenuItem } from '@daoyuan/ui/dropdown-menu';

import {
  NavigationLink,
} from '@daoyuan/workshop-client/shell/NavigationLink';

import { createCharacterPath, createDlcPath, createModPath } from '../routes';
import { PlusIcon } from './Icons';

type CreatePermission = Readonly<{
  canCreateMod: boolean;
  canCreateDlc: boolean;
  disabled?: boolean;
}>;

type CreateOption = Readonly<{
  key: 'character' | WorkshopPackageType;
  label: string;
  href: Route;
}>;

function getCreateOptions(locale: Locale = DEFAULT_LOCALE): readonly CreateOption[] {
  return [
  { key: 'character', label: translate(messages, locale, "createOptions.quickCharacterUpload"), href: createCharacterPath },
  { key: 'mod', label: translate(messages, locale, "createOptions.createMod"), href: createModPath },
  { key: 'dlc', label: translate(messages, locale, "createOptions.createOfficialDlc"), href: createDlcPath },
];
}



function createOptions({
  canCreateDlc,
  canCreateMod,
}: CreatePermission, locale: Locale = DEFAULT_LOCALE): readonly CreateOption[] {
  return getCreateOptions(locale).filter((option) => (
    option.key === 'dlc' ? canCreateDlc : canCreateMod
  ));
}

/** Creation entry points share MOD/DLC options and permission filtering between the desktop header and mobile top bar. */
export function CreateAction(permissions: CreatePermission) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const options = createOptions(permissions, locale);
  const router = useRouter();

  if (options.length === 0) return null;
  if (options.length === 1) {
    return (
      <Button asChild>
        <NavigationLink href={options[0].href} aria-disabled={permissions.disabled} onClick={(event) => { if (permissions.disabled) event.preventDefault(); }}>
          {options[0].label}
          <PlusIcon data-icon="inline-end" />
        </NavigationLink>
      </Button>
    );
  }

  return (
    <DropdownMenuPrimitive.Root key={permissions.disabled ? 'paused' : 'active'}>
      <DropdownMenuPrimitive.Trigger asChild>
        <Button type="button" disabled={permissions.disabled}>
          {translateCopy("dashboardcreateaction.newWork")}<ChevronDown data-icon="inline-end" aria-hidden="true" />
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

/** Mobile top-bar action matches desktop behavior and registers as c-mobile-topbar__action. */
export function CreateTopbarAction(permissions: CreatePermission) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const options = createOptions(permissions, locale);
  const router = useRouter();

  if (options.length === 0) return null;
  if (options.length === 1) {
    return (
      <NavigationLink
        aria-label={options[0].label}
        className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
        href={options[0].href}
        aria-disabled={permissions.disabled}
        onClick={(event) => { if (permissions.disabled) event.preventDefault(); }}
        title={options[0].label}
      >
        <PlusIcon aria-hidden="true" />
      </NavigationLink>
    );
  }

  return (
    <DropdownMenuPrimitive.Root key={permissions.disabled ? 'paused' : 'active'}>
      <DropdownMenuPrimitive.Trigger asChild>
        <button
          type="button"
          disabled={permissions.disabled}
          className="c-mobile-topbar__action c-mobile-topbar__action--highlight"
          aria-label={translateCopy("dashboardcreateaction.newWork")}
          title={translateCopy("dashboardcreateaction.newWork")}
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
          aria-label={translateCopy("dashboardcreateaction.newWork")}
        >
          {options.map((option) => (
            <DropdownMenuItem
              key={option.key}
              disabled={permissions.disabled}
              className="c-mobile-menu__item"
              onSelect={() => { if (!permissions.disabled) router.push(option.href); }}
            >
              <span className="c-mobile-menu__item-label">{option.label}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuPrimitive.Content>
      </DropdownMenuPrimitive.Portal>
    </DropdownMenuPrimitive.Root>
  );
}
