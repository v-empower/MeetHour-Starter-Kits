// Products a use case sells (live shopping) or gifts (fundraising): pick one, give a name and e-mail, pay (Stripe
// Checkout or test payments). Orders are remembered on this device with their private token so their status shows here.
import { Component, afterNextRender, booleanAttribute, inject, input, signal } from '@angular/core';
import { fillWith, formatMoney } from '../../shared/fill';
import type { Product } from '../../shared/types';
import { api } from '../api';
import { KIT } from '../kit-context';
import { Icon } from './icon';

interface Order { id: string; productName: string; quantity: number; amount: number; currency: string; status: 'unpaid' | 'paid' }
const KEY = 'kit-orders';

function saved(): { id: string; token: string }[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}

@Component({
  selector: 'kit-shop',
  imports: [Icon],
  host: { style: 'display: contents' },
  template: `
    @if (!products()) {
      @if (error()) {<div class="alert error" role="alert">{{ error() }}</div>}
    } @else {
      <section [class]="compact() ? 'shop compact' : 'shop'" aria-labelledby="shop-title">
        <h2 id="shop-title" [style.font-size]="compact() ? '20px' : null">{{ f(copy['title']) }}</h2>
        @if (provider === 'test') {<p class="pay-test" style="margin-top: 0">{{ f(pay['test']) }}</p>}
        <div class="products">
          @for (p of products(); track p.id) {
            <article [class]="picked()?.id === p.id ? 'product card picked' : 'product card'">
              <span class="ico" aria-hidden="true">@if (p.imageUrl) {<img [src]="p.imageUrl" alt="">} @else {<span kit-icon [name]="icon()"></span>}</span>
              <h3>{{ p.name }}</h3>
              @if (p.description) {<p class="muted">{{ p.description }}</p>}
              <div class="product-foot">
                <strong>{{ money(p.price, p.currency) }}</strong>
                <button class="btn small" (click)="picked.set(p)" [attr.aria-pressed]="picked()?.id === p.id">{{ f(copy['buy']) }}</button>
              </div>
            </article>
          }
        </div>
        @if (picked(); as p) {
          <form class="card order-form" (submit)="buy($event)">
            <h3>{{ p.name }} · {{ money(p.price, p.currency) }}</h3>
            <div class="order-fields">
              <div class="field"><label for="o-name">Your name</label><input class="input" id="o-name" name="name" required maxlength="60" [value]="name()" autocomplete="name"></div>
              <div class="field"><label for="o-email">E-mail</label><input class="input" id="o-email" name="email" type="email" required autocomplete="email"></div>
              <div class="field"><label for="o-qty">{{ f(copy['quantity']) }}</label><input class="input" id="o-qty" name="quantity" type="number" min="1" max="10" value="1"></div>
            </div>
            <div style="display: flex; gap: 10px; flex-wrap: wrap">
              <button class="btn" type="submit" [disabled]="busy()">{{ busy() && provider === 'stripe' ? f(pay['redirect']) : f(pay['button'], { amount: money(p.price, p.currency) }) }}</button>
              <button class="btn ghost" type="button" (click)="picked.set(null)">Cancel</button>
            </div>
          </form>
        }
        @if (error()) {<div class="alert error" role="alert">{{ error() }}</div>}
        @if (orders().length) {
          <div class="list" style="margin-top: 16px" aria-live="polite">
            @for (o of orders(); track o.id) {
              <div class="row">
                <span class="who"><strong>{{ o.productName }}{{ o.quantity > 1 ? ' × ' + o.quantity : '' }}</strong><span class="muted">{{ money(o.amount, o.currency) }}</span></span>
                <span [class]="o.status === 'paid' ? 'badge live' : 'badge wait'">{{ o.status === 'paid' ? f(pay['paid']) : f(pay['unpaid']) }}</span>
              </div>
            }
            @if (anyPaid()) {<p class="muted" style="margin: 0">{{ f(copy['ordered']) }}</p>}
          </div>
        }
      </section>
    }
  `,
})
export class Shop {
  /** The visit page's narrower layout. */
  readonly compact = input(false, { transform: booleanAttribute });
  /** The buyer's name when it is known (the visit page). */
  readonly name = input('');
  /** The icon of products without a photo: a heart for gifts (fundraising), a bag for products. */
  readonly icon = input('shopping-bag');
  private readonly kit = inject(KIT);
  protected readonly copy = this.kit.useCase.copy.shop ?? {};
  protected readonly pay = this.kit.useCase.copy.pay ?? {};
  protected readonly provider = this.kit.payments?.provider ?? 'test';
  protected readonly products = signal<Product[] | null>(null);
  protected readonly picked = signal<Product | null>(null);
  protected readonly orders = signal<Order[]>([]);
  protected readonly busy = signal(false);
  protected readonly error = signal('');
  protected readonly money = formatMoney;

  constructor() {
    afterNextRender(() => {
      api<{ products: Product[] }>('/api/kit/products').then((r) => this.products.set(r.products)).catch((e) => this.error.set(e.message));
      this.refreshOrders();
    });
  }

  protected f(text: string | undefined, vars: Record<string, string> = {}) { return fillWith(text, vars); }
  protected anyPaid() { return this.orders().some((o) => o.status === 'paid'); }

  private async refreshOrders() {
    const list = await Promise.all(saved().slice(-5).map((o) => api<{ order: Order }>(`/api/kit/orders/${o.id}`, { headers: { 'X-Order-Token': o.token } }).then((r) => r.order).catch(() => null)));
    this.orders.set(list.filter(Boolean).reverse() as Order[]);
  }

  protected async buy(e: Event) {
    e.preventDefault();
    const picked = this.picked();
    if (!picked) return;
    const form = new FormData(e.target as HTMLFormElement);
    this.busy.set(true);
    this.error.set('');
    try {
      const r = await api<{ order: Order; orderToken: string; checkoutUrl?: string }>('/api/kit/orders', {
        method: 'POST',
        body: JSON.stringify({ productId: picked.id, quantity: Number(form.get('quantity') || 1), name: form.get('name'), email: form.get('email'), returnUrl: window.location.href }),
      });
      try { localStorage.setItem(KEY, JSON.stringify([...saved(), { id: r.order.id, token: r.orderToken }].slice(-20))); } catch { /* private mode */ }
      if (r.checkoutUrl) { window.location.assign(r.checkoutUrl); return; }
      this.picked.set(null);
      await this.refreshOrders();
    } catch (err) {
      this.error.set((err as Error).message);
    }
    this.busy.set(false);
  }
}
