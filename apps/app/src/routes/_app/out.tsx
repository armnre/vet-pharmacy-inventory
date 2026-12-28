import { Navigate, createFileRoute } from '@tanstack/react-router';
import { z } from 'zod';

/** Old combined «out» URL; every tab now lives on its own page. */
export const Route = createFileRoute('/_app/out')({
  validateSearch: z.object({ tab: z.enum(['use', 'send', 'receive', 'requests']).optional(), code: z.string().optional() }),
  component: LegacyOut,
});

function LegacyOut() {
  const { tab = 'use', code } = Route.useSearch();
  if (tab === 'send') return <Navigate to="/send" replace />;
  if (tab === 'requests') return <Navigate to="/requests" replace />;
  if (tab === 'receive') return <Navigate to="/receive" replace />;
  return <Navigate to="/use" search={code ? { code } : undefined} replace />;
}
