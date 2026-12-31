<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Libraries\Kit;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\Support\KitTestCase;

/** Every page renders with the theme and the use case's texts. */
final class PagesTest extends KitTestCase
{
    /** All 18 use cases of the catalog (each flow, and the paid, shop, white-label and observer ones). */
    public static function useCases(): array
    {
        return array_map(fn ($k) => [$k], ['telehealth', 'booking', 'classroom', 'webinar', 'support', 'interviews', 'paid-sessions', 'sales-demos', 'town-hall',
            'virtual-tours', 'field-help', 'live-shopping', 'marketplace', 'citizen-services', 'team-meetings', 'fundraising', 'white-label', 'quality-review']);
    }

    #[DataProvider('useCases')]
    public function test_every_page_renders_for_each_use_case(string $key): void
    {
        $this->useCase($key);
        $u = Kit::useCase();
        $t = Kit::theme();
        $this->page('/')->assertOk()
            ->assertSee(e($t['texts']['text1']))->assertSee(e($t['texts']['features_title']))->assertSee(e($t['texts']['video_title']))
            ->assertSee('How it works')->assertSee(e(Kit::fill($u['copy']['cta'])))->assertSee('/themes/clinic.jpg')
            ->assertSee('Demo mode: sample data and a 10-minute test meeting')->assertSee('class="feather feather-')
            ->assertSee('/css/kit.css?v=')->assertSee('/js/kit.js?v=');
        $this->page('/book')->assertOk()->assertSee('<title>Book · Clinic</title>')->assertSee('id="book-form"')
            ->assertSee(e(Kit::fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title'])))->assertSee('/js/book.js');
        $this->page('/visit/b_abc/waiting?t=x')->assertOk()->assertSee('id="waiting"')->assertSee('id="kit-data"')->assertSee('/js/waiting.js');
        $this->page('/visit/b_abc?t=x')->assertOk()->assertSee('Getting your ' . $u['session']['noun'] . ' ready…')->assertSee('/js/visit.js');
        $this->page('/host')->assertOk()->assertSee('<title>Host dashboard · Clinic</title>')->assertSee('id="host"')->assertSee('/js/host.js');
        $this->page('/host/session/s_abc')->assertOk()->assertSee('Starting…')->assertSee('"role":"host"');
    }

    public function test_the_home_page_follows_kit_theme(): void
    {
        foreach (['education', 'events', 'fitness', 'legal'] as $key) {
            $this->theme($key);
            $t = Kit::theme();
            $this->page('/')->assertOk()->assertSee("/themes/$key.jpg")->assertSee(e($t['texts']['text1']))->assertSee('<title>' . e($t['name']) . '</title>');
        }
    }

    public function test_the_header_links_follow_the_use_case(): void
    {
        $this->page('/')->assertSee('href="/book">Book a video visit</a>')->assertSee('href="/host">Clinician</a>')
            ->assertSee('href="/book">Book a video visit →</a>');
        $this->useCase('webinar');
        $this->page('/')->assertSee('href="/host">Organiser</a>');
    }

    public function test_the_page_data_carries_the_texts_for_the_scripts(): void
    {
        $this->page('/host')->assertSee('"hint":"demo"')->assertSee('"hostLabel":"Clinician"')->assertSee('"title":"Clinician dashboard"');
        $this->page('/visit/b_1/waiting')->assertSee('"admit":true')->assertSee('"doneText":');
        $this->liveMode();
        $this->page('/host')->assertSee('"hint":null')->assertSee('"live":true')->assertDontSee('Demo mode: sample data');
    }

    public function test_page_data_cannot_break_out_of_its_script_element(): void
    {
        $this->writeKitConfig(['theme' => 'my-brand', 'useCase' => 'telehealth', 'brand' => ['name' => '</script><script>alert(1)</script>']]);
        $html = $this->page('/host')->assertOk()->body();
        $this->assertStringNotContainsString('<script>alert(1)', $html);
        $this->assertStringContainsString('&lt;/script&gt;&lt;script&gt;alert(1)', $html); // the title, escaped
    }

    public function test_demo_bookings_say_nothing_is_scheduled_ahead_and_live_hosts_see_scheduled_meetings(): void
    {
        $booked = Kit::useCase()['copy']['demo']['booked'];
        $this->assertStringStartsWith('Demo mode:', $booked);
        $this->page('/visit/b_1/waiting')->assertOk()->assertSee('"demoNote":"Demo mode: no Meet Hour account is connected')->assertDontSee('"demoNote":null');
        $this->page('/host')->assertSee('"scheduledLabel":"Scheduled on Meet Hour"');
        $this->liveMode();
        $this->page('/visit/b_1/waiting')->assertSee('"demoNote":null');
    }

    public function test_unknown_pages_are_themed_404s(): void
    {
        $this->page('/nowhere')->assertStatus(404)->assertSee('This page could not be found')->assertSee('class="brand"');
        $this->page('/visit/b_1/extra/path')->assertStatus(404);
    }

    public function test_a_missing_catalog_is_a_500_page_and_a_json_error(): void
    {
        $base = Kit::$base;
        Kit::$base = sys_get_temp_dir() . '/no-kit-here';
        Kit::flush();
        try {
            $this->page('/')->assertStatus(500)->assertSee('Something went wrong');
            $this->getJson('/api/kit/health')->assertStatus(500)->assertJson(['error' => 'server']);
        } finally {
            Kit::$base = $base;
            Kit::flush();
        }
    }
}
