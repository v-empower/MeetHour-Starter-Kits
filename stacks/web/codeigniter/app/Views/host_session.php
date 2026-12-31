<?php
// The host's side of a session: joins as moderator (admits from the lobby, ends the meeting for everyone), or, at
// /host/session/{id}/observe, watches silently with the read-only ghost toolbar (quality review). public/js/visit.js.
/** @var \CodeIgniter\View\View $this */
?>
<?= $this->extend('layout') ?>
<?= $this->section('content') ?>
<div class="page"><div class="wrap">
    <div id="visit"><p class="muted">Starting…</p></div>
</div></div>
<?= $this->endSection() ?>
