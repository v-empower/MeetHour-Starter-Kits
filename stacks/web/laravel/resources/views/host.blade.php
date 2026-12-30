{{-- Host dashboard: sign in with the host code, see who is waiting and admit them, start a session as host, add
     sessions, Meeting settings, webhooks, contacts and recordings. public/js/host.js runs it. --}}
@extends('layout', ['title' => 'Host dashboard'])

@section('content')
    <div class="page"><div class="wrap">
        <div id="host"><p class="muted">Loading…</p></div>
    </div></div>
@endsection

@push('scripts')
    <script src="{{ \App\Support\Asset::url('js/host.js') }}"></script>
@endpush
