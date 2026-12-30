// The app: theme tokens for light and dark (following the phone), and the three places of the web kit's header:
// Home, the booking page (when guests book in this use case) and the host dashboard.
import 'package:material_ui/material_ui.dart';

import 'app_state.dart';
import 'kit/catalog.dart';
import 'kit/kit.dart';
import 'screens/book_screen.dart';
import 'screens/home_screen.dart';
import 'screens/host_screen.dart';
import 'theme.dart';
import 'widgets/common.dart';
import 'widgets/feather.dart';

class KitApp extends StatefulWidget {
  const KitApp({super.key, required this.services, this.themeMode = ThemeMode.system});

  final KitServices services;
  final ThemeMode themeMode;

  @override
  State<KitApp> createState() => _KitAppState();
}

class _KitAppState extends State<KitApp> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    if (widget.services.server.value is ServerChecking) widget.services.connect();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  // Back in the app with no kit server: try again (the web app may have been started meanwhile).
  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed && widget.services.server.value is ServerOffline) widget.services.connect();
  }

  @override
  Widget build(BuildContext context) {
    final services = widget.services;
    return ListenableBuilder(
      listenable: Listenable.merge([services.kit, services.server]),
      builder: (context, _) {
        final kit = services.kit.value;
        final tokens = tokensFor(kit.theme.colors);
        return KitScope(
          services: services,
          kit: kit,
          server: services.server.value,
          child: MaterialApp(
            title: kit.appName,
            debugShowCheckedModeBanner: false,
            theme: buildTheme(tokens.light, Brightness.light),
            darkTheme: buildTheme(tokens.dark, Brightness.dark),
            themeMode: widget.themeMode,
            home: const KitHome(),
          ),
        );
      },
    );
  }
}

enum KitTab { home, book, host }

class KitHome extends StatefulWidget {
  const KitHome({super.key});

  @override
  State<KitHome> createState() => _KitHomeState();
}

class _KitHomeState extends State<KitHome> {
  KitTab _tab = KitTab.home;

  List<KitTab> _tabs(Kit kit) => [KitTab.home, if (kit.hasBooking) KitTab.book, KitTab.host];

  void _select(KitTab tab) => setState(() => _tab = tab);

  @override
  Widget build(BuildContext context) {
    final kit = context.kit;
    final tabs = _tabs(kit);
    final tab = tabs.contains(_tab) ? _tab : KitTab.home;
    final index = tabs.indexOf(tab);
    return Scaffold(
      appBar: AppBar(title: const BrandTitle(), centerTitle: false),
      body: IndexedStack(
        index: index,
        children: [
          for (final t in tabs)
            // Tabs keep their state, but only the shown one animates.
            TickerMode(
              enabled: t == tab,
              child: switch (t) {
                KitTab.home => HomeScreen(onCta: () => _select(kit.hasBooking ? KitTab.book : KitTab.host)),
                KitTab.book => const BookScreen(),
                KitTab.host => const HostScreen(),
              },
            ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: index,
        onDestinationSelected: (i) => _select(tabs[i]),
        labelBehavior: NavigationDestinationLabelBehavior.alwaysShow,
        destinations: [
          for (final t in tabs)
            switch (t) {
              KitTab.home => const NavigationDestination(icon: FeatherIcon('home'), label: 'Home'),
              KitTab.book => NavigationDestination(
                  icon: const FeatherIcon('calendar'),
                  label: kit.bookTitle.length <= 12 ? kit.bookTitle : (kit.flow == KitFlow.queue ? 'Join' : 'Book'),
                  tooltip: kit.bookTitle,
                ),
              KitTab.host => NavigationDestination(icon: const FeatherIcon('user-check'), label: kit.useCase.hostLabel),
            },
        ],
      ),
    );
  }
}
