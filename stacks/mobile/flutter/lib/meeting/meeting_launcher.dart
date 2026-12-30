// Opens the Meet Hour meeting with the SDK (a native screen over the app) and reports when it ends. Screens use the
// MeetingLauncher interface, so widget tests can use a fake.
import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:meet_hour/meet_hour.dart';

import '../api/models.dart';
import 'join_options.dart';

class MeetingCallbacks {
  const MeetingCallbacks({this.onJoined, this.onTerminated, this.onError});

  final VoidCallback? onJoined;
  final VoidCallback? onTerminated;
  final void Function(Object error)? onError;
}

abstract class MeetingLauncher {
  /// Opens the meeting. Returns an error message when the SDK refused to open it, else null.
  Future<String?> open(JoinInfo join, {String? subject, MeetingCallbacks callbacks = const MeetingCallbacks()});

  /// Leaves the meeting (closes the SDK's screen).
  void close();
}

class MeetHourLauncher implements MeetingLauncher {
  MeetingCallbacks? _current;
  bool _listening = false;

  // One app-wide listener: the SDK broadcasts every meeting's events to its global listeners, and removing a listener
  // from inside its own callback would change the list the SDK is walking.
  void _listen() {
    if (_listening) return;
    _listening = true;
    MeetHour.addListener(MeetHourMeetingListener(
      onConferenceJoined: (_) => _current?.onJoined?.call(),
      onConferenceTerminated: (message) {
        final cb = _current;
        _current = null;
        if (kDebugMode) debugPrint('Meet Hour meeting ended: $message');
        cb?.onTerminated?.call();
      },
      onError: (error) => _current?.onError?.call(error as Object),
    ));
  }

  @override
  Future<String?> open(JoinInfo join, {String? subject, MeetingCallbacks callbacks = const MeetingCallbacks()}) async {
    _listen();
    final plan = buildMeetingPlan(join, subject: subject);
    if (kDebugMode && plan.unsupportedFlags.isNotEmpty) {
      debugPrint('Kit feature flags this SDK has no switch for: ${plan.unsupportedFlags.join(', ')}');
    }
    _current = callbacks;
    try {
      final res = await MeetHour.joinMeeting(plan.options);
      if (res.error != null) {
        _current = null;
        return res.message ?? res.error.toString();
      }
      return null;
    } catch (e) {
      _current = null;
      return e.toString();
    }
  }

  @override
  void close() => MeetHour.closeMeeting();
}
