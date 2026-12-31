<?php

declare(strict_types=1);

namespace Drupal\Tests\meethour_kit\Kernel;

use PHPUnit\Framework\Attributes\Group;
use PHPUnit\Framework\Attributes\RunTestsInSeparateProcesses;

/**
 * Tests the Meeting settings: layers, host choices and what a join carries.
 *
 * Conference UI Settings (ui_config) + Config Settings (config), layered as in contract/kit-api.md.
 */
#[Group('meethour_kit')]
#[RunTestsInSeparateProcesses]
final class ConferenceTest extends KitKernelTestBase {

  /**
   * Starts from the use case preset with the theme colours.
   */
  public function testStartsFromTheUseCasePresetWithTheThemeColours(): void {
    $this->useCase('classroom');
    $s = $this->conference()->settings();
    $this->assertContains('whiteboard', $s['toolbar']);
    $this->assertContains('breakout-rooms', $s['toolbar']);
    $this->assertContains('ENABLE_BREAKOUT_ROOMS', $s['meetingOptions']);
    $ui = $this->conference()->uiConfig($s);
    $this->assertSame($this->kitConfig()->theme()['colors']['primary'], $ui['ACCENT1_COLOR']);
    $this->assertSame($this->kitConfig()->theme()['colors']['dark'], $ui['SECONDARY_COLOR']);
    $this->assertSame($this->kitConfig()->theme()['colors']['accent'], $ui['ACCENT2_COLOR']);
    $this->assertSame('solid', $ui['THEME_STYLE']);
    $this->assertSame($this->kitConfig()->appName(), $ui['APP_NAME']);
    $this->assertSame($s['toolbar'], $ui['TOOLBAR_BUTTONS']);
    // Native apps apply the token's toolbar only with it.
    $this->assertSame('true', $ui['applyMeetingSettings']);
    $flags = $this->conference()->featureFlags($s);
    $this->assertTrue($flags['tile-view.enabled']);
    foreach (['chat.enabled', 'raise-hand.enabled', 'close-captions.enabled'] as $ignored) {
      // The mobile meeting ignores them.
      $this->assertArrayNotHasKey($ignored, $flags);
    }
    $this->assertSame(['invite.enabled', 'recording.enabled', 'live-streaming.enabled', 'tile-view.enabled', 'video-share.enabled', 'toolbox.enabled',
      'prejoinpage.enabled', 'welcomepage.enabled'], array_keys($flags));
    $this->assertFalse($flags['invite.enabled']);
    $this->assertFalse($flags['welcomepage.enabled']);
    // Demo mode always sends the kit's Config Settings.
    $this->assertSame('kit', $s['configSource']);
  }

  /**
   * Lets the host change toolbar colours and config and keeps only known values.
   */
  public function testLetsTheHostChangeToolbarColoursAndConfigAndKeepsOnlyKnownValues(): void {
    $s = $this->conference()->saveHostChoice([
      'toolbar' => ['microphone', 'chat', 'not-a-button', 'hangup'], 'themeColors' => FALSE,
      'config' => ['prejoinPageEnabled' => FALSE, 'customResolution' => '9999', 'startAudioMuted' => 500, 'unknownOption' => TRUE],
    ]);
    $this->assertSame(['microphone', 'chat', 'hangup'], $s['toolbar']);
    $this->assertArrayNotHasKey('ACCENT1_COLOR', $this->conference()->uiConfig($s));
    $this->assertFalse($s['config']['prejoinPageEnabled']);
    $this->assertSame(100, $s['config']['startAudioMuted']);
    $this->assertSame('720', $s['config']['customResolution']);
    $this->assertArrayNotHasKey('unknownOption', $s['config']);
    $this->assertFalse($this->conference()->featureFlags($s)['prejoinpage.enabled']);
    $this->assertSame($this->kitConfig()->useCase()['conference']['toolbar'], $this->conference()->resetHostChoice()['toolbar']);
  }

  /**
   * Sends config only when the kit uses its own config settings in live mode.
   */
  public function testSendsConfigOnlyWhenTheKitUsesItsOwnConfigSettingsInLiveMode(): void {
    $this->liveMode();
    $this->assertSame('account', $this->conference()->settings()['configSource']);
    $this->assertNull($this->conference()->configFor());
    $this->conference()->saveHostChoice(['configSource' => 'kit']);
    $this->assertTrue($this->conference()->configFor()['prejoinPageEnabled']);
  }

  /**
   * Layers kit config account settings then studio choices then the host.
   */
  public function testLayersKitConfigAccountSettingsThenStudioChoicesThenTheHost(): void {
    $this->liveMode();
    $this->writeKitConfig(['theme' => 'clinic', 'useCase' => 'telehealth', 'conference' => [
      'account' => ['ui' => ['ACCENT1_COLOR' => '#111111', 'APP_NAME' => 'Account name', 'TOOLBAR_BUTTONS' => ['microphone', 'camera']], 'config' => ['startAudioMuted' => 5, 'disableEmail' => FALSE]],
      'ui' => ['ACCENT1_COLOR' => '#222222'],
      'config' => ['startAudioMuted' => 7],
    ]]);
    $s = $this->conference()->settings();
    // Studio choice over the account snapshot over the theme.
    $this->assertSame('#222222', $s['ui']['ACCENT1_COLOR']);
    $this->assertSame('Account name', $s['ui']['APP_NAME']);
    // The account's toolbar over the preset.
    $this->assertSame(['microphone', 'camera'], $s['toolbar']);
    $this->assertArrayNotHasKey('TOOLBAR_BUTTONS', $s['ui']);
    $this->assertSame(7, $s['config']['startAudioMuted']);
    $this->assertFalse($s['config']['disableEmail']);
    // kit.config.json sets Config Settings.
    $this->assertSame('kit', $s['configSource']);
    $this->conference()->saveHostChoice(['toolbar' => ['chat'], 'config' => ['startAudioMuted' => 9], 'configSource' => 'account']);
    $s = $this->conference()->settings();
    $this->assertSame(['chat'], $s['toolbar']);
    $this->assertSame(9, $s['config']['startAudioMuted']);
    $this->assertNull($this->conference()->configFor($s));
  }

  /**
   * Theme colours can be turned off in kit config and HTTPS logos are used.
   */
  public function testThemeColoursCanBeTurnedOffInKitConfigAndHttpsLogosAreUsed(): void {
    $this->writeKitConfig(['theme' => 'my-brand', 'useCase' => 'telehealth', 'brand' => ['name' => 'Acme', 'logo' => 'https://example.com/l.png'], 'conference' => ['themeColors' => FALSE]]);
    $s = $this->conference()->settings();
    $this->assertFalse($s['themeColors']);
    $this->assertArrayNotHasKey('ACCENT1_COLOR', $s['ui']);
    $this->assertSame('https://example.com/l.png', $s['ui']['DEFAULT_LOGO_URL']);
    $this->writeKitConfig(['theme' => 'my-brand', 'useCase' => 'telehealth', 'brand' => ['name' => 'Acme', 'logo' => 'http://example.com/l.png']]);
    $this->assertArrayNotHasKey('DEFAULT_LOGO_URL', $this->conference()->settings()['ui']);
  }

  /**
   * Conference endpoints show save and reset the host choice.
   */
  public function testConferenceEndpointsShowSaveAndResetTheHostChoice(): void {
    $r = $this->getJson('/api/kit/host/conference', $this->signHost())->assertOk()
      ->assertPath('settings.toolbar', $this->kitConfig()->useCase()['conference']['toolbar'])->assertPath('settings.configSource', 'kit')->assertPath('mode', 'demo');
    $this->assertCount(count($this->kitConfig()->catalog()['conference']['toolbar']), $r->json('toolbar'));
    $this->assertSame(['toolbar', 'ui', 'config', 'meetingOptions', 'themeColors', 'configSource'], array_keys($r->json('settings')));
    $this->assertSame(['value', 'label'], array_slice(array_keys($r->json('toolbar.0')), 0, 2));
    $this->assertSame(['key', 'kind', 'label'], array_slice(array_keys($r->json('configOptions.0')), 0, 3));
    $this->postJson('/api/kit/host/conference', ['toolbar' => ['chat', 'bogus'], 'themeColors' => FALSE, 'config' => ['customResolution' => '1080']], $this->signHost())
      ->assertOk()->assertPath('settings.toolbar', ['chat'])->assertPath('settings.themeColors', FALSE)->assertPath('settings.config.customResolution', '1080');
    $this->postJson('/api/kit/host/conference/reset', [], $this->signHost())
      ->assertOk()->assertPath('settings.toolbar', $this->kitConfig()->useCase()['conference']['toolbar'])->assertPath('settings.themeColors', TRUE);
  }

  /**
   * Empty UI and config are JSON objects.
   */
  public function testEmptyUiAndConfigAreJsonObjects(): void {
    $this->assertSame('{"ui":{},"config":{}}', json_encode(array_intersect_key($this->conference()->present(['toolbar' => [], 'ui' => [], 'config' => []]), ['ui' => 1, 'config' => 1])));
  }

}
