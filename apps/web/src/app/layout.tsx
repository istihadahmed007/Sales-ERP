import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AppShell } from '@/features/layout/AppShell';
import { ErpProvider } from '@/features/store/ErpContext';
import { serializePublicConfigScript } from '@/lib/runtime-config';
import { resolveServerPublicConfig } from '@/lib/runtime-config.server';
import './globals.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'SalesFlow ERP — Connected Business Operations Platform',
  description:
    'Production Sales ERP connected to Supabase PostgreSQL, Google Contacts, Gmail/SMTP, and server-side workflow automation.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  const publicConfig = resolveServerPublicConfig();

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script
          id="salesflow-public-config"
          dangerouslySetInnerHTML={{
            __html: serializePublicConfigScript(publicConfig),
          }}
        />
      </head>
      <body className="min-h-screen antialiased">
        <ErpProvider>
          <AppShell>{children}</AppShell>
        </ErpProvider>
      </body>
    </html>
  );
}
