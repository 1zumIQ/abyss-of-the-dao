'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { draftEditorPath } from '../routes';

const SECTIONS = [
  ['basic', '基本信息'],
  ['entries', '内容条目'],
  ['assets', '图片与样式'],
  ['relations', '依赖与冲突'],
  ['readme', 'README'],
  ['release', '版本与提交'],
] as const;

function currentSection(pathname: string): string {
  return SECTIONS.find(([id]) => pathname.includes(`/${id}`))?.[0] ?? 'basic';
}

export interface EditorSectionNavProps {
  draftId: string;
}

export function EditorSectionNav({ draftId }: EditorSectionNavProps) {
  const pathname = usePathname();
  const selected = currentSection(pathname);

  return (
    <nav className="c-editor-section-nav" aria-label="草稿编辑区域">
      <ol>
        {SECTIONS.map(([id, label], index) => (
          <li key={id}>
            <Link
              href={draftEditorPath(draftId, id)}
              aria-current={selected === id ? 'page' : undefined}
            >
              <span>{index + 1}</span>
              {label}
            </Link>
          </li>
        ))}
      </ol>
    </nav>
  );
}
