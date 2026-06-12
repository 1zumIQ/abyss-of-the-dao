import Link from 'next/link';
import { DEFAULT_VERSION_KEY } from '../../../../config/versions';
import { versionPath } from '../../../../domain/characterRoute';

export default function CharacterNotFound() {
  return (
    <main className="l-app-shell">
      <div className="c-state-view c-state-view--error">
        <p>未找到这个版本中的人物</p>
        <Link href={versionPath(DEFAULT_VERSION_KEY)}>返回默认版本</Link>
      </div>
    </main>
  );
}
