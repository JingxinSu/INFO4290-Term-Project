// mobile/src/app/login.tsx
// Login: demo accounts or Firebase email sign-in.
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Avatar, Banner, Button, Card, ErrorText, Field, SectionTitle, Screen, styles } from '../components/ui';
import { API_URL, api } from '../lib/api';
import { useSession } from '../lib/session';
import { colors } from '../lib/theme';
import type { DemoAccount } from '../lib/types';

// Login screen.
export default function Login() {
  const { authMode, signInDemo, signInFirebase } = useSession();
  const [accounts, setAccounts] = useState<DemoAccount[]>([]);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nickname, setNickname] = useState('');
  const [createAccount, setCreateAccount] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Load demo accounts in dev mode.
  useEffect(() => {
    if (authMode === 'dev') api.demoAccounts().then(setAccounts).catch((e) => setError(e.message));
  }, [authMode]);

  // Runs a sign-in, then goes to the start screen.
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      router.replace('/');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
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

      {authMode === 'firebase' ? (
        <Card>
          <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" placeholder="you@school.ca" />
          <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry placeholder="At least 6 characters" />
          {createAccount ? <Field label="Nickname" value={nickname} onChangeText={setNickname} placeholder="What friends call you" /> : null}
          <Button label={createAccount ? 'Create account' : 'Sign in'} loading={busy === 'fb'} onPress={() => run('fb', () => signInFirebase(email.trim(), password, createAccount, nickname.trim() || undefined))} />
          <Button variant="ghost" label={createAccount ? 'I already have an account' : 'New here? Create an account'} onPress={() => setCreateAccount(!createAccount)} />
        </Card>
      ) : (
        <>
          <Banner tone="warn">Demo mode: password-less sign-in against the local API ({API_URL}). Accounts below are fixed demonstration data.</Banner>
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
