// mobile/src/app/login.tsx
// Login and sign-up with Firebase. Demo accounts only in the demo build.
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Avatar, Banner, Button, Card, ErrorText, Field, SectionTitle, Screen, styles } from '../components/ui';
import { API_URL, api } from '../lib/api';
import { NICKNAME_MAX, PASSWORD_MIN, validateRegistration } from '../lib/registration';
import { useSession } from '../lib/session';
import { colors } from '../lib/theme';
import type { DemoAccount } from '../lib/types';

// Login screen.
export default function Login() {
  const { authMode, status, problem, retry, signInDemo, signInFirebase } = useSession();
  const [accounts, setAccounts] = useState<DemoAccount[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [createAccount, setCreateAccount] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load demo accounts (demo build only, once the server is confirmed to be in demo mode).
  useEffect(() => {
    if (authMode === 'dev' && status === 'signedOut') api.demoAccounts().then(setAccounts).catch((e) => setError(e.message));
  }, [authMode, status]);

  // True while signing in or up: extra taps are ignored.
  const running = useRef(false);

  // Runs a sign-in, then goes to the start screen (onboarding for a new account).
  const run = async (key: string, fn: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(key);
    setError(null);
    try {
      await fn();
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      running.current = false;
      setBusy(null);
    }
  };

  // Checks the form, then signs in or up.
  const submitFirebase = () => {
    if (createAccount) {
      const invalid = validateRegistration({ email, password, nickname });
      if (invalid) { setError(invalid); return; }
    } else if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }
    run('fb', () => signInFirebase(email.trim(), password, createAccount, nickname.trim() || undefined));
  };

  return (
    <Screen>
      <View style={{ alignItems: 'center', marginTop: 24, marginBottom: 20 }}>
        <View style={{ width: 84, height: 84, borderRadius: 42, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={{ fontSize: 44 }}>{'\u{1FA90}'}</Text>
        </View>
        <Text style={[styles.title, { fontSize: 36, marginTop: 12 }]}>Orby</Text>
        <Text style={styles.muted}>Friends First, Explore When You Want</Text>
      </View>

      <ErrorText text={error} />

      {status === 'unavailable' ? (
        // Server not reachable, wrong mode, or app not set up: say so; nothing else to do here.
        <Card>
          <Text style={[styles.body, { marginBottom: 6 }]}>Orby is not available right now</Text>
          <Text style={[styles.hint, { marginBottom: 12 }]}>{problem}</Text>
          <Button label="Try again" onPress={retry} />
        </Card>
      ) : status === 'loading' ? null : authMode === 'firebase' ? (
        <Card>
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" textContentType="emailAddress" editable={!busy} placeholder="you@school.ca" />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry textContentType={createAccount ? 'newPassword' : 'password'} editable={!busy} placeholder={`At least ${PASSWORD_MIN} characters`} />
          {createAccount ? <Field label="Nickname" value={nickname} onChangeText={setNickname} maxLength={NICKNAME_MAX} editable={!busy} placeholder="What friends call you" /> : null}
          <Button label={busy === 'fb' ? (createAccount ? 'Creating your account…' : 'Signing in…') : createAccount ? 'Create account' : 'Sign in'} loading={busy === 'fb'} onPress={submitFirebase} />
          <Button variant="ghost" disabled={!!busy} label={createAccount ? 'I already have an account' : 'New here? Create an account'} onPress={() => { setCreateAccount(!createAccount); setError(null); }} />
        </Card>
      ) : (
        <>
          <Banner tone="warn">Development demo mode: password-less sign-in against the local demo server ({API_URL}). Accounts below are fixed demonstration data.</Banner>
          <SectionTitle>Demo accounts</SectionTitle>
          {accounts.map((a) => (
            <Pressable key={a.uid} onPress={() => run(a.uid, () => signInDemo(a.email))} style={({ pressed }) => [styles.card, styles.row, { gap: 12, opacity: pressed || busy === a.uid ? 0.6 : 1, paddingVertical: 12 }]}>
              <Avatar emoji={a.avatar} />
              <View style={{ flex: 1 }}>
                <Text style={styles.body}>{a.nickname}{a.isAdmin ? '  \u00B7 admin' : ''}</Text>
                {a.demoNote ? <Text style={styles.hint}>{a.demoNote}</Text> : null}
              </View>
            </Pressable>
          ))}
          <SectionTitle>Or create a new account</SectionTitle>
          <Card>
            <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@school.ca" />
            <Field label="Nickname" value={nickname} onChangeText={setNickname} placeholder="What friends call you" />
            <Button label="Sign up / Sign in" loading={busy === 'new'} onPress={() => run('new', () => signInDemo(email.trim(), nickname.trim() || undefined))} />
          </Card>
        </>
      )}
    </Screen>
  );
}
