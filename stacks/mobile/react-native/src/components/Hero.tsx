// The home banner: the theme photo (served by the kit's web app) under a dark wash, with the theme colours as a
// gradient behind it, so the banner still looks right when the photo cannot load.
import { useEffect, useState, type ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import { photoUrl } from '../kit';
import { heroGradient } from '../theme';
import { useKit } from '../kit-context';

export function Hero({ children }: { children: ReactNode }) {
  const { theme, apiBase, server } = useKit();
  const uri = photoUrl(theme, apiBase);
  const [failed, setFailed] = useState(false);
  // A photo that failed while the server was down gets another chance once it answers.
  useEffect(() => {
    if (server === 'ok') setFailed(false);
  }, [server, uri]);
  return (
    <View style={styles.hero}>
      <LinearGradient colors={heroGradient(theme)} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      {uri && !failed ? (
        <Image
          source={{ uri }}
          style={StyleSheet.absoluteFill}
          resizeMode="cover"
          onError={() => setFailed(true)}
          accessibilityIgnoresInvertColors
          accessible={false}
        />
      ) : null}
      <LinearGradient
        colors={['rgba(0,0,0,0.30)', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.78)']}
        start={{ x: 0.5, y: 0 }}
        end={{ x: 0.5, y: 1 }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.content}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { overflow: 'hidden', minHeight: 420, justifyContent: 'flex-end' },
  content: { paddingHorizontal: 22, paddingTop: 72, paddingBottom: 32, gap: 12 },
});
