'use client';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import type { ComponentPropsWithoutRef, FormEvent } from 'react';

type FilterFormProps = Omit<ComponentPropsWithoutRef<'form'>, 'action' | 'method' | 'onSubmit'> & Readonly<{
  /** The unfiltered list route; native submission (before hydration) falls back to a GET to it. */
  action: Route;
  /**
   * The canonical list URL for the submitted fields, built by the list's route builder. `field` returns a
   * field's value only when it is one of `options`, so malformed values fall back to the builder's default.
   */
  hrefFor: (field: <Option extends string>(name: string, options: readonly Option[]) => Option | undefined) => Route;
}>;

/**
 * A list filter form that rewrites the current history entry with the filtered URL. Filters are views of one
 * list, so Back leaves the list instead of undoing each filter, and returning to it restores the last one.
 */
export function FilterForm({ action, hrefFor, ...props }: FilterFormProps) {
  const router = useRouter();
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    router.replace(hrefFor((name, options) => {
      const value = data.get(name);
      return options.find((option) => option === value);
    }), { scroll: false });
  };
  return <form {...props} action={action} method="get" onSubmit={submit} />;
}
