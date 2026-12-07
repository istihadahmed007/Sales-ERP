import { Suspense } from 'react';
import { ContactsPage } from '@/features/contacts/ContactsPage';

export default function ContactsRoute() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-[#64657e]">
          Loading contacts…
        </div>
      }
    >
      <ContactsPage />
    </Suspense>
  );
}
