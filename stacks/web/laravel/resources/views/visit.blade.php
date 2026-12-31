{{-- The guest's meeting: public/js/visit.js asks the kit API for a join token and embeds the Meet Hour meeting (or
     shows the payment step while a paid booking is unpaid). Use cases that sell show the shop under the meeting. --}}
@extends('layout', ['title' => 'Video call'])

@section('content')
    <div class="page"><div class="wrap">
        <div id="visit"><p class="muted">Getting your {{ $page['vars']['noun'] }} ready…</p></div>
        @if ($shop)
            @include('partials.shop', ['shop' => $shop, 'compact' => true])
        @endif
    </div></div>
@endsection

@push('scripts')
    <script src="{{ \App\Support\Asset::url('js/visit.js') }}"></script>
@endpush
