// mobile/src/app/admin.tsx
// Moderation queue (admins only).
import { useState } from 'react';
import { Text, View } from 'react-native';
import { Banner, Button, Card, Chip, Empty, ErrorText, Loading, Screen, Tag, styles } from '../components/ui';
import { api } from '../lib/api';
import { confirm } from '../lib/confirm';
import { useAsync, useSession } from '../lib/session';
import { colors } from '../lib/theme';

type Status = 'open' | 'resolved' | 'dismissed';

// Moderation screen.
export default function Admin() {
  const { me } = useSession();
  const [status, setStatus] = useState<Status>('open');
  const { data, error, loading, reload } = useAsync(() => api.adminReports(status), [status]);
  const [actionError, setActionError] = useState<string | null>(null);

  // The server checks too; this only hides the screen.
  if (!me?.isAdmin) return <Screen><Banner tone="danger">Administrator role required.</Banner></Screen>;

  // Asks first, then resolves the report.
  const resolve = async (id: string, action: 'dismiss' | 'hide_activity' | 'restrict_user', label: string) => {
    if (!(await confirm(label, 'This action is recorded in the audit log.', label))) return;
    setActionError(null);
    try { await api.resolveReport(id, action); await reload(); } catch (e) { setActionError(e instanceof Error ? e.message : String(e)); }
  };

  return (
    <Screen>
      <View style={{ flexDirection: 'row', marginBottom: 8 }}>
        {(['open', 'resolved', 'dismissed'] as Status[]).map((s) => <Chip key={s} label={s} active={status === s} onPress={() => setStatus(s)} />)}
      </View>
      <ErrorText text={error ?? actionError} />
      {loading && !data ? <Loading /> : null}
      {data?.map((r) => (
        <Card key={r.id}>
          <View style={[styles.row, { gap: 6, marginBottom: 6 }]}>
            <Tag label={r.targetType} color={colors.primary} bg={colors.primarySoft} />
            <Tag label={r.reason} color={colors.danger} bg="#FDECEC" />
            <Text style={[styles.hint, { marginLeft: 'auto' }]}>{new Date(r.createdAt).toLocaleString()}</Text>
          </View>
          <Text style={styles.body}>
            {r.targetActivity ? `Activity: ${r.targetActivity.title}` : `User: ${r.targetUser?.nickname ?? r.targetId}`}
          </Text>
          <Text style={styles.hint}>
            Owner: {r.targetUser?.avatar} {r.targetUser?.nickname}{r.targetUser?.restricted ? ' (restricted)' : ''}
            {r.targetActivity?.hidden ? ' \u00B7 activity hidden' : ''} {'\u00B7'} reported by {r.reporter?.nickname}
          </Text>
          {r.details ? <Text style={[styles.muted, { marginTop: 6 }]}>{'\u201C'}{r.details}{'\u201D'}</Text> : null}
          {status === 'open' ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
              {r.targetType === 'activity' ? <Button small variant="danger" label="Hide activity" onPress={() => resolve(r.id, 'hide_activity', 'Hide activity')} /> : null}
              <Button small variant="danger" label="Restrict account" onPress={() => resolve(r.id, 'restrict_user', 'Restrict account')} />
              <Button small variant="ghost" label="Dismiss" onPress={() => resolve(r.id, 'dismiss', 'Dismiss report')} />
            </View>
          ) : null}
        </Card>
      ))}
      {data && data.length === 0 ? <Empty text={`No ${status} reports.`} /> : null}
    </Screen>
  );
}
