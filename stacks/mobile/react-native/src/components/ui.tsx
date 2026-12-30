// Building blocks in the theme's colours: the mobile versions of the web kit's .card, .btn, .badge, .alert, .chip ...
import { forwardRef, useEffect, useRef, type ReactNode } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Animated, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View,
  type RefreshControlProps, type ScrollViewProps, type StyleProp, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@react-native-vector-icons/feather/static';
import glyphMap from '@react-native-vector-icons/feather/glyphmaps/Feather.json';
import { useKit } from '../kit-context';

type FeatherName = keyof typeof glyphMap;

/** A Feather icon by the name the theme catalog uses ("heart", "book-open" ...), a circle when unknown. */
export function Icon({ name, size = 22, color, label }: { name: string; size?: number; color?: string; label?: string }) {
  const { t } = useKit();
  const glyph = (name in glyphMap ? name : 'circle') as FeatherName;
  return (
    <Feather
      name={glyph}
      size={size}
      color={color ?? t.text}
      accessibilityLabel={label}
      accessibilityElementsHidden={!label}
      importantForAccessibility={label ? 'yes' : 'no-hide-descendants'}
    />
  );
}

export const Screen = forwardRef<ScrollView, ScrollViewProps & { children: ReactNode; padded?: boolean; refreshControl?: React.ReactElement<RefreshControlProps> }>(
  function Screen({ children, padded = true, contentContainerStyle, style, ...rest }, ref) {
    const { t } = useKit();
    const insets = useSafeAreaInsets();
    return (
      <ScrollView
        ref={ref}
        style={[{ flex: 1, backgroundColor: t.bg }, style]}
        contentContainerStyle={[padded && { padding: 20, gap: 16 }, { paddingBottom: Math.max(insets.bottom, 16) + 24 }, contentContainerStyle]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        automaticallyAdjustKeyboardInsets
        contentInsetAdjustmentBehavior="automatic"
        {...rest}
      >
        {children}
      </ScrollView>
    );
  },
);

export function Card({ children, style, tone = 'card' }: { children: ReactNode; style?: StyleProp<ViewStyle>; tone?: 'card' | 'surface' | 'danger' }) {
  const { t } = useKit();
  const bg = tone === 'surface' ? t.surface : tone === 'danger' ? t.dangerSurface : t.card;
  const border = tone === 'danger' ? t.danger : t.border;
  return <View style={[styles.card, { backgroundColor: bg, borderColor: border }, style]}>{children}</View>;
}

type TextProps = { children: ReactNode; style?: StyleProp<TextStyle>; center?: boolean; numberOfLines?: number };

export function H1({ children, style, center }: TextProps) {
  const { t } = useKit();
  return <Text accessibilityRole="header" style={[styles.h1, { color: t.text }, center && styles.center, style]}>{children}</Text>;
}

export function H2({ children, style, center }: TextProps) {
  const { t } = useKit();
  return <Text accessibilityRole="header" style={[styles.h2, { color: t.text }, center && styles.center, style]}>{children}</Text>;
}

export function H3({ children, style, numberOfLines }: TextProps) {
  const { t } = useKit();
  return <Text numberOfLines={numberOfLines} style={[styles.h3, { color: t.text }, style]}>{children}</Text>;
}

export function Body({ children, style, center, numberOfLines }: TextProps) {
  const { t } = useKit();
  return <Text numberOfLines={numberOfLines} style={[styles.body, { color: t.text }, center && styles.center, style]}>{children}</Text>;
}

export function Muted({ children, style, center, numberOfLines }: TextProps) {
  const { t } = useKit();
  return <Text numberOfLines={numberOfLines} style={[styles.body, { color: t.muted }, center && styles.center, style]}>{children}</Text>;
}

export function Mono({ children, style }: TextProps) {
  const { t } = useKit();
  return <Text style={[styles.mono, { color: t.text }, style]}>{children}</Text>;
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'onDark';

export function Button({
  title, onPress, variant = 'primary', small, disabled, busy, icon, iconRight, style, accessibilityLabel, testID,
}: {
  title: string; onPress?: () => void; variant?: ButtonVariant; small?: boolean; disabled?: boolean; busy?: boolean;
  icon?: string; iconRight?: string; style?: StyleProp<ViewStyle>; accessibilityLabel?: string; testID?: string;
}) {
  const { t } = useKit();
  const colors: Record<ButtonVariant, { bg: string; pressed: string; fg: string; border: string }> = {
    primary: { bg: t.primary, pressed: t.primaryHover, fg: t.onPrimary, border: t.primary },
    secondary: { bg: 'transparent', pressed: t.primarySoft, fg: t.link, border: t.link },
    ghost: { bg: t.card, pressed: t.surface, fg: t.text, border: t.border },
    onDark: { bg: 'transparent', pressed: 'rgba(255,255,255,0.14)', fg: '#ffffff', border: '#ffffff' },
  };
  const c = colors[variant];
  const off = disabled || busy;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: !!off, busy: !!busy }}
      style={({ pressed }) => [
        styles.button,
        small && styles.buttonSmall,
        { backgroundColor: pressed ? c.pressed : c.bg, borderColor: c.border, opacity: off ? 0.55 : 1 },
        style,
      ]}
    >
      {busy ? <ActivityIndicator size="small" color={c.fg} /> : icon ? <Icon name={icon} size={small ? 16 : 18} color={c.fg} /> : null}
      <Text style={[styles.buttonText, small && styles.buttonTextSmall, { color: c.fg }]} numberOfLines={2}>{title}</Text>
      {iconRight && !busy ? <Icon name={iconRight} size={small ? 16 : 18} color={c.fg} /> : null}
    </Pressable>
  );
}

export function Field({ label, hint, style, ...input }: TextInputProps & { label: string; hint?: string }) {
  const { t } = useKit();
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: t.text }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={t.muted}
        selectionColor={t.primary}
        style={[styles.input, { borderColor: t.border, backgroundColor: t.card, color: t.text }, input.multiline && styles.textarea, style]}
        {...input}
      />
      {hint ? <Text style={[styles.hint, { color: t.muted }]}>{hint}</Text> : null}
    </View>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'wait' | 'live' }) {
  const { t } = useKit();
  const c = tone === 'wait' ? [t.waitBg, t.waitText, t.waitBorder] : tone === 'live' ? [t.liveBg, t.liveText, t.liveBorder] : [t.surface, t.text, t.border];
  return (
    <View style={[styles.badge, { backgroundColor: c[0], borderColor: c[2] }]}>
      <Text style={[styles.badgeText, { color: c[1] }]}>{children}</Text>
    </View>
  );
}

export function Alert({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'error' }) {
  const { t } = useKit();
  return (
    <View
      accessibilityRole={tone === 'error' ? 'alert' : 'text'}
      accessibilityLiveRegion="polite"
      style={[styles.alert, tone === 'error' ? { backgroundColor: t.dangerSurface, borderColor: t.danger } : { backgroundColor: t.surface, borderColor: t.border }]}
    >
      <Icon name={tone === 'error' ? 'alert-circle' : 'check-circle'} size={18} color={tone === 'error' ? t.dangerText : t.link} />
      <Text style={[styles.body, { color: tone === 'error' ? t.dangerText : t.text, flex: 1 }]}>{children}</Text>
    </View>
  );
}

/** A selectable pill (day, time, toolbar button). */
export function Chip({
  label, sub, selected, onPress, disabled, strike, icon, style, accessibilityLabel,
}: {
  label: string; sub?: string; selected?: boolean; onPress?: () => void; disabled?: boolean; strike?: boolean; icon?: string;
  style?: StyleProp<ViewStyle>; accessibilityLabel?: string;
}) {
  const { t } = useKit();
  const fg = selected ? t.onPrimary : t.text;
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? (sub ? `${sub} ${label}` : label)}
      accessibilityState={{ selected: !!selected, disabled: !!disabled }}
      style={({ pressed }) => [
        styles.chip,
        { borderColor: selected ? t.primary : t.border, backgroundColor: selected ? t.primary : pressed ? t.surface : t.card, opacity: disabled ? 0.45 : 1 },
        style,
      ]}
    >
      {sub ? <Text style={[styles.chipSub, { color: fg }]}>{sub}</Text> : null}
      <View style={styles.chipRow}>
        {icon ? <Icon name={icon} size={14} color={fg} /> : null}
        <Text style={[styles.chipText, { color: fg }, strike && styles.strike]}>{label}</Text>
      </View>
    </Pressable>
  );
}

/** A toggle row: a label (and hint) with a switch, the mobile version of the web kit's .switch. */
export function SwitchRow({ label, hint, value, onValueChange, disabled }: { label: string; hint?: string; value: boolean; onValueChange: (v: boolean) => void; disabled?: boolean }) {
  const { t } = useKit();
  return (
    <View style={[styles.switchRow, { borderBottomColor: t.border, opacity: disabled ? 0.55 : 1 }]}>
      <View style={{ flex: 1 }}>
        <Text style={[styles.body, { color: t.text }]}>{label}</Text>
        {hint ? <Text style={[styles.hint, { color: t.muted }]}>{hint}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onValueChange}
        disabled={disabled}
        accessibilityLabel={label}
        trackColor={{ true: t.primary, false: t.border }}
        thumbColor="#ffffff"
        ios_backgroundColor={t.border}
      />
    </View>
  );
}

/** One line of a list: who / what on the left, actions on the right. */
export function ListRow({ title, subtitle, right, mono }: { title: string; subtitle?: string; right?: ReactNode; mono?: boolean }) {
  const { t } = useKit();
  return (
    <View style={[styles.row, { borderColor: t.border, backgroundColor: t.card }]}>
      <View style={{ flex: 1, minWidth: 140 }}>
        <Text style={[styles.rowTitle, { color: t.text }, mono && styles.mono]}>{title}</Text>
        {subtitle ? <Text style={[styles.hint, { color: t.muted }]}>{subtitle}</Text> : null}
      </View>
      {right ? <View style={styles.rowRight}>{right}</View> : null}
    </View>
  );
}

export function Loading({ text }: { text: string }) {
  const { t } = useKit();
  return (
    <View style={styles.loading} accessibilityLiveRegion="polite">
      <ActivityIndicator color={t.primary} />
      <Text style={[styles.body, { color: t.muted }]}>{text}</Text>
    </View>
  );
}

/** The waiting room's breathing circle (still when the system asks for reduced motion). */
export function Pulse() {
  const { t } = useKit();
  const scale = useRef(new Animated.Value(0.9)).current;
  useEffect(() => {
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (reduce || cancelled) return;
      loop = Animated.loop(Animated.sequence([
        Animated.timing(scale, { toValue: 1, duration: 800, useNativeDriver: true }),
        Animated.timing(scale, { toValue: 0.9, duration: 800, useNativeDriver: true }),
      ]));
      loop.start();
    });
    return () => {
      cancelled = true;
      loop?.stop();
    };
  }, [scale]);
  const opacity = scale.interpolate({ inputRange: [0.9, 1], outputRange: [0.55, 0.95] });
  return <Animated.View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[styles.pulse, { backgroundColor: t.primary, transform: [{ scale }], opacity }]} />;
}

export function KeyValue({ rows }: { rows: [string, string][] }) {
  const { t } = useKit();
  return (
    <View style={{ gap: 6 }}>
      {rows.map(([k, v]) => (
        <View key={k} style={{ flexDirection: 'row', gap: 14 }}>
          <Text style={[styles.hint, { color: t.muted, width: 72 }]}>{k}</Text>
          <Text style={[styles.hint, { color: t.text, flex: 1 }]}>{v}</Text>
        </View>
      ))}
    </View>
  );
}

export const styles = StyleSheet.create({
  card: { borderWidth: StyleSheet.hairlineWidth * 2, borderRadius: 16, padding: 18, gap: 10 },
  h1: { fontSize: 28, lineHeight: 34, fontWeight: '700' },
  h2: { fontSize: 21, lineHeight: 27, fontWeight: '700' },
  h3: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 24 },
  center: { textAlign: 'center' },
  mono: { fontFamily: 'Menlo', fontSize: 13 },
  button: {
    minHeight: 48, paddingHorizontal: 18, paddingVertical: 10, borderRadius: 12, borderWidth: 1,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
  },
  buttonSmall: { minHeight: 38, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  buttonText: { fontSize: 16, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  buttonTextSmall: { fontSize: 14 },
  field: { gap: 6 },
  label: { fontSize: 14, fontWeight: '600' },
  input: { minHeight: 48, borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  textarea: { minHeight: 96, textAlignVertical: 'top' },
  hint: { fontSize: 14, lineHeight: 20 },
  badge: { alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
  badgeText: { fontSize: 13, fontWeight: '600' },
  alert: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 12, borderRadius: 12, borderWidth: 1 },
  chip: { minHeight: 40, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  chipRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipSub: { fontSize: 12, opacity: 0.85 },
  chipText: { fontSize: 15, fontWeight: '600' },
  strike: { textDecorationLine: 'line-through' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, padding: 14, borderWidth: 1, borderRadius: 12 },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  rowRight: { flexDirection: 'row', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  loading: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 12 },
  pulse: { width: 64, height: 64, borderRadius: 32, marginVertical: 8 },
});
