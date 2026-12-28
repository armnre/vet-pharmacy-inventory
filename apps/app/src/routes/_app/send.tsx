import { createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';
import { Send } from 'lucide-react';
import { PageHeader } from '../../components/BackHeader';
import { RoleGate } from '../../components/RoleGate';
import { SendTab } from '../../components/out/SendTab';

export const Route = createFileRoute('/_app/send')({
  validateSearch: z.object({ draft: z.string().optional() }),
  component: SendPage,
});

function SendPage() {
  const { draft } = Route.useSearch();
  return (
    <RoleGate roles={['admin', 'keeper']} perm="send">
      <div>
        <PageHeader icon={Send} title="ارسال جعبه" subtitle="بسته‌ها را در حواله بگذارید و به محل دیگر بفرستید" />
        <SendTab initialDraftId={draft} />
      </div>
    </RoleGate>
  );
}
