import { redirect } from 'next/navigation';

/** Compatibility route for bookmarks created before V1 became local-only. */
export default function LegacyWorkshopConfigurationPage() {
  redirect('/workshop/configurations');
}
