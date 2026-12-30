{{-- Page frame: theme colours (light and dark), header with the brand and links, footer with credits (no "Video
     meetings by Meet Hour" line for white-label kits). --}}
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>{{ ! empty($title) ? $title.' · '.$appName : $appName }}</title>
    <meta name="description" content="{{ $description }}">
    {{-- Light by default, dark with the system setting, and the switch's choice (data-scheme) over both. --}}
    <style>{!! $themeCss !!}</style>
    <script>try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}</script>
    <link rel="stylesheet" href="{{ \App\Support\Asset::url('css/kit.css') }}">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="header">
    <div class="wrap">
        <a href="/" class="brand" aria-label="{{ $appName }}, home">
            <span class="brand-mark">@if (! empty($kitTheme['logo']))<img src="{{ $kitTheme['logo'] }}" alt="">@else{!! \App\Support\Icon::svg($kitTheme['icon'] ?? 'video', 20) !!}@endif</span>
            <span class="brand-name">{{ $appName }}</span>
        </a>
        <nav class="nav" aria-label="Main">
            <a href="/#how" class="hide-sm">How it works</a>
            @if ($bookLink)<a href="/book">{{ $bookLabel }}</a>@endif
            <a href="/host">{{ $kitUseCase['hostLabel'] }}</a>
            <button type="button" class="icon-btn" data-theme-toggle aria-label="Use dark mode" title="Use dark mode"><span aria-hidden="true">☾</span></button>
        </nav>
    </div>
</header>
<main id="main">@yield('content')</main>
<footer class="footer">
    <div class="wrap">
        <span>© {{ date('Y') }} {{ $appName }}{{ $mode === 'demo' ? ' · Demo mode' : '' }}</span>
        {{-- White-label kits name no video provider on their own pages. --}}
        @if (empty($kitUseCase['whiteLabel']))
            <span>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span>
        @else
            <span>Photo: Unsplash</span>
        @endif
    </div>
</footer>
@isset($page)
<script type="application/json" id="kit-data">@json($page)</script>
@endisset
<script src="{{ \App\Support\Asset::url('js/kit.js') }}"></script>
@stack('scripts')
</body>
</html>
