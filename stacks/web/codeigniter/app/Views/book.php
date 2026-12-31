<?php
// Booking: free times (one-to-one), a timetable (classes), registration (webinars) or the queue (support).
// public/js/book.js loads the times or sessions and sends the booking.
/** @var \CodeIgniter\View\View $this @var string $flow @var array $copy @var string $heading @var array $page */

use App\Libraries\Kit;

$fill   = static fn ($s, $extra = []) => Kit::fill($s, $extra);
$picker = in_array($flow, ['one_to_one', 'group', 'webinar'], true);
?>
<?= $this->extend('layout') ?>
<?= $this->section('content') ?>
<div class="page"><div class="wrap">
    <div class="page-head"><div><h1><?= e($heading) ?></h1><p class="muted" style="margin: 8px 0 0"><?= e($fill($copy['intro'] ?? '')) ?></p></div></div>
    <form id="book-form" class="<?= $picker ? 'layout-2' : '' ?>" novalidate>
        <?php if ($flow === 'one_to_one'): ?>
            <section class="card" aria-labelledby="slots-title">
                <h2 id="slots-title" style="font-size: 20px"><?= e($fill($copy['slots'] ?? '')) ?></h2>
                <div class="days" role="group" aria-label="Day" data-days></div>
                <div data-slots><p class="muted">Loading…</p></div>
                <p class="muted" style="margin-top: 12px; font-size: 14px">Times in <?= e($page['timezone']) ?>.</p>
            </section>
        <?php elseif ($flow === 'group' || $flow === 'webinar'): ?>
            <section class="card" aria-labelledby="sessions-title">
                <h2 id="sessions-title" style="font-size: 20px"><?= e($fill($page['vars']['nounPlural'])) ?></h2>
                <div data-sessions><p class="muted">Loading…</p></div>
            </section>
        <?php endif ?>
        <section class="card" aria-label="Your details" data-details<?= $picker ? '' : ' style="max-width: 560px"' ?>>
            <div class="field"><label for="name"><?= e($fill($copy['name'] ?? 'Your name')) ?></label><input class="input" id="name" name="name" autocomplete="name" required maxlength="60"></div>
            <div class="field"><label for="email"><?= e($fill($copy['email'] ?? 'E-mail')) ?></label><input class="input" id="email" name="email" type="email" autocomplete="email"<?= $flow !== 'queue' ? ' required' : '' ?>></div>
            <?php if (! empty($copy['notes'])): ?>
                <div class="field"><label for="notes"><?= e($fill($copy['notes'])) ?></label><textarea class="input" id="notes" name="notes" maxlength="500"></textarea></div>
            <?php endif ?>
            <button class="btn" type="submit" style="width: 100%"><?= e($fill($copy['submit'] ?? 'Book')) ?></button>
        </section>
    </form>
</div></div>
<?= $this->endSection() ?>
