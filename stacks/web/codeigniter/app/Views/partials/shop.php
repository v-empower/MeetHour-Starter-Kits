<?php
// Shop panel (payment.mode "products": live shopping, fundraising): the buyer's name and e-mail, the products as cards
// (an icon tile, or the product's own picture when kit.config.json gives one), Buy, and this device's orders with
// their status. public/js/shop.js sends the orders. Test payments say so; Stripe opens its payment page.
// Rendered by App\Controllers\Pages for home.php (a page section) and visit.php (a compact card under the meeting).
/** @var array $shop @var bool $compact */

use App\Libraries\Icon;
use App\Libraries\Kit;
use App\Libraries\Money;

$fill     = static fn ($s, $extra = []) => Kit::fill($s, $extra);
$c        = $shop['copy'];
$shopData = ['copy' => $shop['copy'], 'pay' => $shop['pay'], 'provider' => $shop['provider'], 'vars' => $shop['vars']];
$quantity = $fill($c['quantity'] ?? 'Quantity');
?>
<section class="<?= $compact ? 'shop-panel card' : 'section shop-section' ?>" id="shop" aria-labelledby="shop-title" data-shop>
    <div class="<?= $compact ? '' : 'wrap' ?>">
        <div class="shop-head">
            <h2 id="shop-title"><?= e($fill($c['title'] ?? 'Shop')) ?></h2>
            <?php if ($shop['provider'] === 'test'): ?>
                <p class="pay-note"><?= Icon::svg('info', 16) ?><span><?= e($shop['pay']['test'] ?? 'Test payment: no money is taken.') ?></span></p>
            <?php endif ?>
        </div>
        <div class="shop">
            <form class="card shop-buyer" data-shop-buyer novalidate aria-label="Your details">
                <div class="field"><label for="shop-name">Your name</label><input class="input" id="shop-name" name="name" autocomplete="name" maxlength="60" required></div>
                <div class="field"><label for="shop-email">E-mail</label><input class="input" id="shop-email" name="email" type="email" autocomplete="email" required></div>
                <div data-shop-status aria-live="polite"></div>
            </form>
            <div class="products">
                <?php foreach ($shop['products'] as $p): ?>
                    <article class="card product" data-product="<?= e($p['id']) ?>">
                        <div class="product-top">
                            <span class="product-tile"><?php if ($p['imageUrl'] !== ''): ?><img src="<?= e($p['imageUrl']) ?>" alt=""><?php else: ?><?= Icon::svg('gift', 22) ?><?php endif ?></span>
                            <div class="product-body">
                                <h3><?= e($p['name']) ?></h3>
                                <?php if ($p['description'] !== ''): ?><p class="muted"><?= e($p['description']) ?></p><?php endif ?>
                            </div>
                        </div>
                        <div class="product-buy">
                            <strong class="price"><?= e(Money::format($p['price'], $p['currency'])) ?></strong>
                            <select class="input qty" id="qty-<?= e($p['id']) ?>" data-qty title="<?= e($quantity) ?>" aria-label="<?= e($quantity) ?>: <?= e($p['name']) ?>">
                                <?php for ($q = 1; $q <= 10; $q++): ?><option value="<?= $q ?>"><?= $q ?></option><?php endfor ?>
                            </select>
                            <button class="btn" type="button" data-buy="<?= e($p['id']) ?>"><?= e($fill($c['buy'] ?? 'Buy')) ?></button>
                        </div>
                    </article>
                <?php endforeach ?>
            </div>
        </div>
    </div>
</section>
<script type="application/json" id="kit-shop"><?= kit_json($shopData) ?></script>
