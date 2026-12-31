<?php

namespace Tests\Feature;

use App\Support\Kit;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** Every page renders with the theme and the use case's texts. */
class PagesTest extends TestCase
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
        $this->get('/')->assertOk()
            ->assertSee($t['texts']['text1'])->assertSee($t['texts']['features_title'])->assertSee($t['texts']['video_title'])
            ->assertSee('How it works')->assertSee(e(Kit::fill($u['copy']['cta'])), false)->assertSee('/themes/clinic.jpg', false)
            ->assertSee('Demo mode: sample data and a 10-minute test meeting')->assertSee('class="feather feather-', false)
            ->assertSee('/css/kit.css?v=', false)->assertSee('/js/kit.js?v=', false);
        $this->get('/book')->assertOk()->assertSee('<title>Book · Clinic</title>', false)->assertSee('id="book-form"', false)
            ->assertSee(e(Kit::fill($u['flow'] === 'queue' ? $u['copy']['cta'] : $u['copy']['book']['title'])), false)->assertSee('/js/book.js', false);
        $this->get('/visit/b_abc/waiting?t=x')->assertOk()->assertSee('id="waiting"', false)->assertSee('id="kit-data"', false)->assertSee('/js/waiting.js', false);
        $this->get('/visit/b_abc?t=x')->assertOk()->assertSee('Getting your '.$u['session']['noun'].' ready…')->assertSee('/js/visit.js', false);
        $this->get('/host')->assertOk()->assertSee('<title>Host dashboard · Clinic</title>', false)->assertSee('id="host"', false)->assertSee('/js/host.js', false);
        $this->get('/host/session/s_abc')->assertOk()->assertSee('Starting…')->assertSee('"role":"host"', false);
    }

    public function test_the_home_page_follows_kit_theme(): void
    {
        foreach (['education', 'events', 'fitness', 'legal'] as $key) {
            $this->theme($key);
            $t = Kit::theme();
            $this->get('/')->assertOk()->assertSee("/themes/$key.jpg", false)->assertSee(e($t['texts']['text1']), false)->assertSee('<title>'.e($t['name']).'</title>', false);
        }
    }

    public function test_the_header_links_follow_the_use_case(): void
    {
        $this->get('/')->assertSee('href="/book">Book a video visit</a>', false)->assertSee('href="/host">Clinician</a>', false)
            ->assertSee('href="/book">Book a video visit →</a>', false);
        $this->useCase('webinar');
        $this->get('/')->assertSee('href="/host">Organiser</a>', false);
    }

    public function test_the_page_data_carries_the_texts_for_the_scripts(): void
    {
        $this->get('/host')->assertSee('"hint":"demo"', false)->assertSee('"hostLabel":"Clinician"', false)->assertSee('"title":"Clinician dashboard"', false);
        $this->get('/visit/b_1/waiting')->assertSee('"admit":true', false)->assertSee('"doneText":', false);
        $this->liveMode();
        $this->get('/host')->assertSee('"hint":null', false)->assertSee('"live":true', false)->assertDontSee('Demo mode: sample data');
    }

    public function test_demo_bookings_say_nothing_is_scheduled_ahead_and_live_hosts_see_scheduled_meetings(): void
    {
        $booked = Kit::useCase()['copy']['demo']['booked'];
        $this->get('/visit/b_1/waiting')->assertOk()->assertSee('"demoNote":"Demo mode: no Meet Hour account is connected', false)
            ->assertDontSee('"demoNote":null', false);
        $this->assertStringStartsWith('Demo mode:', $booked);
        $this->get('/host')->assertSee('"scheduledLabel":"Scheduled on Meet Hour"', false);
        $this->liveMode();
        $this->get('/visit/b_1/waiting')->assertSee('"demoNote":null', false);
    }

    public function test_no_host_or_observer_token_without_the_host_code(): void
    {
        $session = $this->getJson('/api/kit/host/overview', $this->signHost())->json('upcoming.0.session.id');
        $this->postJson("/api/kit/host/sessions/$session/join")->assertStatus(401)->assertJson(['error' => 'host_auth']);
        $this->postJson("/api/kit/host/sessions/$session/join", [], ['X-Host-Code' => 'wrong'])->assertStatus(401);
        $this->useCase('quality-review');
        $this->postJson("/api/kit/host/sessions/$session/observe")->assertStatus(401);
    }

    public function test_unknown_pages_are_themed_404s(): void
    {
        $this->get('/nowhere')->assertNotFound()->assertSee('This page could not be found')->assertSee('class="brand"', false);
    }
}
