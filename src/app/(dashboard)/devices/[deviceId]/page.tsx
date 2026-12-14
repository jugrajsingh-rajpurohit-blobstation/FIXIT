import { notFound } from 'next/navigation';
import { DEFAULT_WORKSPACE_USER_ID, getDeviceWorkspaceData } from '@/lib/db/workshop';
import { DeviceWorkspace } from '@/components/devices/DeviceWorkspace';

export const dynamic = 'force-dynamic';

export default async function DevicePage({
  params,
  searchParams,
}: {
  params: Promise<{ deviceId: string }>;
  searchParams: Promise<{ tab?: string; conversationId?: string }>;
}) {
  const { deviceId } = await params;
  const sp = await searchParams;
  const data = await getDeviceWorkspaceData(deviceId, DEFAULT_WORKSPACE_USER_ID);

  if (!data) {
    notFound();
  }

  const allowedTabs = ['chat', 'manuals', 'history', 'parts'] as const;
  const initialTab = allowedTabs.includes(sp.tab as (typeof allowedTabs)[number])
    ? (sp.tab as (typeof allowedTabs)[number])
    : 'chat';

  return (
    <DeviceWorkspace
      device={data.device}
      section={data.section}
      initialManuals={data.manuals}
      initialCandidates={data.candidates}
      initialConversations={data.conversations}
      initialMessages={data.messages}
      initialSavedParts={data.savedParts}
      initialTab={initialTab}
      initialConversationId={sp.conversationId}
    />
  );
}
