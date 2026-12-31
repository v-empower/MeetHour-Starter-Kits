import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:meethour_starter_kit/api/api_base.dart';
import 'package:meethour_starter_kit/kit/catalog.dart';
import 'package:meethour_starter_kit/kit/fill.dart';
import 'package:meethour_starter_kit/kit/kit.dart';
import 'package:meethour_starter_kit/widgets/feather.dart';

import 'support.dart';

void main() {
  group('fillWith', () {
    test('fills known words and capitalises the first letter', () {
      expect(fillWith('your {noun} with the {host}', {'noun': 'visit', 'host': 'clinician'}), 'Your visit with the clinician');
    });
    test('leaves unknown words as they are', () {
      expect(fillWith('{noun} at {time}', {'noun': 'class'}), 'Class at {time}');
    });
    test('numbers, empty and null texts', () {
      expect(fillWith('{count} seats left', {'count': 3}), '3 seats left');
      expect(fillWith('', {'a': 'b'}), '');
      expect(fillWith(null, {}), '');
    });
    test('Kit.fill uses the use case words', () {
      final kit = fakeKit();
      expect(kit.fill('Choose when to meet your {host}.'), 'Choose when to meet your captain.');
      expect(kit.fill('{nounPlural} for {guest}s'), 'Calls for sailors');
      expect(kit.fill('{noun} at {time}', {'time': '10:00'}), 'Call at 10:00');
    });
  });

  group('dates', () {
    test('the next weekdays skip Saturday and Sunday', () {
      final days = nextWeekdays(7, from: DateTime(2026, 12, 31)); // a Thursday
      expect(days.map(ymd), ['2026-12-31', '2027-01-01', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']);
    });
    test('formatTime has the web kit shape', () {
      final local = DateTime(2026, 12, 30, 9, 5);
      expect(formatTime(local), 'Wed 30 Dec, 09:05');
      expect(formatClock(local), '09:05');
      expect(formatDay(local), ('Wed', '30 Dec'));
    });
  });

  group('Kit.resolve', () {
    test('theme, use case and app name from kit.config.json', () {
      final kit = fakeKit(useCase: 'classroom');
      expect(kit.theme.key, 'harbor');
      expect(kit.useCase.key, 'classroom');
      expect(kit.flow, KitFlow.group);
      expect(kit.appName, 'Harbor');
      expect(kit.vars, {'noun': 'class', 'nounPlural': 'classes', 'host': 'captain', 'guest': 'sailor'});
    });
    test("the theme's default use case, and unknown keys fall back", () {
      expect(fakeKit().useCase.key, 'harbor-visits');
      final kit = Kit.resolve(fakeCatalog(), KitConfig.fromJson({'theme': 'nope', 'useCase': 'nope'}));
      expect(kit.theme.key, 'harbor'); // no clinic in the fake catalog: the first theme
      expect(kit.useCase.key, 'harbor-visits');
    });
    test('appName in kit.config.json wins', () {
      expect(fakeKit(extra: {'appName': 'Port Office'}).appName, 'Port Office');
    });
    test('"my-brand" kits: brand values over the corporate theme, texts kept where the brand has none', () {
      final kit = fakeKit(theme: 'my-brand', useCase: 'harbor-visits', extra: {
        'brand': {
          'name': 'Acme Care',
          'colors': {'primary': '#b91c1c'},
          'icon': 'heart',
          'texts': {'title': 'Acme video', 'text1': '', 'features': <Object>[]},
        },
      });
      expect(kit.theme.key, 'my-brand');
      expect(kit.appName, 'Acme Care');
      expect(kit.theme.colors.primary, '#b91c1c');
      expect(kit.theme.colors.dark, '#0f172a'); // corporate's
      expect(kit.theme.icon, 'heart');
      expect(kit.theme.texts.title, 'Acme video');
      expect(kit.theme.texts.text1, 'Meetings that work');
      expect(kit.theme.texts.features, hasLength(3));
    });
    test('the server theme and use case win once it answers', () {
      final catalog = readJson('test/fixtures/fake_catalog.json');
      final corporate = (catalog['themes'] as List).last as Map<String, dynamic>;
      final classroom = (catalog['useCases'] as Map)['classroom'] as Map<String, dynamic>;
      final kit = fakeKit().withServer({'theme': corporate, 'useCase': classroom, 'appName': 'Server Name'});
      expect(kit.theme.key, 'corporate');
      expect(kit.useCase.key, 'classroom');
      expect(kit.appName, 'Server Name');
      // Nothing usable from the server: the local kit stays.
      expect(fakeKit().withServer({'mode': 'demo'}).theme.key, 'harbor');
    });
    test('booking page and its title per flow', () {
      expect(fakeKit(useCase: 'harbor-visits').hasBooking, isTrue);
      expect(fakeKit(useCase: 'support').hasBooking, isTrue); // the queue
      expect(fakeKit(useCase: 'showcase').hasBooking, isFalse); // no book page: the CTA opens the host dashboard
      expect(fakeKit(useCase: 'harbor-visits').bookTitle, 'Book a harbor call');
    });
  });

  group('use case features (catalog 1.1)', () {
    test('payment, products, observer and white-label', () {
      expect(fakeKit(useCase: 'paid-calls').useCase.sellsBookings, isTrue);
      expect(fakeKit(useCase: 'paid-calls').useCase.payment!.price, 2500);
      expect(fakeKit(useCase: 'paid-calls').useCase.payment!.label, 'Seat');
      expect(fakeKit(useCase: 'harbor-shop').useCase.sellsProducts, isTrue);
      expect(fakeKit(useCase: 'harbor-shop').useCase.sellsBookings, isFalse);
      expect(fakeKit(useCase: 'harbor-review').useCase.observer, isTrue);
      expect(fakeKit(useCase: 'harbor-brand').useCase.whiteLabel, isTrue);
      final plain = fakeKit(useCase: 'harbor-visits').useCase;
      expect([plain.payment, plain.observer, plain.whiteLabel], [null, false, false]);
    });
    test('texts for pay, shop, observer and plan; defaults when the catalog has none (1.0)', () {
      final give = fakeKit(useCase: 'harbor-give').copy;
      expect(give.shop['buy'], 'Give');
      expect(give.shop['title'], 'Give');
      expect(fakeKit(useCase: 'paid-calls').fill(fakeKit(useCase: 'paid-calls').copy.pay['button'], {'amount': r'$25.00'}), r'Pay $25.00');
      final old = fakeKit(useCase: 'harbor-visits').copy; // no pay/shop/observer/plan texts in this fixture use case
      expect(old.pay['test'], 'Test payment: no money is taken.');
      expect(old.shop['buy'], 'Buy');
      expect(old.observer['button'], 'Observe silently');
      expect(old.plan['webinar'], 'Needs the Meet Hour Webinar plan in live mode');
      expect(old.demo['scheduled'], 'Scheduled on Meet Hour');
      expect(old.demo['booked'], startsWith('Demo mode: no Meet Hour account is connected'));
    });
    test('the real catalog: every use case reads, and the 1.1 features are where the contract puts them', () {
      final json = realCatalogJson();
      if (json == null) return markTestSkipped('No catalog: run node scripts/create-kit.mjs --in-place');
      final u = Catalog.fromJson(json).useCases;
      expect(u, hasLength(18));
      expect([for (final e in u.entries) if (e.value.sellsBookings) e.key]..sort(), ['marketplace', 'paid-sessions']);
      expect([for (final e in u.entries) if (e.value.sellsProducts) e.key]..sort(), ['fundraising', 'live-shopping']);
      expect([for (final e in u.entries) if (e.value.observer) e.key], ['quality-review']);
      expect([for (final e in u.entries) if (e.value.whiteLabel) e.key], ['white-label']);
      expect(u['fundraising']!.copy.shop['buy'], 'Give');
      for (final uc in u.values) {
        expect(uc.copy.pay['button'], contains('{amount}'), reason: uc.key);
      }
    });
  });

  group('kit API address', () {
    KitConfig config(Map<String, dynamic> j) => KitConfig.fromJson(j);
    test('simulator defaults on the web stack port', () {
      expect(resolveApiBase(config({}), platform: TargetPlatform.iOS, dartDefine: ''), 'http://localhost:3000');
      expect(resolveApiBase(config({}), platform: TargetPlatform.android, dartDefine: ''), 'http://10.0.2.2:3000');
      expect(resolveApiBase(config({'stacks': {'web': 'laravel'}}), platform: TargetPlatform.android, dartDefine: ''), 'http://10.0.2.2:8000');
      expect(resolveApiBase(config({'stacks': {'web': 'angular'}, 'apiPort': 4200}), platform: TargetPlatform.iOS, dartDefine: ''), 'http://localhost:4200');
      expect(resolveApiBase(config({'apiPort': 8080}), platform: TargetPlatform.android, dartDefine: ''), 'http://10.0.2.2:8080');
    });
    test('kit.config.json apiUrl, then --dart-define KIT_API_URL', () {
      expect(resolveApiBase(config({'apiUrl': 'https://kit.example.com/'}), platform: TargetPlatform.iOS, dartDefine: ''), 'https://kit.example.com');
      expect(resolveApiBase(config({'apiUrl': '  '}), platform: TargetPlatform.iOS, dartDefine: ''), 'http://localhost:3000');
      expect(resolveApiBase(config({'apiUrl': 'https://a.example'}), platform: TargetPlatform.iOS, dartDefine: 'http://192.168.1.20:3000'), 'http://192.168.1.20:3000');
    });
  });

  group('Feather icons', () {
    test('unknown names fall back to a circle', () {
      expect(featherIcon('no-such-icon'), featherIcon('circle'));
      expect(isFeatherIcon('book-open'), isTrue);
    });
    test('every icon the catalog names exists', () {
      final json = realCatalogJson();
      if (json == null) return markTestSkipped('No catalog: run node scripts/create-kit.mjs --in-place');
      final missing = <String>{};
      for (final t in Catalog.fromJson(json).themes) {
        for (final name in [t.icon, ...t.featureIcons, ...t.videoFeatureIcons]) {
          if (!isFeatherIcon(name)) missing.add('${t.key}: $name');
        }
      }
      expect(missing, isEmpty);
    });
  });
}
