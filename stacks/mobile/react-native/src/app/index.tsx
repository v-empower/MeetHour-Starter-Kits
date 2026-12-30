// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the
// theme's two feature sections and "How it works" (the web kit's home page).
import { useCallback, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useFocusEffect } from '../nav';
import { useKit } from '../kit-context';
import { hasBooking } from '../kit';
import { formatTime } from '../fill';
import { isWhiteLabel, sellsProducts } from '../features';
import { listBookings, type SavedBooking } from '../storage';
import { Hero } from '../components/Hero';
import { Shop } from '../components/Shop';
import { ServerUnreachable } from '../components/problems';
import { Alert, Body, Button, Card, H2, H3, Icon, Muted, Screen } from '../components/ui';

export default function Home() {
  const { t, theme, useCase: u, appName, f, mode, server, serverError, refreshServer, payments } = useKit();
  const scroll = useRef<ScrollView>(null);
  const howY = useRef(0);
  const [saved, setSaved] = useState<SavedBooking[]>([]);
  const cta = hasBooking(u) ? '/book' : '/host';

  useFocusEffect(useCallback(() => {
    listBookings().then(setSaved);
  }, []));

  const recent = saved.filter((b) => Date.parse(b.startsAt) + b.durationMin * 60_000 > Date.now() - 60 * 60_000);
  // The shop's order form starts with the name and e-mail of the latest booking on this device.
  const buyer = saved.find((b) => b.name || b.email) ?? null;

  return (
    <Screen ref={scroll} padded={false} contentInsetAdjustmentBehavior="never">
      <Hero>
        {mode === 'demo' ? (
          <View style={styles.ribbon}>
            <View style={[styles.dot, { backgroundColor: t.kicker }]} />
            <Text style={styles.ribbonText}>Demo mode: sample data and a 10-minute test meeting</Text>
          </View>
        ) : null}
        <Text style={[styles.kicker, { color: t.kicker }]}>{theme.texts.title.toUpperCase()}</Text>
        <Text accessibilityRole="header" style={styles.title}>{theme.texts.text1}</Text>
        <Text style={styles.lead}>{theme.texts.text2}</Text>
        <View style={{ gap: 10, marginTop: 8 }}>
          <Button title={`${f(u.copy.cta)}`} iconRight="arrow-right" onPress={() => router.push(cta)} />
          <Button title="How it works" variant="onDark" onPress={() => scroll.current?.scrollTo({ y: howY.current, animated: true })} />
        </View>
      </Hero>

      {server === 'unreachable' || (server === 'error' && serverError) || recent.length ? (
      <View style={styles.section}>
        {server === 'unreachable' ? <ServerUnreachable error={serverError} onRetry={refreshServer} /> : null}
        {server === 'error' && serverError ? <Alert tone="error">{serverError.message}</Alert> : null}

        {recent.length ? (
          <Card>
            <H2>Your {u.session.nounPlural}</H2>
            {recent.map((b) => (
              <Pressable
                key={b.id}
                onPress={() => router.push({ pathname: '/waiting/[id]', params: { id: b.id } })}
                accessibilityRole="button"
                accessibilityLabel={`${b.title}, ${formatTime(b.startsAt)}`}
                style={({ pressed }) => [styles.savedRow, { borderColor: t.border, backgroundColor: pressed ? t.surface : t.card }]}
              >
                <View style={{ flex: 1 }}>
                  <H3>{b.title}</H3>
                  <Muted>{formatTime(b.startsAt)}</Muted>
                </View>
                <Icon name="chevron-right" color={t.muted} />
              </Pressable>
            ))}
          </Card>
        ) : null}
      </View>
      ) : null}

      {sellsProducts(payments) ? (
        <View style={styles.section}>
          <Shop prefill={buyer} />
        </View>
      ) : null}

      <View style={[styles.section, { backgroundColor: t.surface }]}>
        <H2>{theme.texts.features_title}</H2>
        <Muted>{theme.texts.features_text}</Muted>
        {theme.texts.features.map(([title, text], i) => (
          <Card key={title}>
            <View style={[styles.ico, { backgroundColor: t.primarySoft }]}><Icon name={theme.featureIcons[i] ?? 'check'} color={t.link} /></View>
            <H3>{title}</H3>
            <Muted>{text}</Muted>
          </Card>
        ))}
      </View>

      <View style={styles.section} onLayout={(e) => { howY.current = e.nativeEvent.layout.y; }}>
        <H2>How it works</H2>
        <Muted>{u.summary}</Muted>
        {u.copy.steps.map(([title, text], i) => (
          <Card key={title}>
            <View style={[styles.step, { backgroundColor: t.primary }]}><Text style={{ color: t.onPrimary, fontWeight: '700' }}>{i + 1}</Text></View>
            <H3>{f(title)}</H3>
            <Muted>{f(text)}</Muted>
          </Card>
        ))}
      </View>

      <View style={[styles.section, { backgroundColor: t.bandBg }]}>
        <Text accessibilityRole="header" style={[styles.h2, { color: t.bandText }]}>{theme.texts.video_title}</Text>
        <Text style={[styles.body, { color: t.bandMuted }]}>{theme.texts.video_text}</Text>
        {theme.texts.videofeatures.map(([title, text], i) => (
          <View key={title} style={styles.bandCard}>
            <View style={[styles.ico, { backgroundColor: 'rgba(255,255,255,0.12)' }]}><Icon name={theme.videoFeatureIcons[i] ?? 'video'} color="#ffffff" /></View>
            <Text style={[styles.h3, { color: t.bandText }]}>{title}</Text>
            <Text style={[styles.body, { color: t.bandMuted }]}>{text}</Text>
          </View>
        ))}
        <Text style={[styles.body, { color: t.bandText, marginTop: 12 }]}>{theme.summary}</Text>
        <Button title={f(u.copy.cta)} onPress={() => router.push(cta)} />
      </View>

      <View style={[styles.footer, { borderTopColor: t.border }]}>
        <Body style={{ fontSize: 14 }}>© {new Date().getFullYear()} {appName}{mode === 'demo' ? ' · Demo mode' : ''}</Body>
        {/* White-label kits carry no Meet Hour credit. */}
        <Muted style={{ fontSize: 14 }}>{isWhiteLabel(u) ? 'Photo: Unsplash' : 'Video meetings by Meet Hour · Photo: Unsplash'}</Muted>
        <Pressable onPress={() => router.push('/host')} accessibilityRole="link" hitSlop={8}>
          <Text style={{ color: t.link, fontSize: 14, fontWeight: '600' }}>{u.hostLabel}? Open the {u.hostLabel.toLowerCase()} dashboard</Text>
        </Pressable>
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  ribbon: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 5,
    borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.14)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)',
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  ribbonText: { color: '#ffffff', fontSize: 13 },
  kicker: { fontSize: 13, fontWeight: '700', letterSpacing: 1.6 },
  title: { color: '#ffffff', fontSize: 34, lineHeight: 40, fontWeight: '800' },
  lead: { color: '#f1f5f9', fontSize: 17, lineHeight: 25 },
  section: { paddingHorizontal: 20, paddingVertical: 28, gap: 14 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, borderWidth: 1 },
  ico: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  step: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  bandCard: { gap: 8, padding: 18, borderRadius: 16, borderWidth: 1, backgroundColor: 'rgba(255,255,255,0.06)', borderColor: 'rgba(255,255,255,0.14)' },
  h2: { fontSize: 21, lineHeight: 27, fontWeight: '700' },
  h3: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 24 },
  footer: { paddingHorizontal: 20, paddingVertical: 24, gap: 6, borderTopWidth: StyleSheet.hairlineWidth },
});
