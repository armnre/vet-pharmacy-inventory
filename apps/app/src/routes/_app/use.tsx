import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { Syringe } from 'lucide-react';
import { PageHeader } from '../../components/BackHeader';
import { RoleGate } from '../../components/RoleGate';
import { UseTab } from '../../components/out/UseTab';

export const Route = createFileRoute('/_app/use')({
  validateSearch: z.object({ code: z.string().optional() }),
  component: UsePage,
});

function UsePage() {
  const { code } = Route.useSearch();
  return (
    <RoleGate roles={['admin', 'keeper', 'branch']} perm="consume">
      <div>
        <PageHeader icon={Syringe} title="ثبت مصرف" subtitle="ثبت مصرف دارو با اسکن بسته" />
        <UseTab initialCode={code} />
      </div>
    </RoleGate>
  );
}
