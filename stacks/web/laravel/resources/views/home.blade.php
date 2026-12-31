{{-- Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action,
     the shop (use cases that sell or take gifts), the theme's two feature sections and "How it works". --}}
@extends('layout')

@php
    $t = $theme;
    $u = $useCase;
    $photo = preg_match('#^https?://#', $t['photo'] ?? '') ? $t['photo'] : '/'.ltrim($t['photo'] ?? '', '/');
    $fill = fn ($s, $extra = []) => \App\Support\Kit::fill($s, $extra);
@endphp

@section('content')
    <section class="hero" style="background-image: url({{ $photo }})">
        <div class="wrap">
            @if (\App\Support\Kit::mode() === 'demo')
                <span class="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span>
            @endif
            <div class="kicker">{{ $t['texts']['title'] }}</div>
            <h1>{{ $t['texts']['text1'] }}</h1>
            <p>{{ $t['texts']['text2'] }}</p>
            <div class="actions">
                <a class="btn" href="{{ $cta }}">{{ $fill($u['copy']['cta']) }} →</a>
                <a class="btn secondary" href="#how">How it works</a>
            </div>
        </div>
    </section>

    @if ($shop)
        @include('partials.shop', ['shop' => $shop, 'compact' => false])
    @endif

    <section class="section surface">
        <div class="wrap">
            <h2>{{ $t['texts']['features_title'] }}</h2>
            <p class="lead">{{ $t['texts']['features_text'] }}</p>
            <div class="grid3">
                @foreach ($t['texts']['features'] as $i => [$itemTitle, $itemText])
                    <article class="card">
                        <span class="ico">{!! \App\Support\Icon::svg($t['featureIcons'][$i] ?? 'check') !!}</span>
                        <h3>{{ $itemTitle }}</h3>
                        <p class="muted">{{ $itemText }}</p>
                    </article>
                @endforeach
            </div>
        </div>
    </section>

    <section class="section" id="how">
        <div class="wrap">
            <h2>How it works</h2>
            <p class="lead">{{ $u['summary'] }}</p>
            <div class="grid3">
                @foreach ($u['copy']['steps'] as $i => [$itemTitle, $itemText])
                    <article class="card">
                        <span class="step-no">{{ $i + 1 }}</span>
                        <h3>{{ $fill($itemTitle) }}</h3>
                        <p class="muted">{{ $fill($itemText) }}</p>
                    </article>
                @endforeach
            </div>
        </div>
    </section>

    <section class="section band">
        <div class="wrap">
            <h2>{{ $t['texts']['video_title'] }}</h2>
            <p class="lead">{{ $t['texts']['video_text'] }}</p>
            <div class="grid3">
                @foreach ($t['texts']['videofeatures'] as $i => [$itemTitle, $itemText])
                    <article class="card">
                        <span class="ico">{!! \App\Support\Icon::svg($t['videoFeatureIcons'][$i] ?? 'video') !!}</span>
                        <h3>{{ $itemTitle }}</h3>
                        <p>{{ $itemText }}</p>
                    </article>
                @endforeach
            </div>
            <div class="cta-row" style="margin-top: 32px">
                <p style="margin: 0">{{ $t['summary'] }}</p>
                <a class="btn" href="{{ $cta }}">{{ $fill($u['copy']['cta']) }}</a>
            </div>
        </div>
    </section>
@endsection
