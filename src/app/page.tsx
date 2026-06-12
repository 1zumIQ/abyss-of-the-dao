import { redirect } from 'next/navigation';
import { DEFAULT_VERSION_KEY } from '../config/versions';
import { versionPath } from '../domain/characterRoute';

export default function Page() {
  redirect(versionPath(DEFAULT_VERSION_KEY));
}
