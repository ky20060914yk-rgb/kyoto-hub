import {
  createUserWithEmailAndPassword, sendEmailVerification, signInWithEmailAndPassword,
  sendPasswordResetEmail, signOut, GoogleAuthProvider, signInWithPopup, linkWithPopup,
  linkWithCredential, getAdditionalUserInfo, unlink,
  type AuthCredential, type User,
} from 'firebase/auth';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { FirebaseError } from 'firebase/app';
import { auth, db } from './client';
import { isKuEmail, KU_DOMAIN } from '@/lib/ku';

export const MIN_PASSWORD = 8;

/**
 * Thrown when a Google sign-in collides with an existing email/password
 * account for the same address. The login form catches this, asks for the
 * password once, and links the Google credential to that account so both
 * methods work from then on (and the address counts as verified).
 */
export class GoogleLinkRequiredError extends Error {
  constructor(public email: string, public credential: AuthCredential) {
    super('このメールアドレスはパスワード登録済みです。パスワードでログインするとGoogleアカウントと連携できます。');
    this.name = 'GoogleLinkRequiredError';
  }
}

function googleProvider() {
  const provider = new GoogleAuthProvider();
  // Restrict the account chooser to the KU student Workspace tenant.
  // This is a hint only — the domain is re-checked after sign-in, and
  // firestore.rules / requireKuUser() remain the real gate.
  provider.setCustomParameters({ hd: KU_DOMAIN, prompt: 'select_account' });
  return provider;
}

/** Create the profile document on first sign-in; never overwrite an existing one. */
async function ensureProfile(user: User, referralCode?: string) {
  const ref = doc(db, 'users', user.uid);
  if ((await getDoc(ref)).exists()) return;
  // No `email` field: Firebase Auth already holds the address, and storing
  // it in Firestore made every registered address harvestable when profile
  // reads were KU-domain-wide (fixed 2026-12-21; rules now forbid it).
  await setDoc(ref, {
    uid: user.uid,
    university_id: 'kyoto_u',
    displayName: `京大生_${Math.floor(Math.random() * 9000) + 1000}`,
    points: 0,
    invitationCode: '',
    createdAt: new Date().toISOString(),
    downloadCount: 0,
    isVerified: user.emailVerified,
    pendingReferralCode: referralCode?.trim().toUpperCase() || null,
  });
}

/**
 * Verification mail with a continue URL back into the app, so clicking the
 * link lands on /search instead of Firebase's generic page. The origin must
 * be an authorized domain in the Firebase console; if it is not, fall back
 * to the plain mail rather than failing the signup.
 */
async function sendVerification(user: User) {
  try {
    await sendEmailVerification(user, { url: `${window.location.origin}/search?welcome=1` });
  } catch {
    await sendEmailVerification(user);
  }
}

export async function signUp(email: string, password: string, referralCode?: string) {
  const address = email.trim().toLowerCase();
  if (!isKuEmail(address)) throw new Error('京大のメールアドレス（@st.kyoto-u.ac.jp）で登録してください。');
  if (password.length < MIN_PASSWORD) throw new Error(`パスワードは${MIN_PASSWORD}文字以上にしてください。`);
  const { user } = await createUserWithEmailAndPassword(auth, address, password);
  await ensureProfile(user, referralCode);
  await sendVerification(user);
}

/**
 * Sign in (or register) with the KU student Google account. Google accounts
 * arrive with email_verified=true, so requireKuUser() and the rules'
 * kuVerified() pass immediately — no confirmation mail, which was the
 * biggest drop-off point in the funnel.
 */
export async function signInWithGoogle(referralCode?: string): Promise<User> {
  let result;
  try {
    result = await signInWithPopup(auth, googleProvider());
  } catch (e) {
    if (e instanceof FirebaseError && e.code === 'auth/account-exists-with-different-credential') {
      const credential = GoogleAuthProvider.credentialFromError(e);
      const email = (e.customData?.email as string | undefined) ?? '';
      if (credential && email) throw new GoogleLinkRequiredError(email, credential);
    }
    throw e;
  }
  const { user } = result;
  if (!isKuEmail(user.email ?? '')) {
    // hd is only a hint; someone can still pick a personal account.
    // Remove the just-created account so it does not linger, then sign out.
    if (getAdditionalUserInfo(result)?.isNewUser) {
      await user.delete().catch(() => signOut(auth));
    } else {
      await signOut(auth);
    }
    throw new Error('京大の学生用Googleアカウント（@st.kyoto-u.ac.jp）でログインしてください。個人のGoogleアカウントは使えません。');
  }
  await ensureProfile(user, referralCode);
  return user;
}

/** Link a pending Google credential after a password sign-in (see above). */
export async function linkGoogleCredential(user: User, credential: AuthCredential) {
  await linkWithCredential(user, credential);
  await user.reload();
  if (user.emailVerified) await user.getIdToken(true);
}

/**
 * For a signed-in but unverified password account: linking the KU Google
 * account verifies the address without the confirmation mail.
 */
export async function linkGoogleAccount(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) throw new Error('ログインが必要です。');
  const result = await linkWithPopup(user, googleProvider());
  const profileEmail = getAdditionalUserInfo(result)?.profile?.email as string | undefined;
  if (profileEmail && !isKuEmail(profileEmail)) {
    await unlink(user, GoogleAuthProvider.PROVIDER_ID).catch(() => {});
    throw new Error('京大の学生用Googleアカウント（@st.kyoto-u.ac.jp）を選んでください。');
  }
  return refreshVerified();
}

export async function signIn(email: string, password: string) {
  const { user } = await signInWithEmailAndPassword(auth, email.trim().toLowerCase(), password);
  return user;
}

export async function resendVerification() {
  if (auth.currentUser) await sendVerification(auth.currentUser);
}

// reload() refreshes the user record but not the cached ID token that the
// rules and the server read, so force a token refresh too.
export async function refreshVerified(): Promise<boolean> {
  const user = auth.currentUser;
  if (!user) return false;
  await user.reload();
  if (user.emailVerified) await user.getIdToken(true);
  return user.emailVerified;
}

export async function resetPassword(email: string) {
  const address = email.trim().toLowerCase();
  try {
    await sendPasswordResetEmail(auth, address, { url: `${window.location.origin}/login` });
  } catch (e) {
    // Continue URL domain not authorized in the console: retry plain.
    if (e instanceof FirebaseError && e.code === 'auth/unauthorized-continue-uri') {
      await sendPasswordResetEmail(auth, address).catch(() => {});
      return;
    }
    // Do not reveal whether the address exists.
    if (!(e instanceof FirebaseError && e.code === 'auth/user-not-found')) throw e;
  }
}

export const signOutUser = () => signOut(auth);

export function authErrorMessage(e: unknown): string {
  if (e instanceof GoogleLinkRequiredError) return e.message;
  if (e instanceof FirebaseError) {
    switch (e.code) {
      case 'auth/email-already-in-use': return 'このメールアドレスは登録済みです。ログインしてください。';
      case 'auth/invalid-credential':
      case 'auth/wrong-password':
      case 'auth/user-not-found': return 'メールアドレスかパスワードが違います。';
      case 'auth/too-many-requests': return '試行回数が多すぎます。しばらく待ってからもう一度お試しください。';
      case 'auth/network-request-failed': return '通信に失敗しました。接続を確認してください。';
      case 'auth/invalid-email': return 'メールアドレスの形式が正しくありません。';
      case 'auth/weak-password': return `パスワードは${MIN_PASSWORD}文字以上にしてください。`;
      case 'auth/popup-closed-by-user':
      case 'auth/cancelled-popup-request': return 'Googleログインがキャンセルされました。';
      case 'auth/popup-blocked': return 'ポップアップがブロックされました。ブラウザの設定で許可してからもう一度お試しください。';
      case 'auth/operation-not-allowed': return 'Googleログインは現在利用できません。メールアドレスとパスワードでログインしてください。';
      case 'auth/unauthorized-domain': return 'このドメインではGoogleログインを利用できません。メールアドレスとパスワードでログインしてください。';
      case 'auth/account-exists-with-different-credential': return 'このメールアドレスは別の方法で登録済みです。パスワードでログインしてください。';
      case 'auth/credential-already-in-use': return 'このGoogleアカウントは別のアカウントに連携済みです。';
      case 'auth/provider-already-linked': return 'Googleアカウントは連携済みです。';
    }
  }
  return e instanceof Error ? e.message : 'エラーが発生しました。もう一度お試しください。';
}

/** KUMOI (KU student mail) is Microsoft 365; its web mail hands off to the university sign-in. */
export const KUMOI_URL = 'https://outlook.office.com/mail/';
