'use client';

import Link from 'next/link';
import { useI18n } from '@/lib/context/I18nContext';
import PageWrapper from '@/components/PageWrapper';
import { Users, UserCog, Truck, Landmark, HandCoins, UserRound } from 'lucide-react';

const links = [
  { href: '/owner/owner-transactions', key: 'ownerAccount', icon: <HandCoins size={20} /> },
  { href: '/owner/employees', key: 'employees', icon: <UserCog size={20} /> },
  { href: '/owner/customers', key: 'customers', icon: <Users size={20} /> },
  { href: '/owner/suppliers', key: 'suppliers', icon: <Truck size={20} /> },
  { href: '/owner/lenders', key: 'lenders', icon: <Landmark size={20} /> },
  { href: '/owner/others', key: 'others', icon: <UserRound size={20} /> },
];

export default function PeoplePage() {
  const { t } = useI18n();
  return (
    <PageWrapper title={t('people')} description={t('peopleOverview')} breadcrumb={[t('businessOwner'), t('people')]}>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {links.map((link) => (
          <Link key={link.href} href={link.href} className="surface-card flex items-center gap-3 p-5 hover:shadow-md transition-shadow">
            <span className="rounded-lg bg-primary/10 p-2 text-primary">{link.icon}</span>
            <span className="font-semibold text-foreground">{t(link.key)}</span>
          </Link>
        ))}
      </div>
    </PageWrapper>
  );
}
