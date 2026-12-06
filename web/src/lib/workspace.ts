import { useEffect, useState } from 'react';
import { api } from './api.ts';
import { denialMessage } from './app.tsx';

export type PermittedCase = { id: string; caseNumber: string; title: string };
export type Assignment = { id: string; full_name: string; designation: string; role: string };
export type CasePeople = { assignments: Assignment[] };

export const requestMessage = (error: unknown) => denialMessage(error)?.body || String(error);
export const ref = (value: string) => encodeURIComponent(value);

/** Discard responses after a scope change; never render data from the previous URL. */
export function useApiResource<T>(path: string, revision = 0) {
  const [result, setResult] = useState<{ path: string; revision: number; data: T | null; error: string | null } | null>(null);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let current = true;
    setResult(null);
    api.get<T>(path).then((data) => {
      if (current) setResult({ path, revision, data, error: null });
    }).catch((error) => {
      if (current) setResult({ path, revision, data: null, error: requestMessage(error) });
    });
    return () => { current = false; };
  }, [path, revision, retry]);
  const matching = result?.path === path && result.revision === revision ? result : null;
  return { data: matching?.data ?? null, error: matching?.error ?? null, retry: () => setRetry((n) => n + 1) };
}
