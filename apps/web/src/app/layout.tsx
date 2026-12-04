import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'SalesFlow ERP — Platform Foundation',
  description: 'Multi-tenant organization, branch, and modular platform foundation console.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
