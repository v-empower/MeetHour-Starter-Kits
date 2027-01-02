// The meeting in the browser: the Meet Hour External API script (the join answer's scriptUrl, with its apiKey) builds
// the meeting's iframe inside a <div> that Flutter places in the page (HtmlElementView). The join token already carries
// the kit's Conference UI / Config Settings; the same values go into the embed: configOverwrite = join.conference.config
// with toolbarButtons = join.conference.toolbar (the conference takes the toolbar from there in an iframe), and
// interfaceConfigOverwrite.TOOLBAR_BUTTONS too (harmless). readyToClose (the meeting ended, or the person left) calls
// onLeave.
import 'dart:async';
import 'dart:js_interop';
import 'dart:js_interop_unsafe';

import 'package:material_ui/material_ui.dart';
import 'package:web/web.dart' as web;

import '../api/models.dart';

@JS('MeetHourExternalAPI')
extension type _MeetHourExternalApi._(JSObject _) implements JSObject {
  external factory _MeetHourExternalApi(String domain, JSObject options);
  external void on(String event, JSFunction handler);
  external void dispose();
}

Future<void>? _script;

/// Loads {scriptUrl}?apiKey=... once.
Future<void> _loadScript(JoinInfo join, String scriptUrl) {
  if (globalContext.has('MeetHourExternalAPI')) return Future.value();
  return _script ??= () {
    final done = Completer<void>();
    final script = web.HTMLScriptElement()
      ..async = true
      ..src = '$scriptUrl${scriptUrl.contains('?') ? '&' : '?'}apiKey=${Uri.encodeQueryComponent(join.apiKey)}';
    script.onload = ((web.Event _) {
      if (globalContext.has('MeetHourExternalAPI')) {
        done.complete();
      } else {
        done.completeError('The Meet Hour meeting script did not start.');
      }
    }).toJS;
    script.onerror = ((web.Event _) {
      _script = null;
      done.completeError('The Meet Hour meeting script could not be loaded ($scriptUrl).');
    }).toJS;
    web.document.head!.append(script);
    return done.future;
  }();
}

class MeetingEmbed extends StatefulWidget {
  const MeetingEmbed({super.key, required this.join, required this.onLeave, required this.onProblem});

  final JoinInfo join;
  final VoidCallback onLeave;
  final void Function(String message) onProblem;

  @override
  State<MeetingEmbed> createState() => _MeetingEmbedState();
}

class _MeetingEmbedState extends State<MeetingEmbed> {
  _MeetHourExternalApi? _api;
  bool _disposed = false;

  Future<void> _start(web.HTMLDivElement parent) async {
    final join = widget.join;
    parent.style
      ..width = '100%'
      ..height = '100%';
    try {
      await _loadScript(join, join.scriptUrl);
    } catch (e) {
      if (!_disposed) widget.onProblem(e.toString());
      return;
    }
    if (_disposed) return;
    final toolbar = join.conference.toolbar;
    final options =
        {
              'roomName': join.meetingId,
              'jwt': join.jwt,
              'pcode': join.passcode,
              'apiKey': join.apiKey,
              'userInfo': {'displayName': join.displayName},
              'configOverwrite': {'disableInviteFunctions': true, ...join.conference.config, 'toolbarButtons': toolbar},
              'interfaceConfigOverwrite': {'DISABLE_TOURS': true, 'TOOLBAR_BUTTONS': toolbar},
            }.jsify()
            as JSObject;
    options['parentNode'] = parent;
    final api = _MeetHourExternalApi(join.domain, options);
    _api = api;
    // A block iframe: an inline one sits on the text baseline and would stick out below the frame.
    final frame = parent.querySelector('iframe') as web.HTMLElement?;
    frame?.style.display = 'block';
    api.on(
      'readyToClose',
      (() {
        if (!_disposed) widget.onLeave();
      }).toJS,
    );
  }

  @override
  void dispose() {
    _disposed = true;
    try {
      _api?.dispose();
    } catch (_) {
      // already closed
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => HtmlElementView.fromTagName(tagName: 'div', onElementCreated: (element) => _start(element as web.HTMLDivElement));
}
