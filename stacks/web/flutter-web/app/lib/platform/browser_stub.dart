// browser.dart off the browser (flutter test on the Dart VM): an in-memory localStorage, a fixed address, and the same
// formats as the browser's Intl for UTC and en-US.
final Map<String, String> settings = {};

/// Pages the app left for (Stripe Checkout), for tests.
final List<String> visited = [];

String pageUrl = 'http://kit.test/';

String? readSetting(String key) => settings[key];

void writeSetting(String key, String? value) => value == null ? settings.remove(key) : settings[key] = value;

String currentUrl() => pageUrl;

void goToUrl(String url) => visited.add(url);

void pageReady() {}

void setScheme(String? scheme) {}

const _days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const _months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
String _two(int v) => v.toString().padLeft(2, '0');

String formatWhen(DateTime t, String timeZone) {
  final u = t.toUtc();
  return '${_days[u.weekday - 1]} ${u.day} ${_months[u.month - 1]}, ${_two(u.hour)}:${_two(u.minute)}';
}

String formatClock(DateTime t, String timeZone) => '${_two(t.toUtc().hour)}:${_two(t.toUtc().minute)}';

String formatLocalClock(DateTime t) => '${_two(t.hour)}:${_two(t.minute)}';

(String, String) formatDay(DateTime day) => (_days[day.weekday - 1], '${day.day} ${_months[day.month - 1]}');

String formatMoney(int amount, String currency) {
  final code = currency.trim().isEmpty ? 'USD' : currency.trim().toUpperCase();
  final symbol = const {'USD': r'$', 'EUR': '€', 'GBP': '£', 'INR': '₹'}[code];
  final whole = (amount ~/ 100).toString().replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',');
  final value = '$whole.${_two(amount % 100)}';
  return symbol == null ? '$code $value' : '$symbol$value';
}
