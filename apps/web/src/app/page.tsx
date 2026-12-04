import { FoundationDashboard } from '@/components/foundation-dashboard';
import { fetchPublicPlatformStatus } from '@/lib/api-client';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const snapshot = await fetchPublicPlatformStatus();

  return (
    <main>
      <FoundationDashboard
        initialHealth={snapshot.health}
        initialSystemInfo={snapshot.systemInfo}
        initialReachable={snapshot.apiReachable}
      />
    </main>
  );
}
