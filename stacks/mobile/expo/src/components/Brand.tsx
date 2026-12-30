// Header pieces: the brand mark with the app name, and the host dashboard button.
import { Image, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useKit } from '../kit-context';
import { Icon } from './ui';

export function Brand() {
  const { t, theme, appName } = useKit();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 240 }} accessible accessibilityRole="header" accessibilityLabel={appName}>
      <View style={{ width: 32, height: 32, borderRadius: 9, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
        {theme.logo ? <Image source={{ uri: theme.logo }} style={{ width: 32, height: 32, backgroundColor: '#fff' }} resizeMode="contain" /> : <Icon name={theme.icon} size={18} color={t.onPrimary} />}
      </View>
      <Text numberOfLines={1} style={{ color: t.text, fontSize: 17, fontWeight: '700', flexShrink: 1 }}>{appName}</Text>
    </View>
  );
}

export function HostButton() {
  const { t, useCase } = useKit();
  return (
    <Pressable
      onPress={() => router.push('/host')}
      accessibilityRole="button"
      accessibilityLabel={`${useCase.hostLabel} dashboard`}
      hitSlop={8}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: t.border, backgroundColor: pressed ? t.surface : t.card })}
    >
      <Icon name="user" size={16} color={t.text} />
      <Text style={{ color: t.text, fontSize: 14, fontWeight: '600' }}>{useCase.hostLabel}</Text>
    </Pressable>
  );
}
