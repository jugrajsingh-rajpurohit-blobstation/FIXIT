import { DEFAULT_WORKSPACE_USER_ID, listSectionsWithStats } from '@/lib/db/workshop';
import { SectionsManager } from '@/components/workshop/SectionsManager';

export const dynamic = 'force-dynamic';

export default async function SectionsPage() {
  const sections = await listSectionsWithStats(DEFAULT_WORKSPACE_USER_ID);
  return <SectionsManager initialSections={sections} />;
}
