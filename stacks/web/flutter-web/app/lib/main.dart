// Meet Hour starter kit: the web pages (Flutter Web). The kit's server (server.js) serves this app's build for every
// page address and the kit API on the same origin; the app reads the kit from GET /api/kit/config and shows the page
// of the address bar.
import 'package:flutter/semantics.dart';
import 'package:flutter_web_plugins/url_strategy.dart';
import 'package:material_ui/material_ui.dart';

import 'api/kit_api.dart';
import 'app.dart';

void main() {
  // Real addresses (/book, /host, /visit/<id>/waiting), not #/book.
  usePathUrlStrategy();
  WidgetsFlutterBinding.ensureInitialized();
  // The page's text, headings, links and buttons in the DOM for screen readers (and page checks), from the start.
  SemanticsBinding.instance.ensureSemantics();
  runApp(KitWebApp(api: KitApi(Uri.base.origin)));
}
