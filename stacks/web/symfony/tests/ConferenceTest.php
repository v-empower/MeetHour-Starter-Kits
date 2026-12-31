<?php

declare(strict_types=1);

namespace App\Tests;


/** Conference UI Settings (ui_config) + Config Settings (config), layered as in contract/kit-api.md. */
final class ConferenceTest extends KitTestCase
{
    public function test_starts_from_the_use_case_preset_with_the_theme_colours(): void
    {
        $this->useCase('classroom');
        $s = $this->conference()->settings();
        $this->assertContains('whiteboard', $s['toolbar']);
        $this->assertContains('breakout-rooms', $s['toolbar']);
        $this->assertContains('ENABLE_BREAKOUT_ROOMS', $s['meetingOptions']);
        $ui = $this->conference()->uiConfig($s);
        $this->assertSame($this->config()->theme()['colors']['primary'], $ui['ACCENT1_COLOR']);
        $this->assertSame($this->config()->theme()['colors']['dark'], $ui['SECONDARY_COLOR']);
        $this->assertSame($this->config()->theme()['colors']['accent'], $ui['ACCENT2_COLOR']);
        $this->assertSame('solid', $ui['THEME_STYLE']);
        $this->assertSame($this->config()->appName(), $ui['APP_NAME']);
        $this->assertSame($s['toolbar'], $ui['TOOLBAR_BUTTONS']);
        $this->assertSame('true', $ui['applyMeetingSettings']); // native apps apply the token's toolbar only with it
        $flags = $this->conference()->featureFlags($s);
        $this->assertTrue($flags['tile-view.enabled']);
        foreach (['chat.enabled', 'raise-hand.enabled', 'close-captions.enabled'] as $ignored) {
            $this->assertArrayNotHasKey($ignored, $flags); // the mobile meeting ignores them
        }
        $this->assertSame(['invite.enabled', 'recording.enabled', 'live-streaming.enabled', 'tile-view.enabled', 'video-share.enabled', 'toolbox.enabled',
            'prejoinpage.enabled', 'welcomepage.enabled'], array_keys($flags));
        $this->assertFalse($flags['invite.enabled']);
        $this->assertFalse($flags['welcomepage.enabled']);
        $this->assertSame('kit', $s['configSource']); // demo mode always sends the kit's Config Settings
    }

    public function test_lets_the_host_change_toolbar_colours_and_config_and_keeps_only_known_values(): void
    {
        $s = $this->conference()->saveHostChoice([
            'toolbar' => ['microphone', 'chat', 'not-a-button', 'hangup'], 'themeColors' => false,
            'config' => ['prejoinPageEnabled' => false, 'customResolution' => '9999', 'startAudioMuted' => 500, 'unknownOption' => true],
        ]);
        $this->assertSame(['microphone', 'chat', 'hangup'], $s['toolbar']);
        $this->assertArrayNotHasKey('ACCENT1_COLOR', $this->conference()->uiConfig($s));
        $this->assertFalse($s['config']['prejoinPageEnabled']);
        $this->assertSame(100, $s['config']['startAudioMuted']);
        $this->assertSame('720', $s['config']['customResolution']);
        $this->assertArrayNotHasKey('unknownOption', $s['config']);
        $this->assertFalse($this->conference()->featureFlags($s)['prejoinpage.enabled']);
        $this->assertSame($this->config()->useCase()['conference']['toolbar'], $this->conference()->resetHostChoice()['toolbar']);
    }

    public function test_sends_config_only_when_the_kit_uses_its_own_config_settings_in_live_mode(): void
    {
        $this->liveMode();
        $this->assertSame('account', $this->conference()->settings()['configSource']);
        $this->assertNull($this->conference()->configFor());
        $this->conference()->saveHostChoice(['configSource' => 'kit']);
        $this->assertTrue($this->conference()->configFor()['prejoinPageEnabled']);
    }

    public function test_layers_kit_config_account_settings_then_studio_choices_then_the_host(): void
    {
        $this->liveMode();
        $this->writeKitConfig(['theme' => 'clinic', 'useCase' => 'telehealth', 'conference' => [
            'account' => ['ui' => ['ACCENT1_COLOR' => '#111111', 'APP_NAME' => 'Account name', 'TOOLBAR_BUTTONS' => ['microphone', 'camera']], 'config' => ['startAudioMuted' => 5, 'disableEmail' => false]],
            'ui' => ['ACCENT1_COLOR' => '#222222'],
            'config' => ['startAudioMuted' => 7],
        ]]);
        $s = $this->conference()->settings();
        $this->assertSame('#222222', $s['ui']['ACCENT1_COLOR']); // Studio choice over the account snapshot over the theme
        $this->assertSame('Account name', $s['ui']['APP_NAME']);
        $this->assertSame(['microphone', 'camera'], $s['toolbar']); // the account's toolbar over the preset
        $this->assertArrayNotHasKey('TOOLBAR_BUTTONS', $s['ui']);
        $this->assertSame(7, $s['config']['startAudioMuted']);
        $this->assertFalse($s['config']['disableEmail']);
        $this->assertSame('kit', $s['configSource']); // kit.config.json sets Config Settings
        $this->conference()->saveHostChoice(['toolbar' => ['chat'], 'config' => ['startAudioMuted' => 9], 'configSource' => 'account']);
        $s = $this->conference()->settings();
        $this->assertSame(['chat'], $s['toolbar']);
        $this->assertSame(9, $s['config']['startAudioMuted']);
        $this->assertNull($this->conference()->configFor($s));
    }

    public function test_theme_colours_can_be_turned_off_in_kit_config_and_https_logos_are_used(): void
    {
        $this->writeKitConfig(['theme' => 'my-brand', 'useCase' => 'telehealth', 'brand' => ['name' => 'Acme', 'logo' => 'https://example.com/l.png'], 'conference' => ['themeColors' => false]]);
        $s = $this->conference()->settings();
        $this->assertFalse($s['themeColors']);
        $this->assertArrayNotHasKey('ACCENT1_COLOR', $s['ui']);
        $this->assertSame('https://example.com/l.png', $s['ui']['DEFAULT_LOGO_URL']);
        $this->writeKitConfig(['theme' => 'my-brand', 'useCase' => 'telehealth', 'brand' => ['name' => 'Acme', 'logo' => 'http://example.com/l.png']]);
        $this->assertArrayNotHasKey('DEFAULT_LOGO_URL', $this->conference()->settings()['ui']);
    }

    public function test_conference_endpoints_show_save_and_reset_the_host_choice(): void
    {
        $r = $this->getJson('/api/kit/host/conference', $this->signHost())->assertOk()
            ->assertPath('settings.toolbar', $this->config()->useCase()['conference']['toolbar'])->assertPath('settings.configSource', 'kit')->assertPath('mode', 'demo');
        $this->assertCount(count($this->config()->catalog()['conference']['toolbar']), $r->json('toolbar'));
        $this->assertSame(['toolbar', 'ui', 'config', 'meetingOptions', 'themeColors', 'configSource'], array_keys($r->json('settings')));
        $this->assertSame(['value', 'label'], array_slice(array_keys($r->json('toolbar.0')), 0, 2));
        $this->assertSame(['key', 'kind', 'label'], array_slice(array_keys($r->json('configOptions.0')), 0, 3));
        $this->postJson('/api/kit/host/conference', ['toolbar' => ['chat', 'bogus'], 'themeColors' => false, 'config' => ['customResolution' => '1080']], $this->signHost())
            ->assertOk()->assertPath('settings.toolbar', ['chat'])->assertPath('settings.themeColors', false)->assertPath('settings.config.customResolution', '1080');
        $this->postJson('/api/kit/host/conference/reset', [], $this->signHost())
            ->assertOk()->assertPath('settings.toolbar', $this->config()->useCase()['conference']['toolbar'])->assertPath('settings.themeColors', true);
    }

    public function test_empty_ui_and_config_are_json_objects(): void
    {
        $this->assertSame('{"ui":{},"config":{}}', json_encode(array_intersect_key($this->conference()->present(['toolbar' => [], 'ui' => [], 'config' => []]), ['ui' => 1, 'config' => 1])));
    }
}
