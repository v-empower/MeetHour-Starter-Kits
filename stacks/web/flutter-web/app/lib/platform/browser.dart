// What the pages need from the browser: localStorage, the address bar, leaving for Stripe Checkout, the loading screen,
// and times and money formatted by the browser's Intl (in the kit's time zone, the same as the other web kits).
// browser_web.dart in the browser; browser_stub.dart in tests (flutter test runs on the Dart VM).
export 'browser_stub.dart' if (dart.library.js_interop) 'browser_web.dart';
