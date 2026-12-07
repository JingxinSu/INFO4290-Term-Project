// mobile/src/lib/registration.ts
// Sign-up in steps, so it never ends half done.
// No React Native or Firebase imports, so Node tests can run it.

// What sign-up needs from the app (or a test).
export type RegistrationDeps<Me extends Profile> = {
  health: () => Promise<{ authMode: string }>;
  ready: () => Promise<unknown>;
  createAccount: (email: string, password: string) => Promise<{ uid: string }>;
  signIn: (email: string, password: string) => Promise<{ uid: string }>;
  signOut: () => Promise<void>;
  deleteAccount: (uid: string) => Promise<void>; // only deletes this uid
  bootstrap: (nickname?: string) => Promise<Me>;
  sleep?: (ms: number) => Promise<void>;
};

// The part of the profile we look at.
export type Profile = { privacy: { onboarded: boolean } };

// The sign-up form.
export type RegistrationInput = { email: string; password: string; nickname?: string };

// Why sign-up failed.
export type Reason =
  | 'invalid_input' | 'server_unreachable' | 'server_wrong_mode' | 'server_not_ready'
  | 'account_creation_failed' | 'already_registered' | 'wrong_password'
  | 'rolled_back' | 'profile_unconfirmed';

// Error with a reason and a message for the user.
export class RegistrationError extends Error {
  reason: Reason;
  constructor(reason: Reason, message: string) {
    super(message);
    this.reason = reason;
  }
}

export const PASSWORD_MIN = 6;
export const NICKNAME_MAX = 30;

// Checks the form. Returns a message, or null if it is fine.
export function validateRegistration({ email, password, nickname }: RegistrationInput): string | null {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Enter a valid email address.';
  if (password.length < PASSWORD_MIN) return `Password must be at least ${PASSWORD_MIN} characters.`;
  if ((nickname ?? '').trim().length > NICKNAME_MAX) return `Nickname must be at most ${NICKNAME_MAX} characters.`;
  return null;
}

// Short message for a Firebase error.
export function authErrorText(e: unknown): string {
  const messages: Record<string, string> = {
    'auth/invalid-credential': 'Wrong email or password.',
    'auth/wrong-password': 'Wrong email or password.',
    'auth/user-not-found': 'Wrong email or password.',
    'auth/email-already-in-use': 'This email already has an account. Sign in instead.',
    'auth/weak-password': `Password must be at least ${PASSWORD_MIN} characters.`,
    'auth/invalid-email': 'Enter a valid email address.',
    'auth/too-many-requests': 'Too many attempts. Try again in a few minutes.',
    'auth/network-request-failed': 'No connection to Firebase. Check your internet and try again.',
  };
  return messages[codeOf(e)] ?? messageOf(e);
}

// Small helpers to read errors.
const codeOf = (e: unknown) => String((e as { code?: unknown })?.code ?? '');
const statusOf = (e: unknown) => (e as { status?: number })?.status;
const messageOf = (e: unknown) => (e instanceof Error && e.message ? e.message : 'Something went wrong. Please try again.');

// True if the server said nothing was saved.
const nothingSaved = (e: unknown) => (e as { profileWritten?: boolean })?.profileWritten === false;

// True if we do not know whether the profile was saved (no answer, or a server error).
const unsure = (e: unknown) => !nothingSaved(e) && (statusOf(e) === undefined || statusOf(e) === 0 || statusOf(e)! >= 500);

// Signs up. Resolves only when the Firebase account and the Orby profile both exist.
export async function register<Me extends Profile>(input: RegistrationInput, deps: RegistrationDeps<Me>) {
  const email = input.email.trim();
  const nickname = input.nickname?.trim() || undefined;

  // 1. Check the form before sending anything.
  const invalid = validateRegistration(input);
  if (invalid) throw new RegistrationError('invalid_input', invalid);

  // 2. Check the server before creating anything.
  const health = await deps.health().catch((e) => { throw new RegistrationError('server_unreachable', messageOf(e)); });
  if (health.authMode !== 'firebase') {
    throw new RegistrationError('server_wrong_mode', 'The Orby server is in demo mode. Start it with "npm start" in backend/.');
  }
  await deps.ready().catch((e) => {
    if (statusOf(e) === 0) throw new RegistrationError('server_unreachable', messageOf(e));
    throw new RegistrationError('server_not_ready', `Accounts cannot be created right now: ${messageOf(e)} No account was created.`);
  });

  // 3. Create the Firebase account. If the email is taken, try to finish that account.
  let uid: string;
  try {
    uid = (await deps.createAccount(email, input.password)).uid;
  } catch (e) {
    if (codeOf(e) === 'auth/email-already-in-use') return resume(email, input.password, nickname, deps);
    throw new RegistrationError('account_creation_failed', authErrorText(e));
  }

  // 4. Create the Orby profile.
  try {
    return { me: await saveProfile(nickname, deps), outcome: 'created' as const };
  } catch (e) {
    if (nothingSaved(e)) {
      // Nothing saved: delete the new account, so the email is free again.
      const deleted = await deps.deleteAccount(uid).then(() => true, () => false);
      if (!deleted) await deps.signOut().catch(() => {});
      throw new RegistrationError('rolled_back', deleted
        ? `Your account could not be set up: ${messageOf(e)} Nothing was saved. Please try again.`
        : `Your account could not be set up: ${messageOf(e)} Try again later with the same email and password.`);
    }
    // Not sure: keep the account (the profile may exist), sign out, let the user retry.
    await deps.signOut().catch(() => {});
    throw new RegistrationError('profile_unconfirmed',
      'Your account was created, but your profile could not be confirmed. Tap "Create account" again with the same email and password.');
  }
}

// The email already has a Firebase account: finish it if it is not set up yet.
async function resume<Me extends Profile>(email: string, password: string, nickname: string | undefined, deps: RegistrationDeps<Me>) {
  try {
    await deps.signIn(email, password);
  } catch (e) {
    if (authErrorText(e) === 'Wrong email or password.') {
      throw new RegistrationError('wrong_password', 'This email already has an account. Sign in with its password instead.');
    }
    throw new RegistrationError('account_creation_failed', authErrorText(e));
  }
  let me: Me;
  try {
    me = await saveProfile(nickname, deps); // never overwrites an existing profile
  } catch (e) {
    // Never delete here: this account existed before.
    await deps.signOut().catch(() => {});
    throw new RegistrationError('profile_unconfirmed', `Your profile could not be set up: ${messageOf(e)} Please try again.`);
  }
  if (me.privacy.onboarded) {
    // A finished account: this is not a sign-up.
    await deps.signOut().catch(() => {});
    throw new RegistrationError('already_registered', 'This email already has an Orby account. Use "I already have an account" to sign in.');
  }
  return { me, outcome: 'resumed' as const };
}

// Creates the profile. Retries up to 3 times when unsure (safe: the server never makes two).
async function saveProfile<Me extends Profile>(nickname: string | undefined, deps: RegistrationDeps<Me>): Promise<Me> {
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  for (let attempt = 1; ; attempt++) {
    try {
      return await deps.bootstrap(nickname);
    } catch (e) {
      if (!unsure(e) || attempt === 3) throw e;
      await sleep(1000 * attempt);
    }
  }
}
