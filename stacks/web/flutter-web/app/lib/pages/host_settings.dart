// Host dashboard › Meeting settings: this kit's meeting look and behaviour, in Meet Hour's own terms.
//  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, merged on top of the account's settings).
//  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is on;
//    otherwise the account's saved Config Settings apply).
// Saved in the kit's store; used from the next join on (web and mobile).
import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app.dart';
import '../kit/catalog.dart';
import '../theme.dart';
import '../widgets/ui.dart';

/// Groups as on the Conference UI Settings page.
const toolbarGroups = <(String, List<String>)>[
  (
    'Audio and video',
    ['microphone', 'camera', 'fodeviceselection', 'noise-suppression', 'select-background', 'videoquality', 'volume-control', 'closeaudio', 'hideselfview'],
  ),
  ('Sharing', ['desktop', 'shareaudio', 'sharedvideo', 'office_share', 'whiteboard', 'livepad']),
  ('Taking part', ['chat', 'raisehand', 'reactions', 'polls', 'closedcaptions', 'voicecommand', 'feedback']),
  (
    'Hosting',
    [
      'participants-pane',
      'mute-everyone',
      'breakout-rooms',
      'recording',
      'localrecording',
      'livestreaming',
      'invite',
      'stats',
      'adddonorbox',
      'addclickNpledge',
    ],
  ),
  (
    'Layout',
    [
      'tileview',
      'filmstrip',
      'horizontalstrip',
      'stageview',
      'layouts',
      'fullscreen',
      'zoomin',
      'zoomout',
      'fit-video',
      'pin-user',
      'moderator-pin',
      'fixed-floating',
      'participant-count',
    ],
  ),
  ('More', ['settings', 'profile', 'shortcuts', 'help', 'embedmeeting', 'download', 'hangup']),
];

/// The toolbar options grouped as on the dashboard; buttons no group names go under "Other".
List<(String, List<ToolbarOption>)> groupToolbar(List<ToolbarOption> toolbar) {
  final byValue = {for (final t in toolbar) t.value: t};
  final placed = {for (final (_, values) in toolbarGroups) ...values};
  return [
    for (final (name, values) in toolbarGroups) (name, [for (final v in values) ?byValue[v]]),
    (
      'Other',
      [
        for (final t in toolbar)
          if (!placed.contains(t.value)) t,
      ],
    ),
  ].where((g) => g.$2.isNotEmpty).toList();
}

String resolutionLabel(String v) => switch (v) {
  '2160' => 'Ultra HD (2160p)',
  '1080' => 'Full HD (1080p)',
  _ => '${v}p',
};

class MeetingSettingsPanel extends StatefulWidget {
  const MeetingSettingsPanel({super.key, required this.onSignedOut});

  final VoidCallback onSignedOut;

  @override
  State<MeetingSettingsPanel> createState() => _MeetingSettingsPanelState();
}

class _MeetingSettingsPanelState extends State<MeetingSettingsPanel> {
  ConferenceData? _data;
  ConferenceSettings? _draft;
  String _loadError = '';
  String _status = '';
  String _problem = '';

  /// Bumped when the draft comes from the server (load, save, reset): the fields start again from it.
  int _version = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    try {
      final d = await context.api.conference();
      if (mounted) {
        setState(() {
          _data = d;
          _draft = d.settings;
          _version++;
        });
      }
    } on KitApiException catch (e) {
      if (e.isHostAuth) return widget.onSignedOut();
      if (mounted) setState(() => _loadError = e.message);
    } catch (e) {
      if (mounted) setState(() => _loadError = e.toString());
    }
  }

  Future<void> _run(Future<ConferenceSettings> Function() fn, String done) async {
    setState(() => _problem = '');
    try {
      final s = await fn();
      if (mounted) {
        setState(() {
          _draft = s;
          _status = done;
          _version++;
        });
      }
    } on KitApiException catch (e) {
      if (e.isHostAuth) return widget.onSignedOut();
      if (mounted) setState(() => _problem = e.message);
    } catch (e) {
      if (mounted) setState(() => _problem = e.toString());
    }
  }

  void _toggle(String value) {
    final d = _draft!;
    setState(
      () => _draft = d.copyWith(
        toolbar: d.toolbar.contains(value)
            ? [
                for (final v in d.toolbar)
                  if (v != value) v,
              ]
            : [...d.toolbar, value],
      ),
    );
  }

  void _setConfig(String key, Object? value) => setState(() => _draft = _draft!.copyWith(config: {..._draft!.config, key: value}));

  @override
  Widget build(BuildContext context) {
    if (_loadError.isNotEmpty) return KitAlert(_loadError, error: true);
    final data = _data;
    final draft = _draft;
    if (data == null || draft == null) return const Loading();
    final kit = context.kit;
    final p = KitPalette.of(context);
    final labels = {for (final t in data.toolbar) t.value: t.label};
    final live = data.mode == 'live';
    final kitConfig = draft.configSource == 'kit';
    final res = '${draft.config['customResolution'] ?? ''}';
    final colors = kit.theme.colors;

    final toolbarCard = KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Heading('Toolbar buttons', style: KitText.h2(context)),
          RichPara([
            'The same buttons as Dashboard › Conference UI Settings. Sent as ',
            const Code('ui_config.TOOLBAR_BUTTONS'),
            " with every join, on top of your account's saved settings.",
          ]),
          for (final (name, options) in groupToolbar(data.toolbar))
            Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Text(name, style: KitText.body(context, size: 14).copyWith(fontWeight: FontWeight.w600)),
                  ),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [for (final o in options) _Chip(label: o.label, selected: draft.toolbar.contains(o.value), onTap: () => _toggle(o.value))],
                  ),
                ],
              ),
            ),
        ],
      ),
    );

    Widget configField(ConfigOption o) {
      final value = draft.config[o.key];
      final Widget field = switch (o.kind) {
        ConfigKind.boolean => CheckLine(value: value == true, label: o.label, enabled: kitConfig, onChanged: (v) => _setConfig(o.key, v)),
        ConfigKind.choice => KitField(
          label: o.label,
          child: DropdownButtonFormField<String>(
            key: ValueKey('cfg-${o.key}-$_version'),
            initialValue: '${value ?? ''}',
            isExpanded: true,
            onChanged: kitConfig ? (v) => _setConfig(o.key, v) : null,
            items: [
              const DropdownMenuItem(value: '', child: Text('Not set')),
              for (final v in o.values) DropdownMenuItem(value: v, child: Text(resolutionLabel(v))),
            ],
          ),
        ),
        ConfigKind.integer => KitField(
          label: o.label,
          child: _NumberField(
            key: ValueKey('cfg-${o.key}-$_version'),
            value: value is num ? value.toInt() : 0,
            enabled: kitConfig,
            onChanged: (v) => _setConfig(o.key, v.clamp(o.min ?? 0, o.max ?? 1 << 30)),
          ),
        ),
      };
      return Opacity(
        opacity: kitConfig ? 1 : 0.55,
        child: Container(
          margin: const EdgeInsets.only(bottom: 14),
          padding: const EdgeInsets.only(bottom: 12),
          decoration: BoxDecoration(
            border: Border(bottom: BorderSide(color: p.border)),
          ),
          child: field,
        ),
      );
    }

    Widget radio(String value, String text, bool enabled) => MergeSemantics(
      child: InkWell(
        onTap: enabled ? () => setState(() => _draft = draft.copyWith(configSource: value)) : null,
        child: Padding(
          padding: const EdgeInsets.symmetric(vertical: 2),
          child: Row(
            children: [
              Icon(draft.configSource == value ? Icons.radio_button_checked : Icons.radio_button_unchecked, size: 20, color: enabled ? p.primary : p.muted),
              const SizedBox(width: 10),
              Expanded(
                child: Text(text, style: KitText.body(context).copyWith(color: enabled ? p.text : p.muted)),
              ),
            ],
          ),
        ),
      ),
    );

    final configCard = KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Heading('Joining and video', style: KitText.h2(context)),
          Para('Dashboard › Config Settings.', style: KitText.muted(context)),
          Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: Semantics(
              label: 'Which Config Settings meetings use',
              child: Column(
                children: [
                  radio('kit', "This kit's settings (below)", true),
                  radio('account', "My account's Config Settings${!live ? ' (with your own keys)' : ''}", live),
                ],
              ),
            ),
          ),
          for (final o in data.configOptions) configField(o),
          if (res == '1080' || res == '2160')
            Text('Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.', style: KitText.muted(context, size: 14)),
        ],
      ),
    );

    final coloursCard = KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Heading('Colours', style: KitText.h2(context)),
          CheckLine(
            value: draft.themeColors,
            label: "Use this kit's theme colours in the meeting",
            onChanged: (v) => setState(() => _draft = draft.copyWith(themeColors: v)),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 14),
            child: ExcludeSemantics(
              child: Row(
                children: [
                  for (final c in [colors.primary, colors.dark, colors.accent]) ...[
                    Container(
                      width: 44,
                      height: 28,
                      decoration: BoxDecoration(
                        color: colorOf(c),
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: p.border),
                      ),
                    ),
                    const SizedBox(width: 8),
                  ],
                ],
              ),
            ),
          ),
          RichPara([
            'Sets ',
            const Code('ACCENT1_COLOR'),
            ', ',
            const Code('SECONDARY_COLOR'),
            ', ',
            const Code('ACCENT2_COLOR'),
            ' and ',
            const Code('BRAND_WATERMARK_BACKGROUND'),
            ". Off: your account's Conference UI colours.",
          ], style: KitText.muted(context, size: 14)),
        ],
      ),
    );

    final stage = colorOf(draft.themeColors ? colors.dark : '#111827');
    final accent = colorOf(draft.themeColors ? colors.primary : '#4b6790');
    final shown = draft.toolbar.take(14).toList();
    final previewCard = KitCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Heading('Preview', style: KitText.h2(context)),
          Container(
            clipBehavior: Clip.antiAlias,
            decoration: BoxDecoration(
              color: stage,
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: p.border),
            ),
            child: Column(
              children: [
                AspectRatio(
                  aspectRatio: 16 / 8,
                  child: Padding(
                    padding: const EdgeInsets.all(10),
                    child: Row(
                      children: [
                        for (var i = 0; i < 2; i++) ...[
                          if (i > 0) const SizedBox(width: 6),
                          Expanded(
                            child: Container(
                              decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(8)),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                Container(
                  width: double.infinity,
                  color: Colors.black.withValues(alpha: 0.35),
                  padding: const EdgeInsets.all(8),
                  child: Wrap(
                    alignment: WrapAlignment.center,
                    spacing: 5,
                    runSpacing: 5,
                    children: [
                      for (var i = 0; i < shown.length; i++)
                        _MiniButton(
                          text: (labels[shown[i]] ?? shown[i]).substring(0, 1),
                          tooltip: labels[shown[i]] ?? shown[i],
                          color: shown[i] == 'hangup'
                              ? StatusColors.error
                              : i == 0
                              ? accent
                              : Colors.white.withValues(alpha: 0.14),
                        ),
                      if (draft.toolbar.length > 14) _MiniButton(text: '+${draft.toolbar.length - 14}', color: Colors.white.withValues(alpha: 0.14)),
                    ],
                  ),
                ),
              ],
            ),
          ),
          Padding(
            padding: const EdgeInsets.only(top: 10),
            child: Text(
              '${draft.toolbar.length} buttons · meeting options: ${draft.meetingOptions.isEmpty ? 'none' : draft.meetingOptions.join(', ')}',
              style: KitText.muted(context, size: 14),
            ),
          ),
        ],
      ),
    );

    return TwoColumns(
      left: KitList(children: [toolbarCard, configCard]),
      right: KitList(
        children: [
          coloursCard,
          previewCard,
          if (_problem.isNotEmpty) KitAlert(_problem, error: true, bottom: 0),
          if (_status.isNotEmpty) KitAlert(_status, bottom: 0),
          Wrap(
            spacing: 10,
            runSpacing: 10,
            children: [
              KitButton(
                'Save meeting settings',
                onPressed: () => _run(() => context.api.saveConference(draft), 'Saved. Meetings joined from now on use these settings.'),
                buttonKey: const ValueKey('save-settings'),
              ),
              KitButton(
                "Use the use case's settings",
                kind: BtnKind.ghost,
                onPressed: () => _run(() => context.api.resetConference(), "Back to the use case's settings."),
                buttonKey: const ValueKey('reset-settings'),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

/// .chip: a toolbar button to turn on or off.
class _Chip extends StatelessWidget {
  const _Chip({required this.label, required this.selected, required this.onTap});

  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    return Semantics(
      checked: selected,
      label: label,
      excludeSemantics: true,
      onTap: onTap,
      child: Material(
        color: selected ? Color.lerp(p.card, p.primary, 0.12) : p.card,
        shape: StadiumBorder(side: BorderSide(color: selected ? p.primary : p.border)),
        child: InkWell(
          customBorder: const StadiumBorder(),
          onTap: onTap,
          child: ConstrainedBox(
            constraints: const BoxConstraints(minHeight: 36),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Icon(selected ? Icons.check_box : Icons.check_box_outline_blank, size: 16, color: selected ? p.primary : p.muted),
                  const SizedBox(width: 6),
                  Flexible(child: Text(label, style: KitText.body(context, size: 14))),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _MiniButton extends StatelessWidget {
  const _MiniButton({required this.text, required this.color, this.tooltip});

  final String text;
  final Color color;
  final String? tooltip;

  @override
  Widget build(BuildContext context) {
    final box = Container(
      constraints: const BoxConstraints(minWidth: 26),
      height: 26,
      padding: const EdgeInsets.symmetric(horizontal: 4),
      alignment: Alignment.center,
      decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(7)),
      child: Text(
        text,
        style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700),
      ),
    );
    return tooltip == null ? box : Tooltip(message: tooltip!, child: box);
  }
}

class _NumberField extends StatefulWidget {
  const _NumberField({super.key, required this.value, required this.enabled, required this.onChanged});

  final int value;
  final bool enabled;
  final ValueChanged<int> onChanged;

  @override
  State<_NumberField> createState() => _NumberFieldState();
}

class _NumberFieldState extends State<_NumberField> {
  late final _c = TextEditingController(text: '${widget.value}');

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
    controller: _c,
    enabled: widget.enabled,
    keyboardType: TextInputType.number,
    style: KitText.body(context),
    decoration: const InputDecoration(constraints: BoxConstraints(minHeight: 44)),
    onChanged: (v) => widget.onChanged(int.tryParse(v) ?? 0),
  );
}
