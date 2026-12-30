{{-- The guest's meeting: public/js/visit.js asks the kit API for a join token and embeds the Meet Hour meeting. --}}
@extends('layout', ['title' => 'Video call'])

@section('content')
    <div class="page"><div class="wrap">
        <div id="visit"><p class="muted">Getting your {{ $page['vars']['noun'] }} ready…</p></div>
    </div></div>
@endsection

@push('scripts')
    <script src="{{ \App\Support\Asset::url('js/visit.js') }}"></script>
@endpush
