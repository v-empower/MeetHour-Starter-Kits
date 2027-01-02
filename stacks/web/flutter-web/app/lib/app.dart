// The app: reads the kit from GET /api/kit/config (theme, use case, texts, mode, payments), then shows the page of the
// address bar in the kit's colours, light or dark (the browser's setting, or the header switch's choice, kept in
// localStorage 'kit-scheme' like the other web kits).
import 'package:material_ui/material_ui.dart';

import 'api/kit_api.dart';
import 'kit/kit.dart';
import 'pages/book.dart';
import 'pages/home.dart';
import 'pages/host.dart';
import 'pages/host_session.dart';
import 'pages/not_found.dart';
import 'pages/visit.dart';
import 'pages/waiting.dart';
import 'platform/browser.dart' as browser;
import 'router.dart';
import 'theme.dart';
import 'widgets/frame.dart';
import 'widgets/ui.dart';

/// What every page reads: the kit API, the kit, and the light / dark switch.
class KitScope extends InheritedWidget {
  const KitScope({super.key, required this.api, required this.kit, required this.dark, required this.toggleScheme, required super.child});

  final KitApi api;
  final Kit kit;

  /// The page is dark now (the switch's choice, else the browser's setting).
  final bool dark;
  final VoidCallback toggleScheme;

  static KitScope of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<KitScope>()!;

  @override
  bool updateShouldNotify(KitScope old) => old.kit != kit || old.dark != dark || old.api != api;
}

extension KitContext on BuildContext {
  Kit get kit => KitScope.of(this).kit;
  KitApi get api => KitScope.of(this).api;
}

/// The page of an address, inside the header and footer.
Widget pageFor(Uri uri) {
  final parts = uri.pathSegments.where((p) => p.isNotEmpty).toList();
  final q = uri.queryParameters;
  final id = parts.length > 1 && validId.hasMatch(parts[1]) ? parts[1] : null;
  final (String title, Widget page) = switch (parts) {
    [] => ('', HomePage(section: uri.fragment)),
    ['book'] => ('Book', const BookPage()),
    ['visit', _, 'waiting'] when id != null => ('Waiting room', WaitingPage(id: id, token: q['t'])),
    ['visit', _] when id != null => ('Video call', VisitPage(id: id, token: q['t'])),
    ['host'] => ('Host dashboard', HostPage(tab: q['tab'])),
    ['host', 'session', final s] when validId.hasMatch(s) => ('Host', HostSessionPage(id: s, observe: q['observe'] == '1')),
    _ => ('Not found', const NotFoundPage()),
  };
  return KitFrame(title: title, child: page);
}

class KitWebApp extends StatefulWidget {
  const KitWebApp({super.key, required this.api, this.initial});

  final KitApi api;

  /// The first address (tests); in the browser it comes from the address bar.
  final Uri? initial;

  @override
  State<KitWebApp> createState() => _KitWebAppState();
}

class _KitWebAppState extends State<KitWebApp> {
  late final KitRouter _router = KitRouter(builder: (context, uri) => pageFor(uri), initial: widget.initial);
  final _parser = KitRouteParser();

  /// In the browser the address bar gives the first route; tests give [KitWebApp.initial].
  late final PlatformRouteInformationProvider? _provider = widget.initial == null
      ? null
      : PlatformRouteInformationProvider(initialRouteInformation: RouteInformation(uri: widget.initial!));
  Kit? _kit;
  Object? _error;

  /// light | dark | null (the browser's setting).
  String? _scheme;

  @override
  void initState() {
    super.initState();
    final saved = browser.readSetting('kit-scheme');
    _scheme = saved == 'light' || saved == 'dark' ? saved : null;
    _load();
  }

  Future<void> _load() async {
    setState(() => _error = null);
    try {
      final config = await widget.api.config();
      if (mounted) setState(() => _kit = Kit(config));
    } catch (e) {
      if (mounted) setState(() => _error = e);
    }
    WidgetsBinding.instance.addPostFrameCallback((_) => browser.pageReady());
  }

  void _toggle(bool darkNow) {
    setState(() => _scheme = darkNow ? 'light' : 'dark');
    browser.writeSetting('kit-scheme', _scheme);
    browser.setScheme(_scheme);
  }

  @override
  Widget build(BuildContext context) {
    final kit = _kit;
    if (kit == null) {
      // Before the kit is known the server's loading screen stays up. No MaterialApp here: its navigator would take over
      // the address bar before the kit's router reads it. If the kit API cannot be read, say so.
      return Directionality(
        textDirection: TextDirection.ltr,
        child: ColoredBox(
          color: const Color(0xFFFFFFFF),
          child: _error == null
              ? const SizedBox.expand()
              : Center(
                  child: Padding(
                    padding: const EdgeInsets.all(24),
                    child: DefaultTextStyle(
                      style: const TextStyle(fontSize: 16, height: 1.55, color: Color(0xFF0F172A)),
                      textAlign: TextAlign.center,
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text('The kit API could not be read: $_error'),
                          const SizedBox(height: 16),
                          GestureDetector(
                            onTap: _load,
                            child: const Text(
                              'Try again',
                              style: TextStyle(fontWeight: FontWeight.w600, decoration: TextDecoration.underline),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
        ),
      );
    }
    final tokens = tokensFor(kit.theme.colors);
    final mode = switch (_scheme) {
      'light' => ThemeMode.light,
      'dark' => ThemeMode.dark,
      _ => ThemeMode.system,
    };
    return MaterialApp.router(
      title: kit.appName,
      // Light / dark switches at once, as a web page does.
      themeAnimationDuration: Duration.zero,
      debugShowCheckedModeBanner: false,
      theme: buildTheme(tokens.light, Brightness.light),
      darkTheme: buildTheme(tokens.dark, Brightness.dark),
      themeMode: mode,
      routerDelegate: _router,
      routeInformationParser: _parser,
      routeInformationProvider: _provider,
      builder: (context, child) {
        final dark = Theme.of(context).brightness == Brightness.dark;
        return KitScope(api: widget.api, kit: kit, dark: dark, toggleScheme: () => _toggle(dark), child: child ?? const SizedBox());
      },
    );
  }
}

/// The pages' muted "Loading…" line.
class Loading extends StatelessWidget {
  const Loading({super.key, this.text = 'Loading…'});

  final String text;

  @override
  Widget build(BuildContext context) => Text(text, style: KitText.muted(context));
}
