'use client';

import { useState, useSyncExternalStore } from 'react';
import { Button } from '@/components/ui/Button';
import {
  signInWithGoogle, authErrorMessage, GoogleLinkRequiredError,
} from '@/lib/firebase/auth-actions';

/**
 * "Sign in with the KU student Google account" — skips the confirmation
 * mail entirely, which was the funnel's biggest drop-off.
 */
export function GoogleButton({ label, referralCode, onSuccess, onError, onLinkRequired }: {
  label: string;
  referralCode?: string;
  onSuccess: () => void;
  onError: (message: string) => void;
  onLinkRequired?: (e: GoogleLinkRequiredError) => void;
}) {
  const [busy, setBusy] = useState(false);
  const inApp = useInAppBrowser();

  async function click() {
    setBusy(true);
    try {
      await signInWithGoogle(referralCode);
      onSuccess();
    } catch (e) {
      if (e instanceof GoogleLinkRequiredError && onLinkRequired) onLinkRequired(e);
      else onError(authErrorMessage(e));
      setBusy(false);
    }
  }

  if (inApp) return null;
  return (
    <div className="flex flex-col gap-2">
      <Button type="button" variant="secondary" loading={busy} onClick={click}>
        <svg className="size-5" viewBox="0 0 24 24" aria-hidden>
          <path fill="var(--color-google-blue)" d="M23.5 12.3c0-.9-.1-1.5-.3-2.2H12v4.3h6.5c-.1 1.1-.8 2.7-2.4 3.8l3.7 2.9c2.2-2.1 3.7-5.1 3.7-8.8z" />
          <path fill="var(--color-google-green)" d="M12 24c3.2 0 5.9-1.1 7.9-2.9l-3.7-2.9c-1 .7-2.4 1.2-4.2 1.2-3.2 0-5.9-2.1-6.8-5L1.3 17.2C3.3 21.2 7.3 24 12 24z" />
          <path fill="var(--color-google-yellow)" d="M5.2 14.4c-.2-.7-.4-1.5-.4-2.4s.1-1.7.4-2.4L1.3 6.8C.5 8.4 0 10.1 0 12s.5 3.6 1.3 5.2l3.9-2.8z" />
          <path fill="var(--color-google-red)" d="M12 4.7c1.8 0 3 .8 3.7 1.4l3.3-3.2C17.9 1.1 15.2 0 12 0 7.3 0 3.3 2.8 1.3 6.8l3.9 2.8c.9-2.8 3.6-4.9 6.8-4.9z" />
        </svg>
        {label}
      </Button>
      <p className="text-center text-label text-ink-2">
        学生用Googleアカウント（@st.kyoto-u.ac.jp）で、確認メールなしで始められます
      </p>
    </div>
  );
}

/**
 * Google refuses OAuth inside embedded webviews (403 disallowed_useragent),
 * and Instagram/LINE/Facebook in-app browsers are where most visitors arrive.
 * The server snapshot is true so the button never flashes before hydration.
 */
const noSubscribe = () => () => {};
export function useInAppBrowser() {
  return useSyncExternalStore(noSubscribe,
    () => /Instagram|FBAN|FBAV|FB_IAB|Line\/|; wv\)/i.test(navigator.userAgent), () => true);
}

export function AuthDivider() {
  if (useInAppBrowser()) return null;
  return (
    <div className="flex items-center gap-3 text-label text-ink-2" aria-hidden>
      <span className="h-px flex-1 bg-line" />
      または
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
