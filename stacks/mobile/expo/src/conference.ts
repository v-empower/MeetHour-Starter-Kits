// Meeting settings helpers shared by the host screens: the toolbar groups of Dashboard › Conference UI Settings.
// Groups as on the Conference UI Settings page (web/app/host/MeetingSettings.tsx).
export const GROUPS: [string, string[]][] = [
  ['Audio and video', ['microphone', 'camera', 'fodeviceselection', 'noise-suppression', 'select-background', 'videoquality', 'volume-control', 'closeaudio', 'hideselfview']],
  ['Sharing', ['desktop', 'shareaudio', 'sharedvideo', 'office_share', 'whiteboard', 'livepad']],
  ['Taking part', ['chat', 'raisehand', 'reactions', 'polls', 'closedcaptions', 'voicecommand', 'feedback']],
  ['Hosting', ['participants-pane', 'mute-everyone', 'breakout-rooms', 'recording', 'localrecording', 'livestreaming', 'invite', 'stats', 'adddonorbox', 'addclickNpledge']],
  ['Layout', ['tileview', 'filmstrip', 'horizontalstrip', 'stageview', 'layouts', 'fullscreen', 'zoomin', 'zoomout', 'fit-video', 'pin-user', 'moderator-pin', 'fixed-floating', 'participant-count']],
  ['More', ['settings', 'profile', 'shortcuts', 'help', 'embedmeeting', 'download', 'hangup']],
];

/** The toolbar buttons the server knows, in the web's groups, unknown ones under "Other". */
export function groupToolbar(known: string[]): [string, string[]][] {
  const set = new Set(known);
  const placed = new Set(GROUPS.flatMap(([, v]) => v));
  const rest = known.filter((v) => !placed.has(v));
  return [...GROUPS.map(([name, values]) => [name, values.filter((v) => set.has(v))] as [string, string[]]), ['Other', rest] as [string, string[]]]
    .filter(([, v]) => v.length > 0);
}

/** Video quality values as the dashboard names them. */
export const resolutionLabel = (v: string) => (v === '2160' ? 'Ultra HD (2160p)' : v === '1080' ? 'Full HD (1080p)' : `${v}p`);
