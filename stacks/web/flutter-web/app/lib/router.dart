// The address bar is the route: /, /book, /visit/<id>/waiting?t=..., /visit/<id>?t=..., /host?tab=...,
// /host/session/<id>?observe=1. A small Navigator 2 router (no package needed): the browser's address, back and
// forward buttons, reloads and links all land on the same page, and the server answers every page address
// (src/pages.js).
import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

/// The ids the kit API hands out (bookings b_..., sessions s_...).
final validId = RegExp(r'^[A-Za-z0-9_-]+$');

class KitRouteParser extends RouteInformationParser<Uri> {
  @override
  Future<Uri> parseRouteInformation(RouteInformation routeInformation) => SynchronousFuture(routeInformation.uri);

  @override
  RouteInformation restoreRouteInformation(Uri configuration) => RouteInformation(uri: configuration);
}

class KitRouter extends RouterDelegate<Uri> with ChangeNotifier, PopNavigatorRouterDelegateMixin<Uri> {
  KitRouter({required this.builder, Uri? initial}) : _uri = initial ?? Uri(path: '/');

  /// The page for an address.
  final Widget Function(BuildContext context, Uri uri) builder;

  @override
  final GlobalKey<NavigatorState> navigatorKey = GlobalKey<NavigatorState>();

  Uri _uri;
  Uri get uri => _uri;

  @override
  Uri get currentConfiguration => _uri;

  @override
  Future<void> setNewRoutePath(Uri configuration) async {
    _uri = configuration;
    notifyListeners();
  }

  /// Open another page of the kit: go('/visit/b_1/waiting?t=...').
  void go(String location) {
    _uri = Uri.parse(location);
    notifyListeners();
  }

  @override
  Widget build(BuildContext context) => Navigator(
    key: navigatorKey,
    // One page per address path: the same page with another ?tab keeps its state.
    pages: [_InstantPage(key: ValueKey(_uri.path), child: builder(context, _uri))],
    onDidRemovePage: (_) {},
  );
}

/// Web pages switch at once, without a slide.
class _InstantPage extends Page<void> {
  const _InstantPage({super.key, required this.child});

  final Widget child;

  @override
  Route<void> createRoute(BuildContext context) => PageRouteBuilder<void>(
    settings: this,
    transitionDuration: Duration.zero,
    reverseTransitionDuration: Duration.zero,
    pageBuilder: (context, _, _) => child,
  );
}

extension KitNavigation on BuildContext {
  KitRouter get _router => Router.of(this).routerDelegate as KitRouter;

  /// Open a page of the kit (a new entry in the browser history).
  void go(String location) => _router.go(location);

  /// Change the address without a new history entry (the host dashboard's ?tab=).
  void replaceLocation(String location) => Router.neglect(this, () => _router.go(location));

  /// The current address.
  Uri get location => _router.uri;
}
