// Fills {noun}, {host}, {time} ... in kit texts, and formats times. The same rules as the web kit's lib/fill.ts.
import 'package:intl/intl.dart';

typedef Vars = Map<String, Object>;

final _placeholder = RegExp(r'\{(\w+)\}');

/// Replaces `{name}` with `vars[name]` (unknown names stay as they are) and capitalises the first letter.
String fillWith(String? text, Vars vars) {
  final out = (text ?? '').replaceAllMapped(_placeholder, (m) {
    final key = m.group(1)!;
    return vars.containsKey(key) ? vars[key].toString() : m.group(0)!;
  });
  if (out.isEmpty) return out;
  return out[0].toUpperCase() + out.substring(1);
}

/// "Wed 30 Dec, 10:00" in the phone's time zone (the web kit shows the same shape).
String formatTime(DateTime time) => DateFormat('EEE d MMM, HH:mm').format(time.toLocal());

/// "10:00" in the phone's time zone.
String formatClock(DateTime time) => DateFormat('HH:mm').format(time.toLocal());

/// Day chip labels: ("Wed", "30 Dec").
(String, String) formatDay(DateTime day) => (DateFormat('EEE').format(day), DateFormat('d MMM').format(day));

/// `YYYY-MM-DD` of a local date (the kit API's `date` parameter).
String ymd(DateTime d) =>
    '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// The next [count] weekdays from [from] (today included), as the web booking page offers them.
List<DateTime> nextWeekdays(int count, {DateTime? from}) {
  final out = <DateTime>[];
  var d = DateTime((from ?? DateTime.now()).year, (from ?? DateTime.now()).month, (from ?? DateTime.now()).day);
  while (out.length < count) {
    if (d.weekday != DateTime.saturday && d.weekday != DateTime.sunday) out.add(d);
    d = DateTime(d.year, d.month, d.day + 1);
  }
  return out;
}

/// The phone's time zone name for "Times in ..." (e.g. "IST" or "GMT+05:30").
String localZoneLabel([DateTime? at]) {
  final t = at ?? DateTime.now();
  final name = t.timeZoneName;
  if (name.isNotEmpty && !name.startsWith('+') && !name.startsWith('-')) return name;
  final offset = t.timeZoneOffset;
  final sign = offset.isNegative ? '-' : '+';
  final h = offset.inHours.abs().toString().padLeft(2, '0');
  final m = (offset.inMinutes.abs() % 60).toString().padLeft(2, '0');
  return 'GMT$sign$h:$m';
}

/// An amount in minor units as money: formatMoney(2500, 'USD') → "$25.00", formatMoney(1500, 'JPY') → "¥1,500".
String formatMoney(int amount, String currency) {
  final code = currency.trim().isEmpty ? 'USD' : currency.trim().toUpperCase();
  final f = NumberFormat.simpleCurrency(locale: 'en_US', name: code);
  final digits = f.decimalDigits ?? 2;
  var value = amount.toDouble();
  for (var i = 0; i < digits; i++) {
    value /= 10;
  }
  return f.format(value);
}
