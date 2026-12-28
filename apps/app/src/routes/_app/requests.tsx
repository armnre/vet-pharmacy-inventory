import { createFileRoute } from '@tanstack/react-router';
import { ClipboardList } from 'lucide-react';
import { PageHeader } from '../../components/BackHeader';
import { RoleGate } from '../../components/RoleGate';
import { RequestsTab } from '../../components/out/RequestsTab';

export const Route = createFileRoute('/_app/requests')({ component: RequestsPage });

function RequestsPage() {
  return (
    <RoleGate roles={['admin', 'keeper', 'branch']}>
      <div>
        <PageHeader icon={ClipboardList} title="درخواست دارو" subtitle="درخواست داخلی یک دارو از انبار، تأیید و آماده‌سازی جعبه" />
        <RequestsTab />
      </div>
    </RoleGate>
  );
}
