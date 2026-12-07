import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = {
  title: 'SalesFlow ERP — Multi-Business Operations Platform',
  description:
    'Production-grade multi-tenant ERP covering CRM, Inventory, Procurement, Double-Entry Accounting, Sales, Retail POS, Travel & Visa, Automation, and AI.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
