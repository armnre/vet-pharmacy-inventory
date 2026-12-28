import { useSession } from '../lib/session';
import type { Role } from '../lib/constants';
import { effectivePermissions, type PermKey } from '../lib/permissions';
import { Link } from '@tanstack/react-router';
import { ShieldX } from 'lucide-react';
import { Empty } from './ui-bits';

/** Role gate: base role must match, and when `perm` is given the user's permission matrix must grant it too. */
export function RoleGate({ roles, perm, children }: { roles: Role[]; perm?: PermKey; children: React.ReactNode }) {
  const { me } = useSession();
  const perms = me.permissions ?? effectivePermissions(me.role, null, { canConsume: me.canConsume, canRequest: me.canRequest });
  if (!roles.includes(me.role) || (perm && !perms.includes(perm))) {
    return (
      <Empty>
        <span className="flex flex-col items-center gap-2">
          <ShieldX aria-hidden className="h-6 w-6 text-muted-foreground" />
          <span>به این بخش دسترسی ندارید.</span>
          <Link to="/" className="mt-1 text-sm font-semibold text-primary">
            بازگشت به خانه
          </Link>
        </span>
      </Empty>
    );
  }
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
