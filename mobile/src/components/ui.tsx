// mobile/src/components/ui.tsx
// Shared UI pieces: screens, buttons, chips, cards and fields.
import type { ReactNode } from 'react';
import {
  ActivityIndicator, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
  type StyleProp, type TextInputProps, type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, radius } from '../lib/theme';

// Safe-area screen, scrollable by default.
export function Screen({ children, scroll = true, padded = true }: { children: ReactNode; scroll?: boolean; padded?: boolean }) {
  const inner = padded ? styles.padded : undefined;
  return (
    <SafeAreaView style={styles.screen} edges={['top']}>
      {scroll ? <ScrollView contentContainerStyle={[inner, styles.scrollPad]}>{children}</ScrollView> : <View style={[{ flex: 1 }, inner]}>{children}</View>}
    </SafeAreaView>
  );
}

// Page title with an optional subtitle.
export function Title({ children, sub }: { children: ReactNode; sub?: string }) {
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={styles.title}>{children}</Text>
      {sub ? <Text style={styles.muted}>{sub}</Text> : null}
    </View>
  );
}

// Small uppercase section heading.
export const SectionTitle = ({ children }: { children: ReactNode }) => <Text style={styles.section}>{children}</Text>;

// White rounded box.
export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

// Button with variants and a loading state.
type ButtonProps = { label: string; onPress?: () => void; variant?: 'primary' | 'secondary' | 'ghost' | 'danger'; loading?: boolean; disabled?: boolean; small?: boolean; style?: StyleProp<ViewStyle> };

// Button with a few styles.
export function Button({ label, onPress, variant = 'primary', loading, disabled, small, style }: ButtonProps) {
  const palette = {
    primary: { bg: colors.primary, fg: '#fff' },
    secondary: { bg: colors.primarySoft, fg: colors.primary },
    ghost: { bg: 'transparent', fg: colors.primary },
    danger: { bg: '#FDECEC', fg: colors.danger },
  }[variant];
  // No presses while disabled or loading.
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={off ? undefined : onPress}
      style={({ pressed }) => [styles.button, small && styles.buttonSmall, { backgroundColor: palette.bg, opacity: off ? 0.5 : pressed ? 0.8 : 1 }, style]}
    >
      {loading ? <ActivityIndicator color={palette.fg} /> : <Text style={[styles.buttonText, small && { fontSize: 14 }, { color: palette.fg }]}>{label}</Text>}
    </Pressable>
  );
}

// Selectable pill.
export function Chip({ label, active, onPress, color = colors.primary }: { label: string; active?: boolean; onPress?: () => void; color?: string }) {
  return (
    <Pressable onPress={onPress} style={[styles.chip, active && { backgroundColor: color, borderColor: color }]}>
      <Text style={[styles.chipText, active && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
}

// Small coloured label.
export function Tag({ label, color, bg }: { label: string; color: string; bg: string }) {
  return <View style={[styles.tag, { backgroundColor: bg }]}><Text style={[styles.tagText, { color }]}>{label}</Text></View>;
}

// Label, optional hint, and a switch.
export function ToggleRow({ label, hint, value, onChange, disabled, locked }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean; locked?: boolean }) {
  return (
    <View style={styles.toggleRow}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={styles.body}>{locked ? '\u{1F512} ' : ''}{label}</Text>
        {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} disabled={disabled} trackColor={{ true: colors.primary, false: colors.line }} thumbColor="#fff" />
    </View>
  );
}

// Coloured message box.
export function Banner({ tone = 'info', children }: { tone?: 'info' | 'warn' | 'danger' | 'success'; children: ReactNode }) {
  const p = { info: [colors.primarySoft, colors.primary], warn: [colors.warnSoft, '#9A5B00'], danger: ['#FDECEC', colors.danger], success: [colors.friendSoft, '#0B7A66'] }[tone];
  return <View style={[styles.banner, { backgroundColor: p[0] }]}><Text style={{ color: p[1], fontSize: 14, lineHeight: 20 }}>{children}</Text></View>;
}

// Emoji in a circle.
export function Avatar({ emoji, size = 40, ring }: { emoji: string; size?: number; ring?: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: ring ? 3 : 1, borderColor: ring ?? colors.line }}>
      <Text style={{ fontSize: size * 0.55 }}>{emoji}</Text>
    </View>
  );
}

// Progress toward 5 friends, e.g. 3/5.
export function FriendProgress({ count, threshold }: { count: number; threshold: number }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      {Array.from({ length: threshold }, (_, i) => (
        <View key={i} style={{ width: 22, height: 8, borderRadius: 4, backgroundColor: i < count ? colors.friend : colors.line }} />
      ))}
      <Text style={[styles.hint, { marginLeft: 6, marginTop: 0 }]}>{Math.min(count, threshold)}/{threshold}</Text>
    </View>
  );
}

// Text input with a label.
export function Field(props: TextInputProps & { label: string }) {
  const { label, style, ...rest } = props;
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={styles.label}>{label}</Text>
      <TextInput placeholderTextColor={colors.muted} style={[styles.input, rest.multiline && { minHeight: 80, textAlignVertical: 'top' }, style]} {...rest} />
    </View>
  );
}

// Empty, loading and error states.
export const Empty = ({ text }: { text: string }) => <Text style={[styles.muted, { textAlign: 'center', paddingVertical: 24 }]}>{text}</Text>;
// Spinner.
export const Loading = () => <ActivityIndicator style={{ marginTop: 40 }} color={colors.primary} />;
// Red message, or nothing.
export const ErrorText = ({ text }: { text: string | null }) => (text ? <Banner tone="danger">{text}</Banner> : null);

// Shared styles.
export const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  padded: { paddingHorizontal: 18, paddingTop: 12 },
  scrollPad: { paddingBottom: 48 },
  title: { fontSize: 28, fontWeight: '800', color: colors.ink, letterSpacing: -0.5 },
  section: { fontSize: 13, fontWeight: '700', color: colors.muted, textTransform: 'uppercase', letterSpacing: 0.8, marginTop: 18, marginBottom: 8 },
  body: { fontSize: 16, color: colors.ink, fontWeight: '600' },
  muted: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  hint: { fontSize: 13, color: colors.muted, marginTop: 2, lineHeight: 18 },
  label: { fontSize: 13, fontWeight: '700', color: colors.ink, marginBottom: 6 },
  card: { backgroundColor: colors.card, borderRadius: radius.md, padding: 16, marginBottom: 12, borderWidth: 1, borderColor: colors.line },
  button: { borderRadius: radius.pill, paddingVertical: 14, paddingHorizontal: 20, alignItems: 'center', justifyContent: 'center' },
  buttonSmall: { paddingVertical: 8, paddingHorizontal: 14 },
  buttonText: { fontSize: 16, fontWeight: '700' },
  chip: { borderRadius: radius.pill, borderWidth: 1, borderColor: colors.line, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 7, marginRight: 8, marginBottom: 8 },
  chipText: { fontSize: 14, color: colors.ink, fontWeight: '600' },
  tag: { borderRadius: radius.pill, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  tagText: { fontSize: 12, fontWeight: '700' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  banner: { borderRadius: radius.sm, padding: 12, marginBottom: 12 },
  input: { backgroundColor: '#fff', borderRadius: radius.sm, borderWidth: 1, borderColor: colors.line, paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: colors.ink },
  row: { flexDirection: 'row', alignItems: 'center' },
});
