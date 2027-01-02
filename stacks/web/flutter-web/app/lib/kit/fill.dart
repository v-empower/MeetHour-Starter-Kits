// Fills {noun}, {host}, {time} ... in kit texts and starts them with a capital letter (the server's src/fill.js and the
// other kits do the same), and the dates the booking page offers.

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

/// `YYYY-MM-DD` of a local date (the kit API's `date` parameter).
String ymd(DateTime d) => '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';

/// The next [count] weekdays from today (today included), as the booking page offers them.
List<DateTime> nextWeekdays(int count, {DateTime? from}) {
  final start = from ?? DateTime.now();
  final out = <DateTime>[];
  var d = DateTime(start.year, start.month, start.day);
  while (out.length < count) {
    if (d.weekday != DateTime.saturday && d.weekday != DateTime.sunday) out.add(d);
    d = DateTime(d.year, d.month, d.day + 1);
  }
  return out;
}
