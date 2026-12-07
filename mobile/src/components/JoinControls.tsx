// mobile/src/components/JoinControls.tsx
// Join and leave buttons.
import { useState } from 'react';
import { View } from 'react-native';
import { api } from '../lib/api';
import { JOIN_REASON_TEXT } from '../lib/format';
import type { ActivityDetail } from '../lib/types';
import { Banner, Button, ErrorText } from './ui';

// Join / Ask / Cancel request / Leave buttons, based on the server's answer.
export function JoinControls({ a, onChanged }: { a: ActivityDetail; onChanged: () => void | Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Organizers use the organizer tools instead.
  if (a.isOwner) return null;

  // Runs the action, shows any error, then refreshes.
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    await onChanged();
    setBusy(false);
  };

  return (
    <View style={{ gap: 8 }}>
      <ErrorText text={error} />
      {a.requestStatus === 'pending' ? (
        <>
          <Banner tone="warn">Request sent - waiting for {a.owner.nickname} to confirm.</Banner>
          <Button variant="secondary" label="Cancel request" loading={busy} onPress={() => run(() => api.leave(a.id))} />
        </>
      ) : null}
      {a.requestStatus === 'declined' && a.canJoin ? <Banner tone="info">{a.owner.nickname} declined your last request. You can ask again.</Banner> : null}
      {a.canJoin ? <Button label={a.joinMode === 'request' ? 'Ask to join' : 'Join'} loading={busy} onPress={() => run(() => api.join(a.id))} /> : null}
      {a.canLeave ? <Button variant="secondary" label="Leave activity" loading={busy} onPress={() => run(() => api.leave(a.id))} /> : null}
      {!a.canJoin && !a.canLeave && a.requestStatus !== 'pending' && a.joinBlockedReason
        ? <Banner tone="warn">{JOIN_REASON_TEXT[a.joinBlockedReason] ?? 'You cannot join this activity.'}</Banner> : null}
    </View>
  );
}
