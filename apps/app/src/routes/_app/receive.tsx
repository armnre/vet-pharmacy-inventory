import { createFileRoute, Navigate } from '@tanstack/react-router';
import { z } from 'zod';
import { PackageCheck } from 'lucide-react';
import { PageHeader } from '../../components/BackHeader';
import { RoleGate } from '../../components/RoleGate';
import { InboundTab } from '../../components/out/InboundTab';
import { useSession } from '../../lib/session';

/**
 * Box receiving (دریافت جعبه). `/receive?mode=box` is the box page; old links `/receive?mode=invoice|single`
 * and bare `/receive` for stock users still open goods-in, while bare `/receive` for branch/farm stays on boxes.
 */
export const Route = createFileRoute('/_app/receive')({
  validateSearch: z.object({ mode: z.enum(['invoice', 'single', 'box']).optional() }),
  component: ReceivePage,
});

function ReceivePage() {
  const { mode } = Route.useSearch();
  const { can } = useSession();
  if (mode === 'invoice' || mode === 'single') return <Navigate to="/goods-in" search={{ mode }} replace />;
  if (!mode && can('admin', 'keeper')) return <Navigate to="/goods-in" replace />;
  return (
    <RoleGate roles={['admin', 'keeper', 'branch']} perm="box-receive">
      <div>
        <PageHeader icon={PackageCheck} title="دریافت جعبه" subtitle="همهٔ اقلام سالم فرض می‌شود؛ فقط اقلام کم را به‌عنوان مغایرت علامت بزنید" />
        <InboundTab />
      </div>
    </RoleGate>
  );
}
