// A − value + control for numbers and times (no native picker needed).
import { Pressable, Text, View } from 'react-native';
import { useKit } from '../kit-context';
import { Icon } from './ui';

export function Stepper({ label, value, display, onChange, step = 1, min = -Infinity, max = Infinity, disabled }: {
  label: string; value: number; display?: string; onChange: (v: number) => void; step?: number; min?: number; max?: number; disabled?: boolean;
}) {
  const { t } = useKit();
  const set = (v: number) => onChange(Math.max(min, Math.min(max, v)));
  const button = (icon: 'minus' | 'plus', next: number, can: boolean) => (
    <Pressable
      onPress={() => set(next)}
      disabled={disabled || !can}
      accessibilityRole="button"
      accessibilityLabel={`${icon === 'minus' ? 'Less' : 'More'}: ${label}`}
      hitSlop={6}
      style={({ pressed }) => ({
        width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: t.border, alignItems: 'center', justifyContent: 'center',
        backgroundColor: pressed ? t.surface : t.card, opacity: disabled || !can ? 0.4 : 1,
      })}
    >
      <Icon name={icon} size={18} color={t.text} />
    </Pressable>
  );
  return (
    <View style={{ gap: 6, opacity: disabled ? 0.55 : 1 }}>
      <Text style={{ color: t.text, fontSize: 14, fontWeight: '600' }}>{label}</Text>
      <View
        style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{ text: display ?? String(value) }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={(e) => set(value + (e.nativeEvent.actionName === 'increment' ? step : -step))}
      >
        {button('minus', value - step, value - step >= min)}
        <Text style={{ color: t.text, fontSize: 18, fontWeight: '700', minWidth: 72, textAlign: 'center' }}>{display ?? value}</Text>
        {button('plus', value + step, value + step <= max)}
      </View>
    </View>
  );
}
