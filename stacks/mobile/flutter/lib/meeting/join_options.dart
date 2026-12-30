// From the kit API's join answer to the Meet Hour Flutter SDK's options: the room, server, token and passcode, the
// pre-join page and the feature flags the kit's Meeting settings give (join.conference.featureFlags). A silent
// observer (role observer) gets chat, raise hand and invite turned off.
import 'package:meet_hour/meet_hour.dart';

import '../api/models.dart';

/// Kit feature flags (contract/kit-api.md) → the SDK's FeatureFlagEnum. One kit flag can drive more than one SDK flag
/// (invite also hides "Add people"; recording also turns iOS recording on or off).
const Map<String, List<FeatureFlagEnum>> kitFeatureFlags = {
  'chat.enabled': [FeatureFlagEnum.CHAT_ENABLED],
  'invite.enabled': [FeatureFlagEnum.INVITE_ENABLED, FeatureFlagEnum.ADD_PEOPLE_ENABLED],
  'raise-hand.enabled': [FeatureFlagEnum.RAISE_HAND_ENABLED],
  'recording.enabled': [FeatureFlagEnum.RECORDING_ENABLED, FeatureFlagEnum.IOS_RECORDING_ENABLED],
  'live-streaming.enabled': [FeatureFlagEnum.LIVE_STREAMING_ENABLED],
  'tile-view.enabled': [FeatureFlagEnum.TILE_VIEW_ENABLED],
  'video-share.enabled': [FeatureFlagEnum.VIDEO_SHARE_BUTTON_ENABLED],
  'close-captions.enabled': [FeatureFlagEnum.CLOSE_CAPTIONS_ENABLED],
  'welcomepage.enabled': [FeatureFlagEnum.WELCOME_PAGE_ENABLED],
};

/// Kit flags that are options of their own in the SDK rather than feature flags.
const Set<String> kitFlagsAsOptions = {'prejoinpage.enabled'};

/// A silent observer only watches: no chat, no raised hand, no inviting, whatever the join's feature flags say.
const List<FeatureFlagEnum> observerOff = [
  FeatureFlagEnum.CHAT_ENABLED,
  FeatureFlagEnum.RAISE_HAND_ENABLED,
  FeatureFlagEnum.INVITE_ENABLED,
  FeatureFlagEnum.ADD_PEOPLE_ENABLED,
];

/// The SDK options for a join, and the kit flags this SDK version has no switch for (reported, not sent).
class MeetingPlan {
  const MeetingPlan(this.options, {this.unsupportedFlags = const []});

  final MeetHourMeetingOptions options;
  final List<String> unsupportedFlags;

  Map<String, bool> get sdkFeatureFlags => {
        for (final e in options.featureFlags.entries) FeatureFlagHelper.featureFlags[e.key] ?? e.key.name: e.value,
      };
}

/// `https://<domain>` (keeps a scheme if the domain already has one).
String serverUrlFor(String domain) {
  final d = domain.trim().replaceFirst(RegExp(r'/+$'), '');
  if (d.startsWith('https://') || d.startsWith('http://')) return d;
  return 'https://${d.isEmpty ? 'meethour.io' : d}';
}

/// The pre-join page shows unless the kit's Config Settings turn it off.
bool prejoinFor(JoinInfo join) => join.conference.config['prejoinPageEnabled'] != false;

MeetingPlan buildMeetingPlan(JoinInfo join, {String? subject}) {
  final flags = join.conference.featureFlags;
  final options = MeetHourMeetingOptions(room: join.meetingId)
    ..serverURL = serverUrlFor(join.domain)
    ..token = join.jwt.isEmpty ? null : join.jwt
    ..pcode = join.passcode.isEmpty ? null : join.passcode
    ..userDisplayName = join.displayName.isEmpty ? null : join.displayName
    ..subject = (subject?.isNotEmpty ?? false) ? subject : null
    ..prejoinPageEnabled = prejoinFor(join)
    ..disableInviteFunctions = join.isObserver || flags['invite.enabled'] != true;

  final unsupported = <String>[];
  options.featureFlags[FeatureFlagEnum.WELCOME_PAGE_ENABLED] = false;
  for (final entry in flags.entries) {
    final targets = kitFeatureFlags[entry.key];
    if (targets != null) {
      for (final f in targets) {
        options.featureFlags[f] = entry.value;
      }
    } else if (!kitFlagsAsOptions.contains(entry.key)) {
      unsupported.add(entry.key);
    }
  }
  if (join.isObserver) {
    for (final f in observerOff) {
      options.featureFlags[f] = false;
    }
  }
  return MeetingPlan(options, unsupportedFlags: unsupported);
}
