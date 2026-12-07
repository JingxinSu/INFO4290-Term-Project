// mobile/src/app/(tabs)/activities.tsx
// My Activities: what I created and joined.
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { ActivityCard } from '../../components/ActivityCard';
import { Button, Chip, Empty, ErrorText, Loading, Screen, Title } from '../../components/ui';
import { api } from '../../lib/api';
import { useLiveReload } from '../../lib/realtime';
import { useAsync } from '../../lib/session';

// My Activities screen.
export default function MyActivities() {
  // Reloads each time the tab is shown.
  const { data, error, loading, reload } = useAsync(() => api.myActivities(), [], { onFocus: true });
  // Live hint (joins, requests, changes): reload, one request at a time.
  useLiveReload(reload, (e) => e.feed || e.activities.length > 0);
  const [tab, setTab] = useState<'created' | 'joined'>('created');
  // Activities for the selected tab.
  const list = data ? data[tab] : [];

  return (
    <Screen>
      <Title sub="Manage what you organize and what you have joined.">My Activities</Title>
      <ErrorText text={error} />
      <View style={{ flexDirection: 'row', marginBottom: 8 }}>
        <Chip label={`Created${data ? ` (${data.created.length})` : ''}`} active={tab === 'created'} onPress={() => setTab('created')} />
        <Chip label={`Joined${data ? ` (${data.joined.length})` : ''}`} active={tab === 'joined'} onPress={() => setTab('joined')} />
      </View>
      {loading && !data ? <Loading /> : null}
      {list.map((a) => <ActivityCard key={a.id} activity={a} onPress={() => router.push(`/activity/${a.id}`)} />)}
      {data && list.length === 0 ? (
        <>
          <Empty text={tab === 'created' ? 'You have not created any activities yet.' : 'You have not joined any activities yet.'} />
          {tab === 'created' ? <Button label="Create an activity" onPress={() => router.push('/create')} /> : null}
        </>
      ) : null}
    </Screen>
  );
}
