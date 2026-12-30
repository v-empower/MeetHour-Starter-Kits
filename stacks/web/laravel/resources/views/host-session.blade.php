{{-- The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone). --}}
@extends('layout', ['title' => 'Host'])

@section('content')
    <div class="page"><div class="wrap">
        <div id="visit"><p class="muted">Starting…</p></div>
    </div></div>
@endsection

@push('scripts')
    <script src="{{ \App\Support\Asset::url('js/visit.js') }}"></script>
@endpush
