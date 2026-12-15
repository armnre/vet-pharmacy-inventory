import { useQuery } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';
import { getAuthMode } from '../lib/auth.functions';

/** Red bar shown while SMS_PROVIDER=demo: anyone who knows a registered number can sign in (section 13). */
export function DemoBanner() {
  const { data } = useQuery({ queryKey: ['authMode'], queryFn: () => getAuthMode(), staleTime: 5 * 60_000 });
  if (!data?.demoSms) return null;
  return (
    <div role="alert" className="sticky top-0 z-50 flex items-center justify-center gap-2 bg-destructive px-3 py-2 text-center text-xs font-bold text-destructive-foreground">
      <TriangleAlert className="h-4 w-4 shrink-0" aria-hidden />
      حالت دمو پیامک فعال است — کد ورود روی صفحه نمایش داده می‌شود
    </div>
  );
}
