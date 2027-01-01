import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getMe } from './auth.functions';
import type { Role } from './constants';

const TOKEN_KEY = 'vet_token';
const LOC_KEY = 'vet_loc';

export const readToken = () => (typeof window === 'undefined' ? '' : localStorage.getItem(TOKEN_KEY) ?? '');
export const saveToken = (t: string) => localStorage.setItem(TOKEN_KEY, t);
export const clearToken = () => localStorage.removeItem(TOKEN_KEY);

type LocInfo = { id: string; name: string; kind: string; isCentral: boolean; parentId: string };
export type Me = { id: string; name: string; role: Role; roleTitle?: string; canConsume?: boolean; canRequest?: boolean; permissions?: string[]; geoRequired?: boolean; attendanceTracked?: boolean; mustChangePassword?: boolean; allowed: LocInfo[]; locations: LocInfo[] };

type Session = {
  token: string;
  me: Me;
  loc: string;
  locInfo: LocInfo;
  setLoc: (id: string) => void;
  can: (...roles: Role[]) => boolean;
  /** Shorthand for server calls scoped to the current location. */
  q: { token: string; loc: string };
};

const Ctx = createContext<Session | null>(null);

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside provider');
  return s;
}

export function useMe(token: string) {
  return useQuery({ queryKey: ['me', token], queryFn: () => getMe({ data: { token } }), enabled: Boolean(token), retry: false, staleTime: 60_000 });
}

export function SessionProvider({ token, me, children }: { token: string; me: Me; children: ReactNode }) {
  const [loc, setLocState] = useState(() => {
    const saved = localStorage.getItem(LOC_KEY);
    return me.allowed.find(l => l.id === saved)?.id ?? me.allowed[0]?.id ?? '';
  });
  useEffect(() => {
    if (!me.allowed.some(l => l.id === loc) && me.allowed[0]) setLocState(me.allowed[0].id);
  }, [me, loc]);
  const qc = useQueryClient();
  const setLoc = useCallback(
    (id: string) => {
      localStorage.setItem(LOC_KEY, id);
      setLocState(id);
      qc.removeQueries({ predicate: q => q.queryKey[0] !== 'me' });
    },
    [qc],
  );
  const locInfo = me.allowed.find(l => l.id === loc) ?? me.allowed[0];
  const value: Session = {
    token,
    me,
    loc,
    locInfo,
    setLoc,
    can: (...roles) => roles.includes(me.role),
    q: { token, loc },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
