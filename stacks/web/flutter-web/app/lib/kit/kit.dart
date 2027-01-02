// The kit as the server resolved it (GET /api/kit/config): theme, use case, app name, mode, payments, time zone, and
// the use case's texts filled with its words ({noun}, {host} ...).
import '../api/models.dart';
import 'catalog.dart';
import 'fill.dart';

class Kit {
  const Kit(this.config);

  final ServerConfig config;

  KitTheme get theme => config.theme;
  UseCase get useCase => config.useCase;
  UseCaseCopy get copy => useCase.copy;
  KitFlow get flow => useCase.flow;
  String get appName => config.appName;
  bool get isDemo => config.isDemo;
  String get timezone => config.timezone;
  PaymentsConfig? get payments => config.payments;

  /// The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}.
  Vars get vars => {
    'noun': useCase.session.noun,
    'nounPlural': useCase.session.nounPlural,
    'host': useCase.hostLabel.toLowerCase(),
    'guest': useCase.guestLabel.toLowerCase(),
  };

  /// Fill {noun}, {host}, {guest} ... in a text.
  String fill(String? text, [Vars extra = const {}]) => fillWith(text, {...vars, ...extra});

  /// Guests book (or queue) on /book; otherwise the call to action opens the host dashboard.
  bool get hasBooking => useCase.pages.contains('book') || flow == KitFlow.queue;

  /// Where the home page's call to action goes.
  String get ctaPath => hasBooking ? '/book' : '/host';

  /// The booking page's heading ("Book a video visit", or the queue's call to action).
  String get bookTitle => fill(flow == KitFlow.queue ? copy.cta : copy.book['title']);

  /// Use cases that sell products (live shopping) or take gifts (fundraising).
  bool get sells => payments?.sellsProducts ?? false;

  /// The shop's icon: a heart for gifts, a bag for products.
  String get shopIcon => useCase.key == 'fundraising' ? 'heart' : 'shopping-bag';
}
