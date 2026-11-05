import { failed } from '@daoyuan/cli/operation';

import { defineOperation } from '../../../kernel/operation';
import { workshopPackageListContract } from '../package-contract';
import { readAuthoringPackages, readPackageList } from '../package-client';
import { operatorClient } from '../stages';

export default defineOperation(workshopPackageListContract, async (input, context) => {
  if (input.ownership !== undefined && !input.authoring) throw failed('--ownership requires --authoring');
  const client = await operatorClient(input.target, context);
  const items: unknown[] = [];
  let pages = 0;
  let nextCursor: string | null = null;
  let nextOffset: number | null = null;
  const cursors = new Set<string>();
  do {
    pages += 1;
    if (input.authoring) {
      const page = await context.steps.run(`read-page-${pages}`, () => readAuthoringPackages(client, {
        type: input.type, query: input.query, ownership: input.ownership ?? 'mine', offset: items.length,
      }));
      items.push(...page.packages);
      nextOffset = items.length < page.pagination.totalCount ? items.length : null;
      if (nextOffset !== null && page.packages.length === 0) throw failed('The authoring dashboard returned an empty page before its total count');
    } else {
      const page = await context.steps.run(`read-page-${pages}`, () => readPackageList(client, {
        type: input.type, query: input.query, cursor: nextCursor,
      }));
      items.push(...page.items);
      nextCursor = page.nextCursor;
      if (nextCursor !== null) {
        if (cursors.has(nextCursor)) throw failed('The Registry returned a repeated pagination cursor');
        cursors.add(nextCursor);
      }
    }
  } while (input.all && (nextCursor !== null || nextOffset !== null));
  const data = {
    target: input.target, source: input.authoring ? 'authoring' : 'registry',
    ...(input.authoring ? { ownership: input.ownership ?? 'mine' } : {}),
    type: input.type, query: input.query ?? null, pages, count: items.length,
    complete: nextCursor === null && nextOffset === null, nextCursor, nextOffset, items,
  };
  const artifactPath = await context.artifacts.writeJson('packages.json', data);
  return { status: 'passed', artifactPath, data };
});
