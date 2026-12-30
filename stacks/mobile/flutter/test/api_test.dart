import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:meethour_starter_kit/api/kit_api.dart';
import 'package:meethour_starter_kit/api/models.dart';
import 'package:meethour_starter_kit/storage/kit_store.dart';

import 'support.dart';

final joinAnswer = {
  'join': {
    'domain': 'meethour.io',
    'meetingId': 'MHR261230981',
    'jwt': 'eyJ.test',
    'passcode': 'k3Q9xT2m',
    'apiKey': '',
    'displayName': 'Jordan Reyes',
    'role': 'guest',
    'demo': true,
    'expiresAt': '2026-12-30T10:10:00Z',
    'conference': {
      'toolbar': ['microphone', 'camera', 'chat', 'hangup'],
      'config': {'prejoinPageEnabled': false},
      'featureFlags': {'tile-view.enabled': true, 'invite.enabled': false, 'toolbox.enabled': true},
    },
  },
};

void main() {
  group('headers', () {
    test('guest calls send X-Booking-Token, never the host code', () async {
      final server = FakeServer({
        'GET /api/kit/bookings/b_1': (c) => {
              'booking': {'id': 'b_1', 'sessionId': 's_1', 'name': 'Jordan', 'status': 'waiting'},
              'session': {'id': 's_1', 'title': 'Video visit', 'startsAt': '2026-12-30T10:00:00Z', 'durationMin': 30},
            },
      });
      final api = server.api()..hostCode = 'secret';
      final view = await api.booking('b_1', 'tok_abc');
      final req = server.calls.single.request;
      expect(req.headers['X-Booking-Token'], 'tok_abc');
      expect(req.headers.containsKey('X-Host-Code'), isFalse);
      expect(req.headers['Accept'], 'application/json');
      expect(view.booking.isWaiting, isTrue);
      expect(view.session.startsAt.toUtc(), DateTime.utc(2026, 12, 30, 10));
    });

    test('host calls send X-Host-Code', () async {
      final server = FakeServer({'GET /api/kit/host/overview': (c) => {'waiting': [], 'upcoming': [], 'events': [], 'mode': 'demo'}});
      final api = server.api()..hostCode = 'demo';
      await api.overview();
      expect(server.calls.single.request.headers['X-Host-Code'], 'demo');
    });

    test('POST sends JSON; bookings carry startsAt or sessionId only when set', () async {
      final server = FakeServer({
        'POST /api/kit/bookings': (c) => (201, {
              'booking': {'id': 'b_9', 'sessionId': 's_9', 'name': c.body['name'], 'status': 'booked'},
              'session': {'id': 's_9', 'title': 'Visit', 'startsAt': c.body['startsAt']},
              'guestToken': 'g_tok',
            }),
      });
      final r = await server.api().createBooking(name: 'Jordan', email: 'j@example.com', startsAt: '2026-12-31T09:00:00.000Z');
      final call = server.calls.single;
      expect(call.request.headers['Content-Type'], startsWith('application/json'));
      expect(call.body, {'name': 'Jordan', 'email': 'j@example.com', 'notes': '', 'startsAt': '2026-12-31T09:00:00.000Z'});
      expect(r.guestToken, 'g_tok');
      expect(r.booking.id, 'b_9');
    });

    test('host login keeps the code for the next calls', () async {
      final server = FakeServer({
        'POST /api/kit/host/login': (c) => c.body['code'] == 'demo' ? {'ok': true} : (401, {'error': 'host_auth', 'message': 'That host code is not right.'}),
        'POST /api/kit/host/bookings/b_1/admit': (c) => {'booking': {'id': 'b_1', 'status': 'admitted'}},
      });
      final api = server.api();
      await expectLater(api.hostLogin('wrong'), throwsA(isA<KitApiException>().having((e) => e.isHostAuth, 'host auth', isTrue)));
      expect(api.hostCode, isNull);
      await api.hostLogin('demo');
      final b = await api.admit('b_1');
      expect(b.status, 'admitted');
      expect(server.calls.last.request.headers['X-Host-Code'], 'demo');
    });

    test('a trailing slash on the base URL and query parameters', () async {
      final server = FakeServer({'GET /api/kit/slots': (c) => {'date': c.request.url.queryParameters['date'], 'timezone': 'UTC', 'slots': []}});
      final api = KitApi('http://kit.test/', client: server.client());
      final day = await api.slots('2026-12-31');
      expect(server.calls.single.request.url.toString(), 'http://kit.test/api/kit/slots?date=2026-12-31');
      expect(day.date, '2026-12-31');
      expect(api.fileUrl('themes/clinic.jpg'), 'http://kit.test/themes/clinic.jpg');
      expect(api.fileUrl('https://cdn.example/p.jpg'), 'https://cdn.example/p.jpg');
    });
  });

  group('errors', () {
    Future<Object> errorOf(http.Client client, Future<Object?> Function(KitApi api) call) async {
      try {
        await call(KitApi('http://kit.test', client: client, timeout: const Duration(milliseconds: 200)));
      } catch (e) {
        return e;
      }
      fail('no error');
    }

    MockClient answer(int status, Object? body) =>
        MockClient((_) async => http.Response(body is String ? body : jsonEncode(body), status));

    test('409 not_admitted', () async {
      final e = await errorOf(answer(409, {'error': 'not_admitted', 'message': 'Please wait to be let in.'}), (a) => a.join('b', 't'));
      expect(e, isA<KitApiException>().having((x) => x.isNotAdmitted, 'not admitted', isTrue).having((x) => x.status, 'status', 409));
    });

    test('409 too_early keeps startsAt', () async {
      final e = await errorOf(answer(409, {'error': 'too_early', 'message': 'It is too early to join.', 'startsAt': '2026-12-31T09:00:00Z'}), (a) => a.join('b', 't'));
      expect(e, isA<KitApiException>().having((x) => x.isTooEarly, 'too early', isTrue).having((x) => x.body['startsAt'], 'startsAt', '2026-12-31T09:00:00Z'));
    });

    test('503 demo_unavailable', () async {
      final e = await errorOf(answer(503, {'error': 'demo_unavailable', 'message': 'Demo meetings are not available right now.', 'code': 'unavailable'}),
          (a) => a.join('b', 't'));
      expect(e, isA<KitApiException>().having((x) => x.isDemoUnavailable, 'demo unavailable', isTrue).having((x) => x.status, 'status', 503));
    });

    test('401 host_auth', () async {
      final e = await errorOf(answer(401, {'error': 'host_auth', 'message': 'Sign in with the host code.'}), (a) => a.overview());
      expect(e, isA<KitApiException>().having((x) => x.isHostAuth, 'host auth', isTrue).having((x) => x.message, 'message', 'Sign in with the host code.'));
    });

    test('an answer that is not JSON', () async {
      final e404 = await errorOf(answer(404, '<html>Not found</html>'), (a) => a.config());
      expect(e404, isA<KitApiException>().having((x) => x.code, 'code', 'http_404').having((x) => x.message, 'message', contains('kit server')));
      final e500 = await errorOf(answer(500, 'oops'), (a) => a.config());
      expect(e500, isA<KitApiException>().having((x) => x.message, 'message', 'Request failed (500).'));
      final ok = await errorOf(answer(200, '<html></html>'), (a) => a.config());
      expect(ok, isA<KitApiException>().having((x) => x.code, 'code', 'bad_response'));
    });

    test('no server: KitUnreachable with the URL tried', () async {
      final refused = MockClient((_) async => throw const SocketException('Connection refused'));
      final e = await errorOf(refused, (a) => a.config());
      expect(e, isA<KitUnreachable>().having((x) => x.url.toString(), 'url', 'http://kit.test/api/kit/config').having((x) => x.origin, 'origin', 'http://kit.test'));
      final clientError = await errorOf(MockClient((_) async => throw http.ClientException('Failed host lookup')), (a) => a.sessions());
      expect(clientError, isA<KitUnreachable>());
    });

    test('a server that never answers times out as KitUnreachable', () async {
      final slow = MockClient((_) => Completer<http.Response>().future);
      expect(await errorOf(slow, (a) => a.health()), isA<KitUnreachable>());
    });
  });

  group('models', () {
    test('join answer', () {
      final j = JoinInfo.fromJson(asMap(joinAnswer['join']));
      expect(j.meetingId, 'MHR261230981');
      expect(j.demo, isTrue);
      expect(j.isHost, isFalse);
      expect(j.conference.config['prejoinPageEnabled'], isFalse);
      expect(j.conference.featureFlags, {'tile-view.enabled': true, 'invite.enabled': false, 'toolbox.enabled': true});
      expect(j.expiresAt!.toUtc(), DateTime.utc(2026, 12, 30, 10, 10));
    });

    test('host overview and conference settings', () {
      final o = HostOverview.fromJson({
        'waiting': [
          {'booking': {'id': 'b1', 'name': 'Priya', 'status': 'waiting'}, 'session': {'id': 's1', 'title': 'Visit', 'startsAt': '2026-12-30T10:00:00Z'}},
        ],
        'upcoming': [
          {'session': {'id': 's1', 'title': 'Visit', 'status': 'live'}, 'bookings': [{'id': 'b1', 'name': 'Priya'}]},
        ],
        'events': [{'id': 'e1', 'type': 'test', 'meetingId': 'TEST', 'receivedAt': '2026-12-30T10:00:00Z', 'verified': true}],
        'mode': 'demo',
      });
      expect(o.waiting.single.booking.name, 'Priya');
      expect(o.upcoming.single.session.isLive, isTrue);
      expect(o.events.single.type, 'test');

      final c = ConferenceData.fromJson({
        'settings': {'toolbar': ['chat'], 'ui': {}, 'config': {'customResolution': '720'}, 'meetingOptions': ['ALLOW_GUEST'], 'themeColors': false, 'configSource': 'account'},
        'toolbar': [{'value': 'chat', 'label': 'Chat'}],
        'configOptions': [{'key': 'customResolution', 'kind': 'enum', 'values': ['720'], 'label': 'Video quality'}],
        'mode': 'live',
      });
      expect(c.settings.themeColors, isFalse);
      expect(c.settings.configSource, 'account');
      expect(c.toolbar.single.label, 'Chat');
      expect(c.configOptions.single.values, ['720']);
      expect(c.settings.copyWith(toolbar: ['chat', 'raisehand']).toChoice(),
          {'toolbar': ['chat', 'raisehand'], 'config': {'customResolution': '720'}, 'themeColors': false, 'configSource': 'account'});
    });
  });

  group('kept on the phone', () {
    test('bookings and the host code', () async {
      final store = MemoryKitStore();
      final saved = SavedBookings(store);
      final soon = DateTime.now().add(const Duration(hours: 1));
      await saved.save(SavedBooking(id: 'b1', token: 't1', title: 'Visit', startsAt: soon, name: 'Jordan'));
      await saved.save(SavedBooking(id: 'b0', token: 't0', title: 'Old', startsAt: DateTime.now().subtract(const Duration(days: 2)), name: 'Jordan'));
      expect(await saved.token('b1'), 't1');
      expect((await saved.upcoming()).map((b) => b.id), ['b1']);
      await saved.remove('b1');
      expect(await saved.token('b1'), isNull);

      final host = HostSession(store);
      await host.save('demo');
      expect(await host.code(), 'demo');
      await host.clear();
      expect(await host.code(), isNull);
    });
  });
}
