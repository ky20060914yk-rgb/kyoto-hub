'use client';

import { authedFetch } from '@/components/auth/AuthProvider';
import { auth } from '@/lib/firebase/client';
import { isKuEmail } from '@/lib/ku';

/** Calls a Route Handler with the user's ID token; throws the server's Japanese message on failure. */
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init;
  // Writes need a verified KU address (server enforces this too); guide the
  // user to verification instead of surfacing a raw server error.
  const method = (rest.method ?? 'GET').toUpperCase();
  const u = auth.currentUser;
  if (method !== 'GET' && !(u?.emailVerified && isKuEmail(u.email ?? ''))) {
    throw new Error('この操作にはメール確認が必要です。画面上部のバナーから確認してください。');
  }
  const res = await authedFetch(path, { ...rest, body: json === undefined ? rest.body : JSON.stringify(json) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error ?? '通信に失敗しました。');
  return data as T;
}
