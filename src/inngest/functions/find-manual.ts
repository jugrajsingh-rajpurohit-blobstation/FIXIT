import { inngest } from '@/inngest/client';
import { runManualFinderForDevice } from '@/lib/manuals/finder';

export const findManualFunction = inngest.createFunction(
  {
    id: 'find-manual-online',
    triggers: [{ event: 'manual/find.requested' }],
    retries: 1,
    throttle: {
      limit: 4,
      period: '1m',
      key: 'event.data.userId',
    },
  },
  async ({ event, step }) => {
    const { deviceId, userId } = event.data as {
      deviceId: string;
      userId: string;
    };

    const candidates = await step.run('discover-and-verify-manuals', async () => {
      return await runManualFinderForDevice({ deviceId, userId });
    });

    return { count: candidates.length };
  }
);
