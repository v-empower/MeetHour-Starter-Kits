// The browser side of browser.dart (package:web and dart:js_interop).
import 'dart:js_interop';

import 'package:web/web.dart' as web;

String? readSetting(String key) {
  try {
    return web.window.localStorage.getItem(key);
  } catch (_) {
    return null; // private mode
  }
}

void writeSetting(String key, String? value) {
  try {
    if (value == null) {
      web.window.localStorage.removeItem(key);
    } else {
      web.window.localStorage.setItem(key, value);
    }
  } catch (_) {
    // private mode
  }
}

/// The page's full address (Stripe Checkout comes back to it).
String currentUrl() => web.window.location.href;

/// Leave the app for another page (Stripe Checkout).
void goToUrl(String url) => web.window.location.assign(url);

/// The app has drawn its first frame: remove the server's loading screen.
void pageReady() => web.document.getElementById('kit-boot')?.remove();

/// Keep the page's own light / dark rules (kit.css behind the app) in step with the switch.
void setScheme(String? scheme) {
  final root = web.document.documentElement;
  if (root == null) return;
  if (scheme == null) {
    root.removeAttribute('data-scheme');
  } else {
    root.setAttribute('data-scheme', scheme);
  }
}

@JS('Intl.DateTimeFormat')
extension type _DateTimeFormat._(JSObject _) implements JSObject {
  external factory _DateTimeFormat(JSAny locales, JSObject options);
  external String format(_JsDate date);
}

@JS('Intl.NumberFormat')
extension type _NumberFormat._(JSObject _) implements JSObject {
  external factory _NumberFormat(JSAny locales, JSObject options);
  external String format(num value);
}

@JS('Date')
extension type _JsDate._(JSObject _) implements JSObject {
  external factory _JsDate(num millis);
}

/// [locale] null: the browser's own locale (an empty list of locales).
String _format(DateTime t, String? locale, Map<String, String> options) {
  final JSAny locales = locale == null ? <JSAny>[].toJS : locale.toJS;
  try {
    return _DateTimeFormat(locales, options.jsify() as JSObject).format(_JsDate(t.millisecondsSinceEpoch));
  } catch (_) {
    final o = Map.of(options)..remove('timeZone'); // an unknown time zone: the browser's own
    return _DateTimeFormat(locales, o.jsify() as JSObject).format(_JsDate(t.millisecondsSinceEpoch));
  }
}

/// "Wed 30 Dec, 10:00" in [timeZone] (the web kits' formatTime).
String formatWhen(DateTime t, String timeZone) =>
    _format(t, 'en-GB', {'timeZone': timeZone, 'weekday': 'short', 'day': 'numeric', 'month': 'short', 'hour': '2-digit', 'minute': '2-digit'});

/// "10:00" in [timeZone], the browser's way (slot buttons).
String formatClock(DateTime t, String timeZone) => _format(t, null, {'timeZone': timeZone, 'hour': '2-digit', 'minute': '2-digit'});

/// "10:00" in the browser's own time zone (when a demo meeting ends).
String formatLocalClock(DateTime t) => _format(t, null, {'hour': '2-digit', 'minute': '2-digit'});

/// Day buttons: ("Wed", "30 Dec") for a local date.
(String, String) formatDay(DateTime day) => (_format(day, null, {'weekday': 'short'}), _format(day, null, {'day': 'numeric', 'month': 'short'}));

/// An amount in minor units as money: formatMoney(2500, 'USD') → "$25.00".
String formatMoney(int amount, String currency) {
  final code = currency.trim().isEmpty ? 'USD' : currency.trim().toUpperCase();
  try {
    return _NumberFormat('en-US'.toJS, {'style': 'currency', 'currency': code}.jsify() as JSObject).format(amount / 100);
  } catch (_) {
    return '${(amount / 100).toStringAsFixed(2)} $code';
  }
}
