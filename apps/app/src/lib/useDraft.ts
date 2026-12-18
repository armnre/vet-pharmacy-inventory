import { useEffect, useState } from 'react';

/** useState that survives a reload: the value is kept in this browser's localStorage until cleared. */
export function useDraft<T>(key: string, initial: T) {
  const k = `vp-draft:${key}`;
  const [v, setV] = useState<T>(() => {
    if (typeof window === 'undefined') return initial;
    try {
      const raw = window.localStorage.getItem(k);
      return raw ? (JSON.parse(raw) as T) : initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      window.localStorage.setItem(k, JSON.stringify(v));
    } catch {
      /* storage full or blocked: the form still works, just without a draft */
    }
  }, [k, v]);
  const clear = () => {
    window.localStorage.removeItem(k);
    setV(initial);
  };
  return [v, setV, clear] as const;
}
