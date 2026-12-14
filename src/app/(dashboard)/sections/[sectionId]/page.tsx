import { notFound } from 'next/navigation';
import { DEFAULT_WORKSPACE_USER_ID, getSectionDetails } from '@/lib/db/workshop';
import { SectionDevicesView } from '@/components/workshop/SectionDevicesView';

export const dynamic = 'force-dynamic';

export default async function SectionDetailPage({
  params,
}: {
  params: Promise<{ sectionId: string }>;
}) {
  const { sectionId } = await params;
  const details = await getSectionDetails(sectionId, DEFAULT_WORKSPACE_USER_ID);
  if (!details) {
    notFound();
  }

  return (
    <SectionDevicesView
      section={details.section}
      initialDevices={details.devices}
      manuals={details.manuals}
      conversations={details.conversations}
    />
  );
}
