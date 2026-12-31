import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:meethour_starter_kit/api/models.dart';
import 'package:meethour_starter_kit/app_state.dart';
import 'package:meethour_starter_kit/kit/fill.dart';
import 'package:meethour_starter_kit/screens/book_screen.dart';
import 'package:meethour_starter_kit/screens/host_screen.dart';
import 'package:meethour_starter_kit/screens/visit_screen.dart';
import 'package:meethour_starter_kit/screens/waiting_screen.dart';
import 'package:meethour_starter_kit/storage/kit_store.dart';
import 'package:meethour_starter_kit/widgets/problem_panel.dart';

import 'support.dart';

const slot1 = '2030-01-07T09:00:00.000Z';
const slot2 = '2030-01-07T09:30:00.000Z';
const slot3 = '2030-01-07T10:00:00.000Z';

Map<String, dynamic> session(String id, {String title = 'Harbor-visits', String startsAt = slot1, int seatsLeft = 0, int capacity = 1, String status = 'scheduled'}) =>
    {'id': id, 'title': title, 'kind': 'slot', 'startsAt': startsAt, 'durationMin': 30, 'capacity': capacity, 'seatsLeft': seatsLeft, 'status': status, 'hasMeeting': false};

Map<String, dynamic> booking(String id, String status, {String name = 'Jordan Reyes'}) =>
    {'id': id, 'sessionId': 's_1', 'name': name, 'email': 'jordan@example.com', 'notes': '', 'status': status};

final joinAnswer = {
  'join': {
    'domain': 'meethour.io',
    'meetingId': 'MHR1',
    'jwt': 'eyJ.t',
    'passcode': 'p',
    'displayName': 'Jordan Reyes',
    'role': 'guest',
    'demo': true,
    'expiresAt': '2030-01-07T09:10:00Z',
    'conference': {'toolbar': ['chat'], 'config': {'prejoinPageEnabled': true}, 'featureFlags': {'tile-view.enabled': true}},
  },
};

String clock(String iso) => formatClock(DateTime.parse(iso));

void main() {
  group('Home', () {
    for (final mode in [ThemeMode.light, ThemeMode.dark]) {
      testWidgets('renders the theme and use case texts (${mode.name})', (tester) async {
        final server = FakeServer({'GET /api/kit/config': (_) => configAnswer()});
        await pumpApp(tester, fakeServices(fakeKit(), server), mode: mode);

        expect(find.text('Harbor'), findsOneWidget); // app bar brand
        expect(find.text('HARBOR VIDEO'), findsOneWidget); // kicker
        expect(find.text('Meet the harbor from anywhere'), findsOneWidget);
        expect(find.text('Book a call and talk on video.'), findsOneWidget);
        expect(find.text('Book a harbor call →'), findsOneWidget);
        expect(find.textContaining('Demo mode: sample data'), findsOneWidget);
        // Bottom tabs: Home, Book, the host label.
        expect(find.text('Home'), findsOneWidget);
        expect(find.text('Book'), findsOneWidget);
        expect(find.text('Captain'), findsOneWidget);

        await tester.scrollUntilVisible(find.text('Why sailors like us'), 300);
        expect(find.text('Calm water'), findsOneWidget);
        await tester.scrollUntilVisible(find.text('How it works'), 300);
        await tester.scrollUntilVisible(find.text('Choose when to meet your captain.'), 300);
        await tester.scrollUntilVisible(find.text('On every call'), 300);
        await tester.scrollUntilVisible(find.text('Recording'), 300);
        await tester.scrollUntilVisible(find.text('Video meetings by Meet Hour · Photo: Unsplash'), 300);
      });
    }

    testWidgets('the call to action opens the booking tab', (tester) async {
      final server = FakeServer({
        'GET /api/kit/config': (_) => configAnswer(),
        'GET /api/kit/slots': (c) => {'date': c.request.url.queryParameters['date'], 'timezone': 'UTC', 'slots': []},
      });
      await pumpApp(tester, fakeServices(fakeKit(), server));
      await tester.tap(find.text('Book a harbor call →'));
      await tester.pumpAndSettle();
      expect(find.text('Pick a time with your captain.'), findsOneWidget);
      expect(find.text('No free times today.'), findsOneWidget);
    });

    testWidgets('no booking page in the use case: no Book tab, the call to action opens the host tab', (tester) async {
      final server = FakeServer({'GET /api/kit/config': (_) => configAnswer()});
      await pumpApp(tester, fakeServices(fakeKit(useCase: 'showcase'), server));
      expect(find.text('Book'), findsNothing);
      await tester.tap(find.text('Book a harbor call →'));
      await tester.pumpAndSettle();
      expect(find.text('Captain dashboard'), findsOneWidget);
      expect(find.textContaining('In demo mode it is "demo"'), findsOneWidget);
    });

    testWidgets('the kit server decides the theme, use case and app name', (tester) async {
      final catalog = readJson('test/fixtures/fake_catalog.json');
      final corporate = (catalog['themes'] as List).last as Map<String, dynamic>;
      final classroom = (catalog['useCases'] as Map)['classroom'] as Map<String, dynamic>;
      final server = FakeServer({
        'GET /api/kit/config': (_) => {...configAnswer(), 'appName': 'Server Brand', 'theme': corporate, 'useCase': classroom},
        'GET /api/kit/sessions': (_) => {'sessions': [session('s_1', title: 'Evening class', seatsLeft: 4, capacity: 12)]},
      });
      await pumpApp(tester, fakeServices(fakeKit(), server)); // bundled: harbor + harbor-visits
      expect(find.text('Server Brand'), findsOneWidget);
      expect(find.text('Meetings that work'), findsOneWidget);
      expect(find.text('Meet the harbor from anywhere'), findsNothing);
      await tester.tap(find.text('Book'));
      await tester.pumpAndSettle();
      expect(find.text('Classes'), findsOneWidget); // the server's use case books classes
      expect(find.text('4 seats left'), findsOneWidget);
    });

    testWidgets("kit server down: the bundled theme, \"Can't reach the kit server\" and Retry", (tester) async {
      final catalog = readJson('test/fixtures/fake_catalog.json');
      final corporate = (catalog['themes'] as List).last as Map<String, dynamic>;
      final server = FakeServer({'GET /api/kit/config': (_) => throw const SocketException('Connection refused')});
      final services = fakeServices(fakeKit(), server);
      await pumpApp(tester, services);
      expect(find.text('Meet the harbor from anywhere'), findsOneWidget); // bundled kit.config.json + catalog
      expect(find.text("Can't reach the kit server"), findsOneWidget);
      expect(find.text('http://kit.test/api/kit/config'), findsOneWidget);
      expect(find.text('Connection refused'), findsOneWidget);
      expect(find.textContaining('Demo mode'), findsNothing);

      server.routes['GET /api/kit/config'] = (_) => {...configAnswer(), 'theme': corporate};
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(services.server.value, isA<ServerOnline>());
      expect(find.text("Can't reach the kit server"), findsNothing);
      expect(find.text('Meetings that work'), findsOneWidget); // now the server's theme
    });
  });

  group('Book', () {
    testWidgets('one-to-one: days, free times, book, then the waiting room', (tester) async {
      final store = MemoryKitStore();
      final server = FakeServer({
        'GET /api/kit/slots': (c) => {
              'date': c.request.url.queryParameters['date'],
              'timezone': 'UTC',
              'slots': [
                {'startsAt': slot1, 'available': true},
                {'startsAt': slot2, 'available': false},
                {'startsAt': slot3, 'available': true},
              ],
            },
        'POST /api/kit/bookings': (c) => (201, {'booking': booking('b_1', 'booked', name: c.body['name'] as String), 'session': session('s_1'), 'guestToken': 'tok_1'}),
        'GET /api/kit/bookings/b_1': (_) => {'booking': booking('b_1', 'booked'), 'session': session('s_1')},
      });
      final services = fakeServices(fakeKit(), server, store: store);
      services.server.value = ServerOnline(ServerConfig.fromJson(configAnswer()));
      final days = nextWeekdays(7, from: DateTime(2030, 1, 7));
      await pumpScreen(tester, services, BookScreen(days: days));
      await tester.pumpAndSettle();

      expect(find.text('Book a harbor call'), findsOneWidget);
      expect(find.text('Choose a time'), findsOneWidget);
      expect(find.text('Mon'), findsOneWidget);
      expect(find.text(clock(slot1)), findsOneWidget);
      expect(find.text(clock(slot2)), findsOneWidget);
      expect(server.called('GET', '/api/kit/slots').first.request.url.queryParameters['date'], '2030-01-07');

      // Submitting without a time asks for one.
      await tester.enterText(find.widgetWithText(TextFormField, 'Your name'), 'Jordan Reyes');
      await tester.enterText(find.widgetWithText(TextFormField, 'E-mail'), 'jordan@example.com');
      await tester.ensureVisible(find.text('Book call'));
      await tester.tap(find.text('Book call'));
      await tester.pumpAndSettle();
      expect(find.text('Please pick a time.'), findsOneWidget);

      // A taken time cannot be picked.
      await tester.tap(find.text(clock(slot2)), warnIfMissed: false);
      await tester.tap(find.text(clock(slot3)));
      await tester.ensureVisible(find.text('Book call'));
      await tester.tap(find.text('Book call'));
      await tester.pumpAndSettle();

      final post = server.called('POST', '/api/kit/bookings').single;
      expect(post.body['startsAt'], slot3);
      expect(post.body['name'], 'Jordan Reyes');
      expect(post.body.containsKey('sessionId'), isFalse);
      expect(await SavedBookings(store).token('b_1'), 'tok_1');
      expect(find.byType(WaitingScreen), findsOneWidget);
      expect(find.text('Sailor lobby'), findsWidgets); // admit use case: the waiting room
      expect(find.text("I'm here"), findsOneWidget);
      expect(server.called('GET', '/api/kit/bookings/b_1').single.request.headers['X-Booking-Token'], 'tok_1');
    });

    testWidgets('classes: sessions with seats, full ones cannot be picked', (tester) async {
      final server = FakeServer({
        'GET /api/kit/sessions': (_) => {
              'sessions': [
                session('s_full', title: 'Morning class', seatsLeft: 0, capacity: 12),
                session('s_open', title: 'Evening class', startsAt: slot3, seatsLeft: 5, capacity: 12),
              ],
            },
      });
      final services = fakeServices(fakeKit(useCase: 'classroom'), server);
      services.server.value = ServerOnline(ServerConfig.fromJson(configAnswer()));
      await pumpScreen(tester, services, const BookScreen());
      await tester.pumpAndSettle();
      expect(find.text('Classes'), findsOneWidget);
      expect(find.text('Morning class'), findsOneWidget);
      expect(find.text('Full'), findsOneWidget);
      expect(find.text('5 seats left'), findsOneWidget);
      expect(find.text('Choose a time'), findsNothing);
    });

    testWidgets('queue: name only, no picker, e-mail optional', (tester) async {
      final server = FakeServer({
        'POST /api/kit/bookings': (c) => (201, {'booking': booking('b_q', 'waiting'), 'session': session('s_q'), 'guestToken': 'tok_q'}),
        'GET /api/kit/bookings/b_q': (_) => {'booking': booking('b_q', 'waiting'), 'session': session('s_q')},
      });
      final services = fakeServices(fakeKit(useCase: 'support'), server);
      services.server.value = ServerOnline(ServerConfig.fromJson(configAnswer()));
      await pumpScreen(tester, services, const BookScreen());
      await tester.pumpAndSettle();
      expect(find.text('Choose a time'), findsNothing);
      await tester.enterText(find.widgetWithText(TextFormField, 'Your name'), 'Sam');
      await tester.ensureVisible(find.text('Book call'));
      await tester.tap(find.text('Book call'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 500));
      final post = server.called('POST', '/api/kit/bookings').single;
      expect(post.body, {'name': 'Sam', 'email': '', 'notes': ''});
      expect(find.text('Your captain will let you in shortly.'), findsOneWidget);
    });

    testWidgets("kit server down: \"Can't reach the kit server\" with the URL", (tester) async {
      final server = FakeServer({});
      final services = fakeServices(fakeKit(), server);
      await services.connect(); // 404 from the fake server: answered, but not like a kit server
      server.routes['GET /api/kit/config'] = (_) => throw const SocketException('Connection refused');
      await services.connect();
      await pumpScreen(tester, services, const BookScreen());
      await tester.pumpAndSettle();
      expect(find.byType(UnreachablePanel), findsOneWidget);
      expect(find.text("Can't reach the kit server"), findsOneWidget);
      expect(find.text('http://kit.test/api/kit/config'), findsOneWidget);
      // Retry once the server is up.
      server.routes['GET /api/kit/config'] = (_) => configAnswer();
      server.routes['GET /api/kit/slots'] = (_) => {'date': '', 'timezone': 'UTC', 'slots': <Object>[]};
      await tester.ensureVisible(find.text('Try again'));
      await tester.pump();
      await tester.tap(find.text('Try again'));
      await tester.pumpAndSettle();
      expect(services.server.value, isA<ServerOnline>());
    });
  });

  group('Waiting and visit', () {
    testWidgets('admitted guests go to the meeting; it opens with the SDK and ends', (tester) async {
      var status = 'waiting';
      final launcher = FakeLauncher();
      final server = FakeServer({
        'GET /api/kit/bookings/b_1': (_) => {'booking': booking('b_1', status), 'session': session('s_1')},
        'POST /api/kit/bookings/b_1/join': (c) => joinAnswer,
      });
      final services = fakeServices(fakeKit(), server, launcher: launcher);
      await pumpScreen(tester, services, const WaitingScreen(bookingId: 'b_1', token: 'tok_1', pollEvery: Duration(seconds: 4)));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.text('Your captain will let you in shortly.'), findsOneWidget);

      status = 'admitted'; // the host lets the guest in
      await tester.pump(const Duration(seconds: 4));
      await tester.pump(const Duration(milliseconds: 500));
      await tester.pump(const Duration(milliseconds: 500));
      expect(find.byType(VisitScreen), findsOneWidget);
      expect(server.called('POST', '/api/kit/bookings/b_1/join').single.request.headers['X-Booking-Token'], 'tok_1');
      expect(launcher.opened.single.meetingId, 'MHR1');
      expect(find.textContaining('Demo meeting · ends'), findsOneWidget);

      launcher.end();
      await tester.pump();
      expect(find.text('Your call has ended. Fair winds.'), findsOneWidget);
      expect(find.text('Back to home'), findsOneWidget);
    });

    testWidgets('demo meetings unavailable: a friendly panel, not a crash', (tester) async {
      final server = FakeServer({
        'POST /api/kit/bookings/b_1/join': (_) => (503, {'error': 'demo_unavailable', 'message': 'Demo meetings are not available right now.', 'code': 'unavailable'}),
      });
      final launcher = FakeLauncher();
      await pumpScreen(tester, fakeServices(fakeKit(), server, launcher: launcher), const VisitScreen(bookingId: 'b_1', token: 'tok_1'));
      await tester.pumpAndSettle();
      expect(find.byType(DemoUnavailablePanel), findsOneWidget);
      expect(find.text('Demo meetings are not available right now'), findsOneWidget);
      expect(find.textContaining('use your own Meet Hour account'), findsOneWidget);
      expect(launcher.opened, isEmpty);
    });

    testWidgets('not admitted yet: back to the waiting room', (tester) async {
      final server = FakeServer({
        'POST /api/kit/bookings/b_1/join': (_) => (409, {'error': 'not_admitted', 'message': 'Please wait to be let in.'}),
        'GET /api/kit/bookings/b_1': (_) => {'booking': booking('b_1', 'booked'), 'session': session('s_1')},
      });
      await pumpScreen(tester, fakeServices(fakeKit(), server), const VisitScreen(bookingId: 'b_1', token: 'tok_1'));
      await tester.pumpAndSettle();
      expect(find.byType(WaitingScreen), findsOneWidget);
      await tester.tap(find.text("I'm here"));
      await tester.pump();
      expect(server.called('POST', '/api/kit/bookings/b_1/checkin'), hasLength(1));
    });
  });

  group('Host', () {
    testWidgets('sign in with the demo code, admit a waiting guest', (tester) async {
      final store = MemoryKitStore();
      var admitted = false;
      final server = FakeServer({
        'POST /api/kit/host/login': (c) => c.body['code'] == 'demo' ? {'ok': true} : (401, {'error': 'host_auth', 'message': 'That host code is not right.'}),
        'GET /api/kit/host/overview': (c) => c.request.headers['X-Host-Code'] != 'demo'
            ? (401, {'error': 'host_auth', 'message': 'Sign in with the host code.'})
            : {
                'waiting': admitted ? <Object>[] : [{'booking': booking('b_1', 'waiting', name: 'Priya Nair'), 'session': session('s_1')}],
                'upcoming': [{'session': session('s_2', title: 'Afternoon call', status: 'live'), 'bookings': [booking('b_2', 'booked', name: 'Sam Okafor')]}],
                'events': <Object>[],
                'mode': 'demo',
              },
        'POST /api/kit/host/bookings/b_1/admit': (_) {
          admitted = true;
          return {'booking': booking('b_1', 'admitted')};
        },
      });
      final services = fakeServices(fakeKit(), server, store: store);
      services.server.value = ServerOnline(ServerConfig.fromJson(configAnswer()));
      await pumpScreen(tester, services, const HostScreen());
      await tester.pumpAndSettle();

      expect(find.text('Captain dashboard'), findsOneWidget);
      expect(find.text('Sign in'), findsOneWidget);
      await tester.tap(find.text('Sign in')); // the demo hint is filled in
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(await HostSession(store).code(), 'demo');
      expect(find.text('Sailors waiting'), findsOneWidget);
      expect(find.text('Priya Nair'), findsOneWidget);
      expect(find.text('Afternoon call'), findsOneWidget);
      expect(find.text('Live'), findsOneWidget);
      expect(find.text('Demo mode: sample data and 10-minute test meetings.'), findsOneWidget);

      await tester.tap(find.text('Let in'));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 300));
      expect(server.called('POST', '/api/kit/host/bookings/b_1/admit').single.request.headers['X-Host-Code'], 'demo');
      expect(find.text('Nobody is waiting.'), findsOneWidget);
    });

    testWidgets('Meeting settings: grouped toolbar, Config Settings, save', (tester) async {
      Map<String, dynamic>? saved;
      final settings = {
        'toolbar': ['microphone', 'camera', 'chat', 'hangup'],
        'ui': <String, dynamic>{},
        'config': {'prejoinPageEnabled': true, 'customResolution': '720'},
        'meetingOptions': ['ALLOW_GUEST'],
        'themeColors': true,
        'configSource': 'kit',
      };
      final catalog = readJson('test/fixtures/fake_catalog.json')['conference'] as Map<String, dynamic>;
      final server = FakeServer({
        'GET /api/kit/host/overview': (_) => {'waiting': <Object>[], 'upcoming': <Object>[], 'events': <Object>[], 'mode': 'demo'},
        'GET /api/kit/host/conference': (_) => {'settings': settings, ...catalog, 'mode': 'demo'},
        'POST /api/kit/host/conference': (c) {
          saved = c.body;
          return {'settings': {...settings, ...c.body}};
        },
      });
      final store = MemoryKitStore({'kit-host-code': 'demo'});
      final services = fakeServices(fakeKit(), server, store: store);
      services.server.value = ServerOnline(ServerConfig.fromJson(configAnswer()));
      await pumpScreen(tester, services, const HostScreen());
      await tester.pumpAndSettle();
      await tester.tap(find.text('Meeting settings'));
      await tester.pumpAndSettle();

      expect(find.text('Toolbar buttons'), findsOneWidget);
      expect(find.text('Audio and video'), findsOneWidget);
      expect(find.text('Other'), findsOneWidget); // the button no group names
      expect(find.text('Mystery'), findsOneWidget);
      await tester.tap(find.text('Raise hand'));
      await tester.pump();
      await tester.ensureVisible(find.text('Save meeting settings'));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Save meeting settings'));
      await tester.pumpAndSettle();
      expect(saved!['toolbar'], ['microphone', 'camera', 'chat', 'hangup', 'raisehand']);
      expect(saved!['configSource'], 'kit');
      expect(find.text('Saved. Meetings joined from now on use these settings.'), findsOneWidget);
    });
  });
}
