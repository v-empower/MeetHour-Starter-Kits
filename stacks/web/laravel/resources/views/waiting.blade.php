{{-- Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases
     with admit) or when it is time to join (the rest). public/js/waiting.js keeps it up to date. --}}
@extends('layout', ['title' => 'Waiting room'])

@section('content')
    <div class="page"><div class="wrap">
        <div id="waiting"><p class="muted">Loading…</p></div>
    </div></div>
@endsection

@push('scripts')
    <script src="{{ \App\Support\Asset::url('js/waiting.js') }}"></script>
@endpush
