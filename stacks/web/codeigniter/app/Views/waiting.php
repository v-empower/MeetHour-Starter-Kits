<?php
// Waiting room: shows the booking, checks the guest in, and opens the meeting when the host admits them (use cases
// with admit) or when it is time to join (the rest). public/js/waiting.js keeps it up to date.
/** @var \CodeIgniter\View\View $this */
?>
<?= $this->extend('layout') ?>
<?= $this->section('content') ?>
<div class="page"><div class="wrap">
    <div id="waiting"><p class="muted">Loading…</p></div>
</div></div>
<?= $this->endSection() ?>
