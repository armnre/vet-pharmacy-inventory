import { useSession } from '../lib/session';
import type { Role } from '../lib/constants';
import { Empty } from './ui-bits';

export function RoleGate({ roles, children }: { roles: Role[]; children: React.ReactNode }) {
  const { me } = useSession();
  if (!roles.includes(me.role)) return <Empty>به این بخش دسترسی ندارید.</Empty>;
  return <>{children}</>;
}

export function ListSkeleton() {
  return (
    <div className="space-y-3">
      {[0, 1, 2].map(i => (
        <div key={i} className="h-24 animate-pulse rounded-[18px] bg-muted" />
      ))}
    </div>
  );
}
