import type { ReactNode } from 'react';

import { SessionKeeper } from '@/components/SessionKeeper';
import { Sidebar } from '@/components/Sidebar';
import { TopBar } from '@/components/TopBar';
import { loadShell } from '@/server/queries/orders.query';

const ROLE_NAMES = { SUPERADMIN: 'Administrador', STA_OPERATOR: 'Operador' } as const;

export default async function PanelLayout({ children }: Readonly<{ children: ReactNode }>) {
  const { staff, months, pendingFailures } = await loadShell();
  return (
    <div className="min-h-screen min-w-[1024px]">
      <SessionKeeper />
      <Sidebar
        email={staff.email}
        pendingFailures={pendingFailures}
        roleName={ROLE_NAMES[staff.role]}
      />
      <div className="pl-[200px]">
        <TopBar months={months} />
        <main className="mx-auto max-w-[1360px] space-y-4 px-6 py-5">{children}</main>
      </div>
    </div>
  );
}
