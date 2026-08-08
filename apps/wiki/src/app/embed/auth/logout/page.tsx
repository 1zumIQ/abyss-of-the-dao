import { LogoutControl } from './LogoutControl';

export const dynamic = 'force-static';
export const revalidate = false;

export default function EmbedAuthLogoutPage() {
  return <LogoutControl />;
}
