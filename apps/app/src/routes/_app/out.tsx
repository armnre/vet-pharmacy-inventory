import { Navigate, createFileRoute, useNavigate } from '@tanstack/react-router';
import { z } from 'zod';
import { Segmented } from '../../components/Segmented';
import { ClipboardList, Send, Syringe } from 'lucide-react';
import { useSession } from '../../lib/session';
import { RoleGate } from '../../components/RoleGate';
import { UseTab } from '../../components/out/UseTab';
import { SendTab } from '../../components/out/SendTab';
import { PageHeader } from '../../components/BackHeader';
import { PackageMinus } from 'lucide-react';
import { RequestsTab } from '../../components/out/RequestsTab';

const TABS = [
  { k: 'use', label: 'ثبت مصرف', icon: Syringe },
  { k: 'send', label: 'ارسال جعبه', icon: Send },
  { k: 'requests', label: 'درخواست دارو', icon: ClipboardList },
] as const;

export const Route = createFileRoute('/_app/out')({
  validateSearch: z.object({ tab: z.enum(['use', 'send', 'receive', 'requests']).optional(), code: z.string().optional() }),
  component: () => (
    <RoleGate roles={['admin', 'keeper', 'branch']}>
      <Out />
    </RoleGate>
  ),
});

function Out() {
  const { can } = useSession();
  const { tab = 'use', code } = Route.useSearch();
  const nav = useNavigate({ from: '/out' });
  if (tab === 'receive') return <Navigate to="/receive" search={{ mode: 'box' }} replace />;
  const tabs = TABS.filter(t => t.k !== 'send' || can('admin', 'keeper'));
  const cur = tabs.some(t => t.k === tab) ? tab : 'use';
  return (
    <div>
      <PageHeader icon={PackageMinus} title="خروج و جابه‌جایی" subtitle="ثبت مصرف، ارسال جعبه و درخواست دارو از انبار" />
      <Segmented<typeof cur> value={cur} onChange={k => nav({ search: { tab: k } })} options={tabs.map(t => ({ value: t.k, label: t.label, icon: t.icon }))} />
      {cur === 'use' && <UseTab initialCode={code} />}
      {cur === 'send' && <SendTab />}
      {cur === 'requests' && <RequestsTab />}
    </div>
  );
}
