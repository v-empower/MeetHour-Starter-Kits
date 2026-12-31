// The catalog names its icons with Feather names (the web kit's icon set); the app draws them with Ionicons, which come
// with Ionic. Unknown names fall back to a check mark.
import {
  addCircleOutline, alertCircleOutline, arrowForward, barChartOutline, bookOutline, briefcaseOutline, cafeOutline, calendarOutline,
  cameraOutline, cardOutline, chatbubbleOutline, checkmark, checkmarkCircleOutline, chevronForward, clipboardOutline, cloudOfflineOutline,
  codeSlashOutline, compassOutline, createOutline, cutOutline, desktopOutline, documentTextOutline, eyeOutline, filmOutline, flashOutline,
  giftOutline, gitBranchOutline, globeOutline, happyOutline, hardwareChipOutline, headsetOutline, heartOutline, homeOutline, imageOutline,
  keyOutline, layersOutline, leafOutline, libraryOutline, locateOutline, locationOutline, lockClosedOutline, mapOutline, micOutline,
  moonOutline, musicalNotesOutline, notificationsOutline, partlySunnyOutline, peopleOutline, personAddOutline, phonePortraitOutline,
  playCircleOutline, pulseOutline, radioOutline, refreshOutline, ribbonOutline, settingsOutline, shareSocialOutline, shieldOutline,
  starOutline, sunnyOutline, timeOutline, trendingUpOutline, umbrellaOutline, videocamOutline, videocamOffOutline, waterOutline,
} from 'ionicons/icons';

const FEATHER: Record<string, string> = {
  activity: pulseOutline, award: ribbonOutline, 'bar-chart-2': barChartOutline, bell: notificationsOutline, book: bookOutline,
  'book-open': libraryOutline, briefcase: briefcaseOutline, calendar: calendarOutline, camera: cameraOutline, clipboard: clipboardOutline,
  clock: timeOutline, code: codeSlashOutline, coffee: cafeOutline, compass: compassOutline, cpu: hardwareChipOutline, droplet: waterOutline,
  'edit-3': createOutline, 'file-text': documentTextOutline, film: filmOutline, gift: giftOutline, 'git-branch': gitBranchOutline,
  globe: globeOutline, headphones: headsetOutline, heart: heartOutline, home: homeOutline, image: imageOutline, key: keyOutline,
  layers: layersOutline, lock: lockClosedOutline, map: mapOutline, 'map-pin': locationOutline, 'message-circle': chatbubbleOutline,
  mic: micOutline, monitor: desktopOutline, moon: moonOutline, music: musicalNotesOutline, 'play-circle': playCircleOutline,
  'plus-square': addCircleOutline, radio: radioOutline, scissors: cutOutline, 'share-2': shareSocialOutline, shield: shieldOutline,
  smartphone: phonePortraitOutline, smile: happyOutline, star: starOutline, sun: sunnyOutline, sunrise: partlySunnyOutline,
  target: locateOutline, 'trending-up': trendingUpOutline, umbrella: umbrellaOutline, 'user-check': personAddOutline, users: peopleOutline,
  video: videocamOutline, 'video-off': videocamOffOutline, wind: leafOutline, zap: flashOutline,
  // The app's own.
  check: checkmark, 'check-circle': checkmarkCircleOutline, 'arrow-right': arrowForward, 'chevron-right': chevronForward,
  'credit-card': cardOutline, eye: eyeOutline, 'refresh-cw': refreshOutline, settings: settingsOutline, 'wifi-off': cloudOfflineOutline,
  'alert-triangle': alertCircleOutline,
};

/** The Ionicon for a Feather name from the catalog. */
export function icon(name: string | null | undefined): string {
  return (name && FEATHER[name]) || checkmark;
}

export const KNOWN_ICONS = Object.keys(FEATHER);
