import 'package:flutter_test/flutter_test.dart';
import 'package:meet_hour/meet_hour.dart';
import 'package:meethour_starter_kit/api/models.dart';
import 'package:meethour_starter_kit/meeting/join_options.dart';

JoinInfo join({Map<String, dynamic> config = const {}, Map<String, bool> flags = const {}, String jwt = 'eyJ.jwt', String passcode = 'pc123', String domain = 'meethour.io', String role = 'guest'}) =>
    JoinInfo.fromJson({
      'domain': domain,
      'meetingId': 'MHR261230981',
      'jwt': jwt,
      'passcode': passcode,
      'displayName': 'Jordan Reyes',
      'role': role,
      'demo': true,
      'conference': {'toolbar': <String>[], 'config': config, 'featureFlags': flags},
    });

void main() {
  test('room, server, token, passcode, name and subject', () {
    final o = buildMeetingPlan(join(), subject: 'Video visit').options;
    expect(o.room, 'MHR261230981');
    expect(o.serverURL, 'https://meethour.io');
    expect(o.token, 'eyJ.jwt');
    expect(o.pcode, 'pc123');
    expect(o.userDisplayName, 'Jordan Reyes');
    expect(o.subject, 'Video visit');
  });

  test('empty token and passcode are not sent', () {
    final o = buildMeetingPlan(join(jwt: '', passcode: '')).options;
    expect(o.token, isNull);
    expect(o.pcode, isNull);
    expect(o.subject, isNull);
  });

  test('server URL from the domain', () {
    expect(serverUrlFor('meethour.io'), 'https://meethour.io');
    expect(serverUrlFor('https://video.example.com/'), 'https://video.example.com');
    expect(serverUrlFor(''), 'https://meethour.io');
    expect(buildMeetingPlan(join(domain: 'video.example.com')).options.serverURL, 'https://video.example.com');
  });

  test('pre-join page: on unless Config Settings turn it off', () {
    expect(buildMeetingPlan(join()).options.prejoinPageEnabled, isTrue);
    expect(buildMeetingPlan(join(config: {'prejoinPageEnabled': true})).options.prejoinPageEnabled, isTrue);
    expect(buildMeetingPlan(join(config: {'prejoinPageEnabled': false})).options.prejoinPageEnabled, isFalse);
  });

  test('kit feature flags become SDK feature flags', () {
    final plan = buildMeetingPlan(join(flags: {
      'chat.enabled': true,
      'invite.enabled': false,
      'raise-hand.enabled': true,
      'recording.enabled': false,
      'live-streaming.enabled': false,
      'tile-view.enabled': true,
      'video-share.enabled': false,
      'close-captions.enabled': true,
      'toolbox.enabled': true,
      'prejoinpage.enabled': false,
      'welcomepage.enabled': false,
    }));
    final f = plan.options.featureFlags;
    expect(f[FeatureFlagEnum.CHAT_ENABLED], isTrue);
    expect(f[FeatureFlagEnum.INVITE_ENABLED], isFalse);
    expect(f[FeatureFlagEnum.ADD_PEOPLE_ENABLED], isFalse);
    expect(f[FeatureFlagEnum.RAISE_HAND_ENABLED], isTrue);
    expect(f[FeatureFlagEnum.RECORDING_ENABLED], isFalse);
    expect(f[FeatureFlagEnum.IOS_RECORDING_ENABLED], isFalse);
    expect(f[FeatureFlagEnum.LIVE_STREAMING_ENABLED], isFalse);
    expect(f[FeatureFlagEnum.TILE_VIEW_ENABLED], isTrue);
    expect(f[FeatureFlagEnum.VIDEO_SHARE_BUTTON_ENABLED], isFalse);
    expect(f[FeatureFlagEnum.CLOSE_CAPTIONS_ENABLED], isTrue);
    expect(f[FeatureFlagEnum.WELCOME_PAGE_ENABLED], isFalse);
    // toolbox.enabled has no switch in this SDK version; prejoinpage.enabled is the prejoinPageEnabled option.
    expect(plan.unsupportedFlags, ['toolbox.enabled']);
    expect(plan.sdkFeatureFlags['chat.enabled'], isTrue);
    expect(plan.sdkFeatureFlags['add-people.enabled'], isFalse);
    expect(plan.options.disableInviteFunctions, isTrue);
  });

  test('invite on: invite functions stay', () {
    final plan = buildMeetingPlan(join(flags: {'invite.enabled': true}));
    expect(plan.options.disableInviteFunctions, isFalse);
    expect(plan.options.featureFlags[FeatureFlagEnum.INVITE_ENABLED], isTrue);
  });

  test('the welcome page is always off, even with no flags', () {
    final plan = buildMeetingPlan(join());
    expect(plan.options.featureFlags, {FeatureFlagEnum.WELCOME_PAGE_ENABLED: false});
    expect(plan.unsupportedFlags, isEmpty);
    expect(plan.options.getFeatureFlags(), {'welcomepage.enabled': false});
  });

  test('a silent observer: chat, raise hand and invite off, whatever the flags say', () {
    final plan = buildMeetingPlan(join(role: 'observer', flags: {
      'chat.enabled': true,
      'raise-hand.enabled': true,
      'invite.enabled': true,
      'tile-view.enabled': true,
    }));
    final f = plan.options.featureFlags;
    expect(f[FeatureFlagEnum.CHAT_ENABLED], isFalse);
    expect(f[FeatureFlagEnum.RAISE_HAND_ENABLED], isFalse);
    expect(f[FeatureFlagEnum.INVITE_ENABLED], isFalse);
    expect(f[FeatureFlagEnum.ADD_PEOPLE_ENABLED], isFalse);
    expect(f[FeatureFlagEnum.TILE_VIEW_ENABLED], isTrue); // the rest of the join's flags stay
    expect(plan.options.disableInviteFunctions, isTrue);
    // Guests are not touched.
    expect(buildMeetingPlan(join(flags: {'chat.enabled': true})).options.featureFlags[FeatureFlagEnum.CHAT_ENABLED], isTrue);
  });
}
