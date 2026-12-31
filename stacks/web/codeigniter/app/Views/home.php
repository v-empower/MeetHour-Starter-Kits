<?php
// Home: the theme's banner photo and texts (the same as the dashboard theme), the use case's call to action, the shop
// (use cases that sell or take gifts), the theme's two feature sections and "How it works".
/** @var \CodeIgniter\View\View $this @var array $theme @var array $useCase @var string $cta @var string $shopHtml */

use App\Libraries\Icon;
use App\Libraries\Kit;

$t     = $theme;
$u     = $useCase;
$photo = preg_match('#^https?://#', $t['photo'] ?? '') ? $t['photo'] : '/' . ltrim($t['photo'] ?? '', '/');
$fill  = static fn ($s, $extra = []) => Kit::fill($s, $extra);
?>
<?= $this->extend('layout') ?>
<?= $this->section('content') ?>
<section class="hero" style="background-image: url(<?= e($photo) ?>)">
    <div class="wrap">
        <?php if (Kit::mode() === 'demo'): ?>
            <span class="demo-ribbon">● Demo mode: sample data and a 10-minute test meeting</span>
        <?php endif ?>
        <div class="kicker"><?= e($t['texts']['title']) ?></div>
        <h1><?= e($t['texts']['text1']) ?></h1>
        <p><?= e($t['texts']['text2']) ?></p>
        <div class="actions">
            <a class="btn" href="<?= e($cta) ?>"><?= e($fill($u['copy']['cta'])) ?> →</a>
            <a class="btn secondary" href="#how">How it works</a>
        </div>
    </div>
</section>

<?= $shopHtml ?>

<section class="section surface">
    <div class="wrap">
        <h2><?= e($t['texts']['features_title']) ?></h2>
        <p class="lead"><?= e($t['texts']['features_text']) ?></p>
        <div class="grid3">
            <?php foreach ($t['texts']['features'] as $i => [$itemTitle, $itemText]): ?>
                <article class="card">
                    <span class="ico"><?= Icon::svg($t['featureIcons'][$i] ?? 'check') ?></span>
                    <h3><?= e($itemTitle) ?></h3>
                    <p class="muted"><?= e($itemText) ?></p>
                </article>
            <?php endforeach ?>
        </div>
    </div>
</section>

<section class="section" id="how">
    <div class="wrap">
        <h2>How it works</h2>
        <p class="lead"><?= e($u['summary']) ?></p>
        <div class="grid3">
            <?php foreach ($u['copy']['steps'] as $i => [$itemTitle, $itemText]): ?>
                <article class="card">
                    <span class="step-no"><?= $i + 1 ?></span>
                    <h3><?= e($fill($itemTitle)) ?></h3>
                    <p class="muted"><?= e($fill($itemText)) ?></p>
                </article>
            <?php endforeach ?>
        </div>
    </div>
</section>

<section class="section band">
    <div class="wrap">
        <h2><?= e($t['texts']['video_title']) ?></h2>
        <p class="lead"><?= e($t['texts']['video_text']) ?></p>
        <div class="grid3">
            <?php foreach ($t['texts']['videofeatures'] as $i => [$itemTitle, $itemText]): ?>
                <article class="card">
                    <span class="ico"><?= Icon::svg($t['videoFeatureIcons'][$i] ?? 'video') ?></span>
                    <h3><?= e($itemTitle) ?></h3>
                    <p><?= e($itemText) ?></p>
                </article>
            <?php endforeach ?>
        </div>
        <div class="cta-row" style="margin-top: 32px">
            <p style="margin: 0"><?= e($t['summary']) ?></p>
            <a class="btn" href="<?= e($cta) ?>"><?= e($fill($u['copy']['cta'])) ?></a>
        </div>
    </div>
</section>
<?= $this->endSection() ?>
