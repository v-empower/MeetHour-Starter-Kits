<?php

declare(strict_types=1);

namespace Drupal\meethour_kit\Kit;

/**
 * How this kit's meetings look and behave, in Meet Hour's own terms.
 *
 * - ui: Conference UI Settings (Dashboard › Conference UI Settings): TOOLBAR_BUTTONS, colours, logo, tours ...
 *   Sent as ui_config with every join token; Meet Hour merges it on top of the account's saved Conference UI Settings.
 * - config: Config Settings (Dashboard › Config Settings): pre-join page, e-mail field, video quality, start muted ...
 *   Sent as config only when the kit uses its own (configSource "kit"): Meet Hour then uses it instead of the
 *   account's saved Config Settings for that token. With "account" the account's Config Settings apply.
 * - meetingOptions: Schedule Meeting options (whiteboard, breakout rooms, lobby ...).
 * Layers, last wins: use case preset → theme colours → kit.config.json conference (account snapshot, then ui/config)
 * → the host dashboard's Meeting settings (kept in the store as the "conference" setting).
 */
final class Conference {

  private const HEX = '/^#[0-9a-f]{6}$/i';

  /**
   * The silent observer's read-only toolbar (contract › Silent observer): no microphone, camera, chat or sharing.
   */
  public const GHOST_TOOLBAR = ['closedcaptions', 'filmstrip', 'fullscreen', 'hangup', 'horizontalstrip', 'stage', 'stageview', 'tileview', 'videoquality'];

  public function __construct(private readonly Kit $kit, private readonly Store $store) {}

  /**
   * The theme's colours as Conference UI Settings.
   */
  public function themeUi(): array {
    $c = $this->kit->theme()['colors'];
    $out = ['THEME_STYLE' => 'solid'];
    if (preg_match(self::HEX, (string) ($c['primary'] ?? ''))) {
      $out['BRAND_WATERMARK_BACKGROUND'] = $c['primary'];
      $out['ACCENT1_COLOR'] = $c['primary'];
    }
    if (preg_match(self::HEX, (string) ($c['dark'] ?? ''))) {
      $out['SECONDARY_COLOR'] = $c['dark'];
    }
    if (preg_match(self::HEX, (string) ($c['accent'] ?? ''))) {
      $out['ACCENT2_COLOR'] = $c['accent'];
    }

    return $out;
  }

  /**
   * The effective settings for the next join.
   *
   * @return array{toolbar: string[], ui: array, config: array, meetingOptions: string[], themeColors: bool, configSource: string}
   *   The toolbar, Conference UI Settings, Config Settings, meeting options, theme colours on/off, config source.
   */
  public function settings(): array {
    $preset = $this->kit->useCase()['conference'];
    $kit = self::arr($this->kit->config()['conference'] ?? NULL);
    $account = self::arr($kit['account'] ?? NULL);
    $host = self::arr($this->store->setting('conference'));

    $themeColors = (bool) ($host['themeColors'] ?? $kit['themeColors'] ?? TRUE);
    $ui = array_merge(self::arr($preset['ui'] ?? NULL), ['APP_NAME' => mb_substr($this->kit->appName(), 0, 60)]);
    if ($themeColors) {
      $ui = array_merge($ui, $this->themeUi());
    }
    $logo = $this->kit->theme()['logo'] ?? NULL;
    if (is_string($logo) && str_starts_with($logo, 'https://')) {
      $ui['DEFAULT_LOGO_URL'] = $logo;
    }
    $ui = array_merge($ui, self::arr($account['ui'] ?? NULL), self::arr($kit['ui'] ?? NULL));

    $toolbar = $host['toolbar'] ?? NULL;
    if (!is_array($toolbar)) {
      $toolbar = self::list($kit['ui']['TOOLBAR_BUTTONS'] ?? NULL) ?? self::list($account['ui']['TOOLBAR_BUTTONS'] ?? NULL) ?? $preset['toolbar'];
    }
    unset($ui['TOOLBAR_BUTTONS']);

    $config = array_merge(
      self::arr($preset['config'] ?? NULL),
      self::arr($account['config'] ?? NULL),
      self::arr($kit['config'] ?? NULL),
      self::arr($host['config'] ?? NULL),
    );

    // Demo meetings always use the kit's Config Settings; live meetings follow the host's choice (default: the kit's
    // when kit.config.json sets any, else the account's saved Config Settings).
    $configSource = $this->kit->mode() === 'demo'
      ? 'kit'
      : ($host['configSource'] ?? (isset($kit['config']) || isset($account['config']) ? 'kit' : 'account'));

    return [
      'toolbar' => $this->valid($toolbar),
      'ui' => $ui,
      'config' => $config,
      'meetingOptions' => array_values($preset['meeting_options'] ?? []),
      'themeColors' => $themeColors,
      'configSource' => $configSource,
    ];
  }

  /**
   * The settings for the silent observer: the ghost toolbar (sent as ui_config.TOOLBAR_BUTTONS too).
   */
  public function forObserver(?array $s = NULL): array {
    $s ??= $this->settings();

    return array_merge($s, ['toolbar' => self::GHOST_TOOLBAR]);
  }

  /**
   * The ui_config for Generate JWT, the observer's token and the demo token.
   *
   * With applyMeetingSettings "true" the meeting applies the token's settings (TOOLBAR_BUTTONS among them); native
   * apps take their toolbar only from the token, and only with it.
   */
  public function uiConfig(?array $s = NULL): array {
    $s ??= $this->settings();

    return array_merge($s['ui'], ['applyMeetingSettings' => 'true', 'TOOLBAR_BUTTONS' => $s['toolbar']]);
  }

  /**
   * The config for Generate JWT / the demo token, or NULL to keep the account's Config Settings.
   */
  public function configFor(?array $s = NULL): ?array {
    $s ??= $this->settings();

    return $s['configSource'] === 'kit' && count($s['config']) ? $s['config'] : NULL;
  }

  /**
   * Feature flags for the mobile SDKs, from the toolbar and config.
   *
   * Only flags the published SDKs act on: chat, raise-hand and close-captions are left out because the mobile
   * meeting ignores them (its toolbar comes from the token's ui_config.TOOLBAR_BUTTONS instead).
   */
  public function featureFlags(?array $s = NULL): array {
    $s ??= $this->settings();
    $has = fn (string $v) => in_array($v, $s['toolbar'], TRUE);

    return [
      'invite.enabled' => $has('invite'),
      'recording.enabled' => $has('recording'),
      'live-streaming.enabled' => $has('livestreaming'),
      'tile-view.enabled' => $has('tileview'),
      'video-share.enabled' => $has('sharedvideo'),
      'toolbox.enabled' => count($s['toolbar']) > 0,
      'prejoinpage.enabled' => ($s['config']['prejoinPageEnabled'] ?? NULL) !== FALSE,
      'welcomepage.enabled' => FALSE,
    ];
  }

  /**
   * What the SDKs and the mobile apps get with a join.
   */
  public function forJoin(?array $s = NULL): array {
    $s ??= $this->settings();

    return ['toolbar' => $s['toolbar'], 'config' => (object) $s['config'], 'featureFlags' => $this->featureFlags($s)];
  }

  /**
   * The settings as JSON objects (an empty ui or config stays {}).
   */
  public function present(array $s): array {
    return array_merge($s, ['ui' => (object) $s['ui'], 'config' => (object) $s['config']]);
  }

  /**
   * Save the host's Meeting settings; unknown buttons, options and values are dropped.
   */
  public function saveHostChoice(array $input): array {
    $options = $this->kit->catalog()['conference']['configOptions'];
    $clean = [];
    if (isset($input['toolbar']) && is_array($input['toolbar'])) {
      $clean['toolbar'] = $this->valid(array_map(fn ($v) => is_scalar($v) ? (string) $v : '', array_values($input['toolbar'])));
    }
    if (isset($input['themeColors']) && is_bool($input['themeColors'])) {
      $clean['themeColors'] = $input['themeColors'];
    }
    if (in_array($input['configSource'] ?? NULL, ['kit', 'account'], TRUE)) {
      $clean['configSource'] = $input['configSource'];
    }
    if (isset($input['config']) && is_array($input['config'])) {
      $clean['config'] = [];
      foreach ($options as $o) {
        if (!array_key_exists($o['key'], $input['config'])) {
          continue;
        }
        $v = $input['config'][$o['key']];
        if ($o['kind'] === 'bool') {
          $clean['config'][$o['key']] = $v === TRUE || $v === 'true';
        }
        elseif ($o['kind'] === 'int') {
          $n = is_numeric($v) ? (float) $v : 0;
          $clean['config'][$o['key']] = (int) max($o['min'] ?? 0, min($o['max'] ?? 100, $n));
        }
        elseif ($o['kind'] === 'enum' && is_scalar($v) && in_array((string) $v, $o['values'] ?? [], TRUE)) {
          $clean['config'][$o['key']] = (string) $v;
        }
      }
    }
    $this->store->putSetting('conference', $clean);

    return $this->settings();
  }

  /**
   * Back to the use case preset (and kit.config.json).
   */
  public function resetHostChoice(): array {
    $this->store->forgetSetting('conference');

    return $this->settings();
  }

  /**
   * Keep only toolbar buttons Meet Hour knows (kit/catalog.json › conference.toolbar), in the given order.
   */
  private function valid(array $toolbar): array {
    $known = array_column($this->kit->catalog()['conference']['toolbar'], 'value');

    return array_values(array_filter($toolbar, fn ($v) => is_string($v) && in_array($v, $known, TRUE)));
  }

  /**
   * The value when it is an array, else [].
   */
  private static function arr(mixed $v): array {
    return is_array($v) ? $v : [];
  }

  /**
   * The value when it is a list, else NULL.
   */
  private static function list(mixed $v): ?array {
    return is_array($v) && array_is_list($v) ? $v : NULL;
  }

}
