// Host dashboard › Meeting settings: this kit's meeting look and behaviour, in Meet Hour's own terms (the web kit's
// app/host/MeetingSettings.tsx).
//  - Toolbar buttons and colours = Conference UI Settings (sent as ui_config, merged on top of the account's settings).
//  - Pre-join page, e-mail field, video quality ... = Config Settings (sent as config when "This kit's settings" is on;
//    otherwise the account's saved Config Settings apply).
// Saved in the kit's store; used from the next join on (web and mobile).
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../api/kit_api.dart';
import '../api/models.dart';
import '../app_state.dart';
import '../kit/catalog.dart';
import '../theme.dart';
import '../widgets/common.dart';
import '../widgets/problem_panel.dart';

/// Groups as on the Conference UI Settings page.
const toolbarGroups = <(String, List<String>)>[
  ('Audio and video', ['microphone', 'camera', 'fodeviceselection', 'noise-suppression', 'select-background', 'videoquality', 'volume-control', 'closeaudio', 'hideselfview']),
  ('Sharing', ['desktop', 'shareaudio', 'sharedvideo', 'office_share', 'whiteboard', 'livepad']),
  ('Taking part', ['chat', 'raisehand', 'reactions', 'polls', 'closedcaptions', 'voicecommand', 'feedback']),
  ('Hosting', ['participants-pane', 'mute-everyone', 'breakout-rooms', 'recording', 'localrecording', 'livestreaming', 'invite', 'stats', 'adddonorbox', 'addclickNpledge']),
  ('Layout', ['tileview', 'filmstrip', 'horizontalstrip', 'stageview', 'layouts', 'fullscreen', 'zoomin', 'zoomout', 'fit-video', 'pin-user', 'moderator-pin', 'fixed-floating', 'participant-count']),
  ('More', ['settings', 'profile', 'shortcuts', 'help', 'embedmeeting', 'download', 'hangup']),
];

/// The toolbar options grouped as on the dashboard; buttons no group names go under "Other".
List<(String, List<ToolbarOption>)> groupToolbar(List<ToolbarOption> toolbar) {
  final byValue = {for (final t in toolbar) t.value: t};
  final placed = {for (final (_, values) in toolbarGroups) ...values};
  return [
    for (final (name, values) in toolbarGroups) (name, [for (final v in values) ?byValue[v]]),
    ('Other', [for (final t in toolbar) if (!placed.contains(t.value)) t]),
  ].where((g) => g.$2.isNotEmpty).toList();
}

String resolutionLabel(String v) => switch (v) { '2160' => 'Ultra HD (2160p)', '1080' => 'Full HD (1080p)', _ => '${v}p' };

class MeetingSettingsView extends StatefulWidget {
  const MeetingSettingsView({super.key, required this.onSignedOut});

  final VoidCallback onSignedOut;

  @override
  State<MeetingSettingsView> createState() => _MeetingSettingsViewState();
}

class _MeetingSettingsViewState extends State<MeetingSettingsView> with AutomaticKeepAliveClientMixin {
  ConferenceData? _data;
  ConferenceSettings? _draft;
  Object? _loadError;
  String _status = '';
  String _error = '';
  bool _busy = false;

  @override
  bool get wantKeepAlive => true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() => _loadError = null);
    try {
      final d = await context.api.conference();
      if (!mounted) return;
      setState(() {
        _data = d;
        _draft = d.settings;
      });
    } on KitApiException catch (e) {
      if (e.isHostAuth) return widget.onSignedOut();
      if (mounted) setState(() => _loadError = e);
    } catch (e) {
      if (mounted) setState(() => _loadError = e);
    }
  }

  Future<void> _save() async {
    await _run(() async {
      final s = await context.api.saveConference(_draft!);
      setState(() {
        _draft = s;
        _status = 'Saved. Meetings joined from now on use these settings.';
      });
    });
  }

  Future<void> _reset() async {
    await _run(() async {
      final s = await context.api.resetConference();
      setState(() {
        _draft = s;
        _status = "Back to the use case's settings.";
      });
    });
  }

  Future<void> _run(Future<void> Function() fn) async {
    setState(() {
      _busy = true;
      _error = '';
      _status = '';
    });
    try {
      await fn();
    } on KitApiException catch (e) {
      if (e.isHostAuth) return widget.onSignedOut();
      if (mounted) setState(() => _error = e.message);
    } on KitUnreachable catch (e) {
      if (mounted) setState(() => _error = "Can't reach the kit server at ${e.origin}.");
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _toggle(String value) {
    final d = _draft!;
    setState(() => _draft = d.copyWith(toolbar: d.toolbar.contains(value) ? [for (final v in d.toolbar) if (v != value) v] : [...d.toolbar, value]));
  }

  void _setConfig(String key, Object? value) {
    final d = _draft!;
    final config = {...d.config};
    if (value == null || value == '') {
      config.remove(key);
    } else {
      config[key] = value;
    }
    setState(() => _draft = d.copyWith(config: config));
  }

  @override
  Widget build(BuildContext context) {
    super.build(context);
    final data = _data;
    final draft = _draft;
    if (_loadError != null) return PageBody(children: [ProblemPanel(error: _loadError!, onRetry: _load)]);
    if (data == null || draft == null) return const LoadingView();
    final p = KitPalette.of(context);
    final colors = context.kit.theme.colors;
    final live = data.mode == 'live';
    final labels = {for (final t in data.toolbar) t.value: t.label};
    final muted = TextStyle(color: p.muted, height: 1.4);
    final kitConfig = draft.configSource == 'kit';

    return PageBody(
      onRefresh: _load,
      children: [
        KitCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const CardTitle('Toolbar buttons'),
              Text("The same buttons as Dashboard › Conference UI Settings. Sent as ui_config.TOOLBAR_BUTTONS with every join, on top of your account's saved settings.", style: muted),
              for (final (name, options) in groupToolbar(data.toolbar)) ...[
                const SizedBox(height: 16),
                Text(name, style: const TextStyle(fontWeight: FontWeight.w700)),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    for (final o in options)
                      FilterChip(
                        label: Text(o.label),
                        selected: draft.toolbar.contains(o.value),
                        onSelected: (_) => _toggle(o.value),
                        showCheckmark: true,
                        side: BorderSide(color: draft.toolbar.contains(o.value) ? p.primary : p.border),
                      ),
                  ],
                ),
              ],
            ],
          ),
        ),
        gap,
        KitCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const CardTitle('Joining and video'),
              Text('Dashboard › Config Settings.', style: muted),
              const SizedBox(height: 8),
              RadioGroup<String>(
                groupValue: draft.configSource,
                onChanged: (v) {
                  if (v != null) setState(() => _draft = draft.copyWith(configSource: v));
                },
                child: Column(children: [
                  const RadioListTile<String>(value: 'kit', title: Text("This kit's settings (below)"), contentPadding: EdgeInsets.zero),
                  RadioListTile<String>(
                    value: 'account',
                    enabled: live,
                    title: Text("My account's Config Settings${live ? '' : ' (with your own keys)'}"),
                    contentPadding: EdgeInsets.zero,
                  ),
                ]),
              ),
              Divider(color: p.border),
              for (final o in data.configOptions) _ConfigField(option: o, value: draft.config[o.key], enabled: kitConfig, onChanged: (v) => _setConfig(o.key, v)),
              if (['1080', '2160'].contains('${draft.config['customResolution'] ?? ''}'))
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: Text('Full HD and Ultra HD need the Developer, Webinar or Enterprise plan.', style: muted.copyWith(fontSize: 14)),
                ),
            ],
          ),
        ),
        gap,
        KitCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const CardTitle('Colours'),
              SwitchListTile(
                value: draft.themeColors,
                onChanged: (v) => setState(() => _draft = draft.copyWith(themeColors: v)),
                title: const Text("Use this kit's theme colours in the meeting"),
                contentPadding: EdgeInsets.zero,
              ),
              ExcludeSemantics(
                child: Row(children: [
                  for (final c in [colors.primary, colors.dark, colors.accent])
                    Container(
                      width: 44,
                      height: 28,
                      margin: const EdgeInsets.only(right: 8, top: 6, bottom: 12),
                      decoration: BoxDecoration(color: colorOf(c), borderRadius: BorderRadius.circular(8), border: Border.all(color: p.border)),
                    ),
                ]),
              ),
              Text("Sets ACCENT1_COLOR, SECONDARY_COLOR, ACCENT2_COLOR and BRAND_WATERMARK_BACKGROUND. Off: your account's Conference UI colours.",
                  style: muted.copyWith(fontSize: 14)),
            ],
          ),
        ),
        gap,
        KitCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const CardTitle('Preview'),
              MiniMeeting(
                toolbar: draft.toolbar,
                labels: labels,
                stage: draft.themeColors ? colorOf(colors.dark) : const Color(0xFF111827),
              ),
              const SizedBox(height: 10),
              Text('${draft.toolbar.length} buttons · meeting options: ${draft.meetingOptions.isEmpty ? 'none' : draft.meetingOptions.join(', ')}',
                  style: muted.copyWith(fontSize: 14)),
            ],
          ),
        ),
        gap,
        if (_error.isNotEmpty) ...[KitAlert(_error, kind: AlertKind.error), gapSmall],
        if (_status.isNotEmpty) ...[KitAlert(_status), gapSmall],
        FilledButton(onPressed: _busy ? null : _save, child: const Text('Save meeting settings')),
        gapSmall,
        OutlinedButton(onPressed: _busy ? null : _reset, child: const Text("Use the use case's settings")),
      ],
    );
  }
}

int _intOf(Object? v) => v is num ? v.toInt() : int.tryParse('${v ?? ''}') ?? 0;

class _ConfigField extends StatelessWidget {
  const _ConfigField({required this.option, required this.value, required this.enabled, required this.onChanged});

  final ConfigOption option;
  final Object? value;
  final bool enabled;
  final ValueChanged<Object?> onChanged;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final field = switch (option.kind) {
      ConfigKind.boolean => SwitchListTile(
          value: value == true,
          onChanged: enabled ? (v) => onChanged(v) : null,
          title: Text(option.label),
          contentPadding: EdgeInsets.zero,
        ),
      ConfigKind.choice => Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: DropdownButtonFormField<String>(
            key: ValueKey('${option.key}=$value'),
            initialValue: option.values.contains('${value ?? ''}') ? '$value' : '',
            decoration: InputDecoration(labelText: option.label),
            items: [
              const DropdownMenuItem(value: '', child: Text('Not set')),
              for (final v in option.values) DropdownMenuItem(value: v, child: Text(option.key == 'customResolution' ? resolutionLabel(v) : v)),
            ],
            onChanged: enabled ? (v) => onChanged(v) : null,
          ),
        ),
      ConfigKind.integer => Padding(
          padding: const EdgeInsets.symmetric(vertical: 8),
          child: _NumberField(option: option, value: _intOf(value), enabled: enabled, onChanged: onChanged),
        ),
    };
    return DecoratedBox(
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: p.border))),
      child: Opacity(opacity: enabled ? 1 : 0.55, child: field),
    );
  }
}

class _NumberField extends StatefulWidget {
  const _NumberField({required this.option, required this.value, required this.enabled, required this.onChanged});

  final ConfigOption option;
  final int value;
  final bool enabled;
  final ValueChanged<Object?> onChanged;

  @override
  State<_NumberField> createState() => _NumberFieldState();
}

class _NumberFieldState extends State<_NumberField> {
  late final _c = TextEditingController(text: '${widget.value}');

  @override
  void didUpdateWidget(_NumberField old) {
    super.didUpdateWidget(old);
    if (int.tryParse(_c.text) != widget.value) _c.text = '${widget.value}';
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final o = widget.option;
    return TextField(
      controller: _c,
      enabled: widget.enabled,
      keyboardType: TextInputType.number,
      inputFormatters: [FilteringTextInputFormatter.digitsOnly],
      decoration: InputDecoration(labelText: o.label, helperText: o.min != null && o.max != null ? '${o.min} to ${o.max}' : null),
      onChanged: (text) {
        final n = int.tryParse(text);
        if (n == null) return;
        widget.onChanged(n.clamp(o.min ?? 0, o.max ?? 100));
      },
    );
  }
}

/// A small meeting picture: the stage in the theme's dark colour and the chosen toolbar.
class MiniMeeting extends StatelessWidget {
  const MiniMeeting({super.key, required this.toolbar, required this.labels, required this.stage});

  final List<String> toolbar;
  final Map<String, String> labels;
  final Color stage;

  @override
  Widget build(BuildContext context) {
    final p = KitPalette.of(context);
    final shown = toolbar.take(14).toList();
    return Semantics(
      label: 'Preview of the meeting toolbar: ${toolbar.map((v) => labels[v] ?? v).join(', ')}',
      excludeSemantics: true,
      child: ClipRRect(
        borderRadius: BorderRadius.circular(12),
        child: DecoratedBox(
          decoration: BoxDecoration(color: stage, border: Border.all(color: p.border)),
          child: Column(children: [
            Padding(
              padding: const EdgeInsets.all(10),
              child: AspectRatio(
                aspectRatio: 2,
                child: Row(children: [
                  for (var i = 0; i < 2; i++) ...[
                    if (i == 1) const SizedBox(width: 6),
                    Expanded(child: DecoratedBox(decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.1), borderRadius: BorderRadius.circular(8)))),
                  ],
                ]),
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
                  for (final v in shown)
                    Container(
                      constraints: const BoxConstraints(minWidth: 26),
                      height: 26,
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(
                        color: v == 'hangup' ? StatusColors.error : Colors.white.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(7),
                      ),
                      child: Text((labels[v] ?? v).substring(0, 1), style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700)),
                    ),
                  if (toolbar.length > 14)
                    Container(
                      height: 26,
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      alignment: Alignment.center,
                      decoration: BoxDecoration(color: Colors.white.withValues(alpha: 0.14), borderRadius: BorderRadius.circular(7)),
                      child: Text('+${toolbar.length - 14}', style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.w700)),
                    ),
                ],
              ),
            ),
          ]),
        ),
      ),
    );
  }
}
