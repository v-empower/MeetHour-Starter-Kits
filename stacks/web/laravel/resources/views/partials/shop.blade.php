{{-- Shop panel (payment.mode "products": live shopping, fundraising): the buyer's name and e-mail, the products as
     cards (an icon tile, or the product's own picture when kit.config.json gives one), Buy, and this device's orders
     with their status. public/js/shop.js sends the orders. Test payments say so; Stripe opens its payment page. --}}
@php
    $fill = fn ($s, $extra = []) => \App\Support\Kit::fill($s, $extra);
    $c = $shop['copy'];
    $shopData = ['copy' => $shop['copy'], 'pay' => $shop['pay'], 'provider' => $shop['provider'], 'vars' => $shop['vars']];
@endphp
<section class="{{ $compact ? 'shop-panel card' : 'section shop-section' }}" id="shop" aria-labelledby="shop-title" data-shop>
    <div class="{{ $compact ? '' : 'wrap' }}">
        <div class="shop-head">
            <h2 id="shop-title">{{ $fill($c['title'] ?? 'Shop') }}</h2>
            @if ($shop['provider'] === 'test')
                <p class="pay-note">{!! \App\Support\Icon::svg('info', 16) !!}<span>{{ $shop['pay']['test'] ?? 'Test payment: no money is taken.' }}</span></p>
            @endif
        </div>
        <div class="shop">
            <form class="card shop-buyer" data-shop-buyer novalidate aria-label="Your details">
                <div class="field"><label for="shop-name">Your name</label><input class="input" id="shop-name" name="name" autocomplete="name" maxlength="60" required></div>
                <div class="field"><label for="shop-email">E-mail</label><input class="input" id="shop-email" name="email" type="email" autocomplete="email" required></div>
                <div data-shop-status aria-live="polite"></div>
            </form>
            <div class="products">
                @foreach ($shop['products'] as $p)
                    <article class="card product" data-product="{{ $p['id'] }}">
                        <div class="product-top">
                            <span class="product-tile">@if ($p['imageUrl'] !== '')<img src="{{ $p['imageUrl'] }}" alt="">@else{!! \App\Support\Icon::svg('gift', 22) !!}@endif</span>
                            <div class="product-body">
                                <h3>{{ $p['name'] }}</h3>
                                @if ($p['description'] !== '')<p class="muted">{{ $p['description'] }}</p>@endif
                            </div>
                        </div>
                        <div class="product-buy">
                            <strong class="price">{{ \App\Support\Money::format($p['price'], $p['currency']) }}</strong>
                            <label class="sr-only" for="qty-{{ $p['id'] }}">{{ $fill($c['quantity'] ?? 'Quantity') }}: {{ $p['name'] }}</label>
                            <select class="input qty" id="qty-{{ $p['id'] }}" data-qty title="{{ $fill($c['quantity'] ?? 'Quantity') }}">
                                @for ($q = 1; $q <= 10; $q++)<option value="{{ $q }}">{{ $q }}</option>@endfor
                            </select>
                            <button class="btn" type="button" data-buy="{{ $p['id'] }}">{{ $fill($c['buy'] ?? 'Buy') }}</button>
                        </div>
                    </article>
                @endforeach
            </div>
        </div>
    </div>
</section>
<script type="application/json" id="kit-shop">@json($shopData)</script>
@push('scripts')
    <script src="{{ \App\Support\Asset::url('js/shop.js') }}"></script>
@endpush
