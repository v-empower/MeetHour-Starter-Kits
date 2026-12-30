// Kit configuration: which theme and use case this app is (kit.config.json), read from kit/catalog.json. The same rules
// as the web kit's lib/kit.ts. When the kit server answers, its theme and use case win (KIT_THEME / KIT_USE_CASE on the
// server), so the app always books the way the backend expects.
import 'dart:convert';

import 'package:flutter/services.dart';

import 'catalog.dart';
import 'fill.dart';

/// kit.config.json, written by the kit generator (and the Meet Hour portal's download).
class KitConfig {
  const KitConfig({this.theme, this.useCase, this.appName, this.apiUrl, this.apiPort, this.webStack, this.brand, this.raw = const {}});

  final String? theme;
  final String? useCase;
  final String? appName;

  /// The kit server for phones (your computer's address, or your deployed web app). Empty: localhost on the iOS
  /// Simulator, 10.0.2.2 on the Android emulator.
  final String? apiUrl;

  /// The web stack's port, written by the kit generator (used when apiUrl is empty).
  final int? apiPort;

  /// The kit's web stack (`nextjs` serves on port 3000, `laravel` on 8000).
  final String? webStack;
  final Map<String, dynamic>? brand;
  final Map<String, dynamic> raw;

  factory KitConfig.fromJson(Map<String, dynamic> j) {
    String? str(Object? v) => v is String && v.trim().isNotEmpty ? v.trim() : null;
    final stacks = j['stacks'] is Map ? (j['stacks'] as Map) : const {};
    return KitConfig(
      theme: str(j['theme']),
      useCase: str(j['useCase']),
      appName: str(j['appName']),
      apiUrl: str(j['apiUrl']) ?? str(j['KIT_API_URL']),
      apiPort: j['apiPort'] is int && (j['apiPort'] as int) > 0 ? j['apiPort'] as int : null,
      webStack: str(stacks['web']),
      brand: j['brand'] is Map ? Map<String, dynamic>.from(j['brand'] as Map) : null,
      raw: j,
    );
  }
}

/// The resolved kit: theme, use case and app name, and the texts filled with the use case's words.
class Kit {
  Kit._({required this.catalog, required this.config, required this.theme, required this.useCase, required this.appName});

  final Catalog catalog;
  final KitConfig config;
  final KitTheme theme;
  final UseCase useCase;
  final String appName;

  /// Port of the web kit's theme(), useCase() and appName().
  factory Kit.resolve(Catalog catalog, KitConfig config) {
    final theme = _resolveTheme(catalog, config);
    final useCase = catalog.useCases[config.useCase ?? theme.defaultUseCase ?? 'telehealth'] ??
        catalog.useCases['telehealth'] ??
        catalog.useCases.values.first;
    final brand = config.brand;
    final brandName = config.theme == 'my-brand' && brand != null ? brand['name']?.toString() : null;
    final name = config.appName ?? ((brandName?.isNotEmpty ?? false) ? brandName! : theme.name);
    return Kit._(catalog: catalog, config: config, theme: theme, useCase: useCase, appName: name);
  }

  static KitTheme _resolveTheme(Catalog catalog, KitConfig config) {
    final key = config.theme ?? 'clinic';
    if (key == 'my-brand' && config.brand != null) {
      final base = catalog.theme('corporate') ?? catalog.themes.first;
      return base.withBrand(config.brand!);
    }
    return catalog.theme(key) ?? catalog.theme('clinic') ?? catalog.themes.first;
  }

  /// Reads kit/catalog.json and kit.config.json from the app's assets.
  static Future<Kit> load(AssetBundle bundle) async {
    final catalog = Catalog.fromJson(jsonDecode(await bundle.loadString('kit/catalog.json')) as Map<String, dynamic>);
    final config = KitConfig.fromJson(jsonDecode(await bundle.loadString('kit.config.json')) as Map<String, dynamic>);
    return Kit.resolve(catalog, config);
  }

  /// The kit server's own theme, use case and app name (GET /api/kit/config), over the local files.
  Kit withServer(Map<String, dynamic> serverConfig) {
    final t = serverConfig['theme'];
    final u = serverConfig['useCase'];
    final serverTheme = t is Map && t['texts'] is Map ? KitTheme.fromJson(Map<String, dynamic>.from(t)) : theme;
    final serverUseCase = u is Map && u['copy'] is Map ? UseCase.fromJson(Map<String, dynamic>.from(u)) : useCase;
    final name = serverConfig['appName'] is String && (serverConfig['appName'] as String).isNotEmpty
        ? serverConfig['appName'] as String
        : appName;
    return Kit._(catalog: catalog, config: config, theme: serverTheme, useCase: serverUseCase, appName: name);
  }

  KitFlow get flow => useCase.flow;
  UseCaseCopy get copy => useCase.copy;

  /// The words texts are filled with: {noun}, {nounPlural}, {host}, {guest}.
  Vars get vars => {
        'noun': useCase.session.noun,
        'nounPlural': useCase.session.nounPlural,
        'host': useCase.hostLabel.toLowerCase(),
        'guest': useCase.guestLabel.toLowerCase(),
      };

  /// Fill {noun}, {host}, {guest} ... in a text.
  String fill(String? text, [Vars extra = const {}]) => fillWith(text, {...vars, ...extra});

  /// Guests book (or queue) in this app; otherwise the call to action opens the host screen, as on the web.
  bool get hasBooking => useCase.pages.contains('book') || flow == KitFlow.queue;

  /// The booking page's title ("Book a video visit", or the queue's call to action).
  String get bookTitle => fill(flow == KitFlow.queue ? copy.cta : copy.book['title']);
}
