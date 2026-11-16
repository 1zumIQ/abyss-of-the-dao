'use client';
import './management-loading.css';

import { AppEntranceHold } from '@daoyuan/ui/app-entrance';

/**
 * What the loading content turns into: a searchable list's toolbar over its rows, one lane's table
 * among several on the page, or a record page's stacked sections.
 */
export type ManagementLoadingShape = 'lane' | 'list' | 'record';

/**
 * The one loading layer of a review or administration page: a skeleton in the content's final
 * shape under the frame's rail and page head. A document load keeps the entrance preloader over it.
 */
export function ManagementLoading({
  description,
  shape = 'list',
  title,
}: Readonly<{ description: string; shape?: ManagementLoadingShape; title: string }>) {
  return (
    <div aria-label={title} className="c-admin-skel" role="status">
      <AppEntranceHold />
      {shape === 'record' ? (
        <div aria-hidden="true" className="c-admin-skel__record">
          {[0, 1, 2].map((section) => <span key={section} className="c-skeleton c-admin-skel__section" />)}
        </div>
      ) : (
        <>
          {shape === 'list' ? (
            <div aria-hidden="true" className="c-admin-skel__toolbar">
              <span className="c-skeleton c-admin-skel__search" />
              <span className="c-skeleton c-admin-skel__filter" />
              <span className="c-skeleton c-admin-skel__filter" />
            </div>
          ) : null}
          <div aria-hidden="true" className="c-admin-skel__table">
            {(shape === 'list' ? [0, 1, 2] : [0, 1]).map((row) => (
              <div key={row} className="c-admin-skel__row">
                <span className="c-skeleton c-admin-skel__cover" />
                <span className="c-admin-skel__text">
                  <span className="c-skeleton c-admin-skel__line" />
                  <span className="c-skeleton c-admin-skel__line" />
                </span>
                <span className="c-skeleton c-admin-skel__pill" />
              </div>
            ))}
          </div>
        </>
      )}
      <span className="sr-only">{description}</span>
    </div>
  );
}
