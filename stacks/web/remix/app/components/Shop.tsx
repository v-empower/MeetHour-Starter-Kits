// Shop panel (payment.mode "products": live shopping, fundraising): the buyer's name and e-mail, the products as cards
// (an icon tile, or the product's own picture when kit.config.json gives one), Buy, and this device's orders with their
// status. Test payments are paid at once and say so; with Stripe the page moves to Stripe Checkout and comes back here
// (?checkout=order). This device keeps its orders (id + private order token) to show their status.
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api } from '../lib/client';
import { fillWith, formatMoney } from '../lib/fill';
import type { PublicOrder, ShopData } from '../lib/types';
import Icon from './Icon';

const KEY = 'kit-orders';

function kept(): { id: string; token: string }[] {
  try { return (JSON.parse(localStorage.getItem(KEY) ?? '[]') as { id: string; token: string }[]).filter((o) => o && o.id && o.token); } catch { return []; }
}

function keep(id: string, token: string) {
  const list = [{ id, token }, ...kept().filter((o) => o.id !== id)].slice(0, 5);
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* private mode */ }
}

export default function Shop({ shop, compact = false }: { shop: ShopData; compact?: boolean }) {
  const c = shop.copy;
  const f = (s?: string) => fillWith(s, shop.vars);
  const form = useRef<HTMLFormElement>(null);
  const [orders, setOrders] = useState<PublicOrder[]>([]);
  const [message, setMessage] = useState<ReactNode>(null);
  const [busy, setBusy] = useState('');
  const checks = useRef(0);

  /** Read this device's orders again (an unpaid Stripe order is checked with Stripe by the kit). */
  const refresh = useCallback(async () => {
    const found = await Promise.all(kept().map((o) => api<{ order: PublicOrder }>(`/api/kit/orders/${o.id}`, { headers: { 'X-Order-Token': o.token } }).then((r) => r.order).catch(() => null)));
    const list = found.filter(Boolean) as PublicOrder[];
    setOrders(list);
    const back = new URLSearchParams(window.location.search).get('checkout') === 'order';
    if (back && list.some((o) => o.status === 'unpaid')) {
      setMessage(<p className="muted" style={{ margin: '0 0 10px' }}>{shop.pay.back}</p>);
      if (checks.current++ < 15) setTimeout(refresh, 4000);
    } else if (back && list.length) {
      setMessage(<div className="alert" role="status">{f(c.ordered)}</div>);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  async function buy(productId: string) {
    const values = new FormData(form.current!);
    const name = String(values.get('name') ?? '').trim();
    const email = String(values.get('email') ?? '').trim();
    if (!name || !email) {
      setMessage(<div className="alert error" role="alert">{!name ? 'Please enter your name.' : 'Please enter your e-mail address.'}</div>);
      form.current!.querySelector<HTMLInputElement>(!name ? '#shop-name' : '#shop-email')?.focus();
      return;
    }
    const quantity = Number((document.getElementById(`qty-${productId}`) as HTMLSelectElement | null)?.value || 1);
    setBusy(productId);
    try {
      const r = await api<{ order: PublicOrder; orderToken: string; checkoutUrl?: string }>('/api/kit/orders', {
        method: 'POST',
        body: JSON.stringify({ productId, quantity, name, email, returnUrl: `${window.location.origin}${window.location.pathname}?checkout=order` }),
      });
      keep(r.order.id, r.orderToken);
      if (r.checkoutUrl) {
        setMessage(<p className="muted" style={{ margin: '0 0 10px' }}>{shop.pay.redirect}</p>);
        window.location.assign(r.checkoutUrl);
        return;
      }
      setOrders((list) => [r.order, ...list.filter((o) => o.id !== r.order.id)].slice(0, 5));
      setMessage(<div className="alert" role="status">{f(c.ordered)}</div>);
    } catch (e) {
      setMessage(<div className="alert error" role="alert">{(e as Error).message}</div>);
    }
    setBusy('');
  }

  const quantity = f(c.quantity ?? 'Quantity');
  return (
    <section className={compact ? 'shop-panel card' : 'section shop-section'} id="shop" aria-labelledby="shop-title" data-shop="">
      <div className={compact ? '' : 'wrap'}>
        <div className="shop-head">
          <h2 id="shop-title">{f(c.title ?? 'Shop')}</h2>
          {shop.provider === 'test' ? (
            <p className="pay-note"><Icon svg={shop.icons.info} /><span>{shop.pay.test ?? 'Test payment: no money is taken.'}</span></p>
          ) : null}
        </div>
        <div className="shop">
          <form className="card shop-buyer" ref={form} noValidate aria-label="Your details" onSubmit={(e) => e.preventDefault()}>
            <div className="field"><label htmlFor="shop-name">Your name</label><input className="input" id="shop-name" name="name" autoComplete="name" maxLength={60} required /></div>
            <div className="field"><label htmlFor="shop-email">E-mail</label><input className="input" id="shop-email" name="email" type="email" autoComplete="email" required /></div>
            <div aria-live="polite">
              {message}
              {orders.length ? (
                <div className="list order-list">
                  <strong>{f(c.orders ?? 'Orders')}</strong>
                  {orders.map((o) => (
                    <div className="order-row" key={o.id}>
                      <span className="who"><span>{`${o.productName} × ${o.quantity}`}</span><span className="muted">{formatMoney(o.amount, o.currency)}</span></span>
                      <span className={o.status === 'paid' ? 'badge live' : 'badge wait'}>{o.status === 'paid' ? shop.pay.paid : shop.pay.unpaid}</span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </form>
          <div className="products">
            {shop.products.map((p) => (
              <article className="card product" data-product={p.id} key={p.id}>
                <div className="product-top">
                  {p.imageUrl ? <span className="product-tile"><img src={p.imageUrl} alt="" /></span> : <Icon svg={shop.icons.gift} className="product-tile" />}
                  <div className="product-body">
                    <h3>{p.name}</h3>
                    {p.description ? <p className="muted">{p.description}</p> : null}
                  </div>
                </div>
                <div className="product-buy">
                  <strong className="price">{formatMoney(p.price, p.currency)}</strong>
                  <select className="input qty" id={`qty-${p.id}`} defaultValue="1" title={quantity} aria-label={`${quantity}: ${p.name}`}>
                    {Array.from({ length: 10 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
                  </select>
                  <button className="btn" type="button" data-buy={p.id} disabled={busy === p.id} onClick={() => buy(p.id)}>{f(c.buy ?? 'Buy')}</button>
                </div>
              </article>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
