// The kit catalog (kit/catalog.json, written by the kit generator): the 22 Meet Hour dashboard themes, the use cases
// with their texts, and the Conference UI / Config Settings options. The same file the web kit reads.

typedef Pair = (String, String);

String _s(Object? v, [String fallback = '']) => v == null ? fallback : v.toString();

List<String> _strings(Object? v) => v is List ? v.map((e) => e.toString()).toList() : const [];

Map<String, dynamic> _map(Object? v) => v is Map ? v.map((k, val) => MapEntry(k.toString(), val)) : <String, dynamic>{};

List<Pair> _pairs(Object? v) {
  if (v is! List) return const [];
  return [
    for (final p in v)
      if (p is List && p.length >= 2) (p[0].toString(), p[1].toString()),
  ];
}

/// The dashboard theme palette.
class ThemeColors {
  const ThemeColors({
    required this.primary,
    required this.primaryHover,
    required this.dark,
    required this.accent,
    this.onPrimary = '#ffffff',
  });

  final String primary;
  final String primaryHover;
  final String dark;
  final String accent;
  final String onPrimary;

  factory ThemeColors.fromJson(Map<String, dynamic> j, [ThemeColors? base]) => ThemeColors(
        primary: _s(j['primary'], base?.primary ?? '#0f766e'),
        primaryHover: _s(j['primary_hover'], base?.primaryHover ?? _s(j['primary'], '#0d9488')),
        dark: _s(j['dark'], base?.dark ?? '#0f172a'),
        accent: _s(j['accent'], base?.accent ?? '#f59e0b'),
        onPrimary: _s(j['on_primary'], base?.onPrimary ?? '#ffffff'),
      );
}

/// The theme's page texts (the same as the dashboard theme's landing page).
class ThemeTexts {
  const ThemeTexts({
    required this.title,
    required this.text1,
    required this.text2,
    required this.featuresTitle,
    required this.featuresText,
    required this.videoTitle,
    required this.videoText,
    required this.features,
    required this.videoFeatures,
  });

  final String title;
  final String text1;
  final String text2;
  final String featuresTitle;
  final String featuresText;
  final String videoTitle;
  final String videoText;
  final List<Pair> features;
  final List<Pair> videoFeatures;

  factory ThemeTexts.fromJson(Map<String, dynamic> j, [ThemeTexts? base]) {
    // Empty values keep the base theme's text (a "My brand" kit fills in only what it changes).
    String pick(String key, String? fallback) {
      final v = _s(j[key]);
      return v.isNotEmpty ? v : (fallback ?? '');
    }

    List<Pair> pickPairs(String key, List<Pair>? fallback) {
      final v = _pairs(j[key]);
      return v.isNotEmpty ? v : (fallback ?? const []);
    }

    return ThemeTexts(
      title: pick('title', base?.title),
      text1: pick('text1', base?.text1),
      text2: pick('text2', base?.text2),
      featuresTitle: pick('features_title', base?.featuresTitle),
      featuresText: pick('features_text', base?.featuresText),
      videoTitle: pick('video_title', base?.videoTitle),
      videoText: pick('video_text', base?.videoText),
      features: pickPairs('features', base?.features),
      videoFeatures: pickPairs('videofeatures', base?.videoFeatures),
    );
  }
}

/// One of the 22 dashboard themes (or the customer's own brand).
class KitTheme {
  const KitTheme({
    required this.key,
    required this.name,
    required this.summary,
    required this.tagline,
    required this.icon,
    required this.colors,
    required this.photo,
    required this.texts,
    required this.featureIcons,
    required this.videoFeatureIcons,
    this.group,
    this.defaultUseCase,
    this.logo,
  });

  final String key;
  final String name;
  final String? group;
  final String summary;
  final String tagline;
  final String icon;
  final ThemeColors colors;

  /// Path of the banner photo on the kit's web server, e.g. `themes/clinic.jpg` (or an absolute URL).
  final String photo;
  final String? defaultUseCase;
  final String? logo;
  final ThemeTexts texts;
  final List<String> featureIcons;
  final List<String> videoFeatureIcons;

  factory KitTheme.fromJson(Map<String, dynamic> j) => KitTheme(
        key: _s(j['key']),
        name: _s(j['name']),
        group: j['group']?.toString(),
        summary: _s(j['summary']),
        tagline: _s(j['tagline']),
        icon: _s(j['icon'], 'video'),
        colors: ThemeColors.fromJson(_map(j['colors'])),
        photo: _s(j['photo']),
        defaultUseCase: j['defaultUseCase']?.toString(),
        logo: (j['logo']?.toString().isNotEmpty ?? false) ? j['logo'].toString() : null,
        texts: ThemeTexts.fromJson(_map(j['texts'])),
        featureIcons: _strings(j['featureIcons']),
        videoFeatureIcons: _strings(j['videoFeatureIcons']),
      );

  /// A "My brand" kit: the brand's values over a base theme, keeping the base's texts where the brand has none.
  KitTheme withBrand(Map<String, dynamic> brand) {
    String pick(String k, String fallback) {
      final v = _s(brand[k]);
      return v.isNotEmpty ? v : fallback;
    }

    final icons = _strings(brand['featureIcons']);
    final videoIcons = _strings(brand['videoFeatureIcons']);
    return KitTheme(
      key: 'my-brand',
      name: pick('name', name),
      group: group,
      summary: pick('summary', summary),
      tagline: pick('tagline', tagline),
      icon: pick('icon', icon),
      colors: brand['colors'] is Map ? ThemeColors.fromJson(_map(brand['colors']), colors) : colors,
      photo: pick('photo', photo),
      defaultUseCase: brand['defaultUseCase']?.toString() ?? defaultUseCase,
      logo: (brand['logo']?.toString().isNotEmpty ?? false) ? brand['logo'].toString() : logo,
      texts: brand['texts'] is Map ? ThemeTexts.fromJson(_map(brand['texts']), texts) : texts,
      featureIcons: icons.isNotEmpty ? icons : featureIcons,
      videoFeatureIcons: videoIcons.isNotEmpty ? videoIcons : videoFeatureIcons,
    );
  }
}

/// How guests reach a meeting.
enum KitFlow {
  /// Free times; each booking makes its own session (telehealth, booking ...).
  oneToOne('one_to_one'),

  /// No booking: guests join a queue and wait to be let in (support).
  queue('queue'),

  /// A timetable of sessions with seats (classes).
  group('group'),

  /// Webinars people register for.
  webinar('webinar');

  const KitFlow(this.value);
  final String value;

  static KitFlow parse(Object? v) => KitFlow.values.firstWhere((f) => f.value == v, orElse: () => KitFlow.oneToOne);
}

/// The use case's texts for every page.
class UseCaseCopy {
  const UseCaseCopy({
    required this.cta,
    required this.steps,
    required this.book,
    required this.waiting,
    required this.tips,
    required this.visit,
    required this.host,
  });

  final String cta;
  final List<Pair> steps;
  final Map<String, String> book;
  final Map<String, String> waiting;
  final List<String> tips;
  final Map<String, String> visit;
  final Map<String, String> host;

  static Map<String, String> _texts(Object? v) {
    final out = <String, String>{};
    _map(v).forEach((k, val) {
      if (val is String) out[k] = val;
    });
    return out;
  }

  factory UseCaseCopy.fromJson(Map<String, dynamic> j) => UseCaseCopy(
        cta: _s(j['cta']),
        steps: _pairs(j['steps']),
        book: _texts(j['book']),
        waiting: _texts(j['waiting']),
        tips: _strings(_map(j['waiting'])['tips']),
        visit: _texts(j['visit']),
        host: _texts(j['host']),
      );
}

/// What one meeting is called and its default size.
class SessionInfo {
  const SessionInfo({required this.noun, required this.nounPlural, required this.durationMin, required this.capacity});

  final String noun;
  final String nounPlural;
  final int durationMin;
  final int capacity;

  factory SessionInfo.fromJson(Map<String, dynamic> j) => SessionInfo(
        noun: _s(j['noun'], 'meeting'),
        nounPlural: _s(j['nounPlural'], 'meetings'),
        durationMin: (j['durationMin'] as num?)?.toInt() ?? 30,
        capacity: (j['capacity'] as num?)?.toInt() ?? 1,
      );
}

/// A use case: the flow, the people's names and the texts of every page.
class UseCase {
  const UseCase({
    required this.key,
    required this.name,
    required this.shortName,
    required this.summary,
    required this.status,
    required this.plan,
    required this.flow,
    required this.hostLabel,
    required this.guestLabel,
    required this.pages,
    required this.admit,
    required this.copy,
    required this.session,
  });

  final String key;
  final String name;
  final String shortName;
  final String summary;
  final String status;
  final String plan;
  final KitFlow flow;
  final String hostLabel;
  final String guestLabel;
  final List<String> pages;

  /// Waiting room: the host lets each guest in.
  final bool admit;
  final UseCaseCopy copy;
  final SessionInfo session;

  factory UseCase.fromJson(Map<String, dynamic> j) => UseCase(
        key: _s(j['key']),
        name: _s(j['name']),
        shortName: _s(j['shortName'], _s(j['name'])),
        summary: _s(j['summary']),
        status: _s(j['status'], 'available'),
        plan: _s(j['plan']),
        flow: KitFlow.parse(j['flow']),
        hostLabel: _s(j['hostLabel'], 'Host'),
        guestLabel: _s(j['guestLabel'], 'Guest'),
        pages: _strings(j['pages']),
        admit: j['admit'] == true,
        copy: UseCaseCopy.fromJson(_map(j['copy'])),
        session: SessionInfo.fromJson(_map(j['session'])),
      );
}

/// A toolbar button of Conference UI Settings.
class ToolbarOption {
  const ToolbarOption(this.value, this.label);

  final String value;
  final String label;

  factory ToolbarOption.fromJson(Map<String, dynamic> j) => ToolbarOption(_s(j['value']), _s(j['label'], _s(j['value'])));
}

enum ConfigKind { boolean, integer, choice }

/// One Config Settings field the host can change.
class ConfigOption {
  const ConfigOption({required this.key, required this.kind, required this.label, this.values = const [], this.min, this.max});

  final String key;
  final ConfigKind kind;
  final String label;
  final List<String> values;
  final int? min;
  final int? max;

  factory ConfigOption.fromJson(Map<String, dynamic> j) => ConfigOption(
        key: _s(j['key']),
        kind: switch (j['kind']) { 'int' => ConfigKind.integer, 'enum' => ConfigKind.choice, _ => ConfigKind.boolean },
        label: _s(j['label'], _s(j['key'])),
        values: _strings(j['values']),
        min: (j['min'] as num?)?.toInt(),
        max: (j['max'] as num?)?.toInt(),
      );
}

class Catalog {
  const Catalog({
    required this.version,
    required this.themes,
    required this.useCases,
    required this.toolbar,
    required this.configOptions,
  });

  final String version;
  final List<KitTheme> themes;
  final Map<String, UseCase> useCases;
  final List<ToolbarOption> toolbar;
  final List<ConfigOption> configOptions;

  factory Catalog.fromJson(Map<String, dynamic> j) {
    final conference = _map(j['conference']);
    return Catalog(
      version: _s(j['version'], '1.0.0'),
      themes: [for (final t in (j['themes'] as List? ?? const [])) KitTheme.fromJson(_map(t))],
      useCases: {for (final e in _map(j['useCases']).entries) e.key: UseCase.fromJson(_map(e.value))},
      toolbar: [for (final t in (conference['toolbar'] as List? ?? const [])) ToolbarOption.fromJson(_map(t))],
      configOptions: [for (final o in (conference['configOptions'] as List? ?? const [])) ConfigOption.fromJson(_map(o))],
    );
  }

  KitTheme? theme(String? key) {
    for (final t in themes) {
      if (t.key == key) return t;
    }
    return null;
  }
}
