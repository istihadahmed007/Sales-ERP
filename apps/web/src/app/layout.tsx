import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { AppShell } from '@/features/layout/AppShell';
import { ErpProvider } from '@/features/store/ErpContext';
import './globals.css';

export const metadata: Metadata = {
  title: 'SalesFlow ERP — Connected Business Operations Platform',
  description:
    'Production Sales ERP connected to Supabase PostgreSQL, Google Contacts, Gmail/SMTP, and server-side workflow automation.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">
        <ErpProvider>
          <AppShell>{children}</AppShell>
        </ErpProvider>
      </body>
    </html>
  );
}
