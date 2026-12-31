<?php
// Page frame: theme colours (light and dark), header with the brand and links, footer with credits (no "Video
// meetings by Meet Hour" line for white-label kits), the page data for public/js (#kit-data) and the scripts. Every
// page view extends it and fills the "content" section.
/**
 * @var \CodeIgniter\View\View $this
 * @var ?string $title @var string $appName @var string $description @var string $themeCss @var array $kitTheme
 * @var array $kitUseCase @var string $mode @var bool $bookLink @var string $bookLabel @var mixed $page @var list<string> $scripts
 */

use App\Libraries\Icon;

?>
<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title><?= e(! empty($title) ? $title . ' · ' . $appName : $appName) ?></title>
    <meta name="description" content="<?= e($description) ?>">
    <?php // Light by default, dark with the system setting, and the switch's choice (data-scheme) over both. ?>
    <style><?= $themeCss ?></style>
    <script>try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}</script>
    <link rel="stylesheet" href="<?= e(kit_asset('css/kit.css')) ?>">
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="header">
    <div class="wrap">
        <a href="/" class="brand" aria-label="<?= e($appName) ?>, home">
            <span class="brand-mark"><?php if (! empty($kitTheme['logo'])): ?><img src="<?= e($kitTheme['logo']) ?>" alt=""><?php else: ?><?= Icon::svg($kitTheme['icon'] ?? 'video', 20) ?><?php endif ?></span>
            <span class="brand-name"><?= e($appName) ?></span>
        </a>
        <nav class="nav" aria-label="Main">
            <a href="/#how" class="hide-sm">How it works</a>
            <?php if ($bookLink): ?><a href="/book"><?= e($bookLabel) ?></a><?php endif ?>
            <a href="/host"><?= e($kitUseCase['hostLabel']) ?></a>
            <button type="button" class="icon-btn" data-theme-toggle aria-label="Use dark mode" title="Use dark mode"><span aria-hidden="true">☾</span></button>
        </nav>
    </div>
</header>
<main id="main"><?= $this->renderSection('content') ?></main>
<footer class="footer">
    <div class="wrap">
        <span>© <?= date('Y') ?> <?= e($appName) ?><?= $mode === 'demo' ? ' · Demo mode' : '' ?></span>
        <?php // White-label kits name no video provider on their own pages. ?>
        <?php if (empty($kitUseCase['whiteLabel'])): ?>
            <span>Video meetings by <a href="https://meethour.io" rel="noopener">Meet Hour</a> · Photo: Unsplash</span>
        <?php else: ?>
            <span>Photo: Unsplash</span>
        <?php endif ?>
    </div>
</footer>
<?php if ($page !== null): ?>
<script type="application/json" id="kit-data"><?= kit_json($page) ?></script>
<?php endif ?>
<script src="<?= e(kit_asset('js/kit.js')) ?>"></script>
<?php foreach ($scripts as $script): ?>
<script src="<?= e(kit_asset($script)) ?>"></script>
<?php endforeach ?>
</body>
</html>
