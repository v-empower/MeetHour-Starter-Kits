'use client';
// Products a use case sells (live shopping) or gifts (fundraising): pick one, give a name and e-mail, pay (Stripe
// Checkout or test payments). Orders are remembered on this device with their private token so their status shows here.
import { useCallback, useEffect, useState } from 'react';
import Icon from './Icon';
import { api } from '@/lib/client';
import { fillWith, formatMoney } from '@/lib/fill';

interface Product { id: string; name: string; description: string; price: number; currency: string; imageUrl: string }
interface Order { id: string; productName: string; quantity: number; amount: number; currency: string; status: 'unpaid' | 'paid' }
const KEY = 'kit-orders';

function saved(): { id: string; token: string }[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}

export default function Shop({ copy, pay, provider, compact = false, prefill, icon = 'shopping-bag' }: {
  copy: Record<string, string>; pay: Record<string, string>; provider: 'stripe' | 'test'; compact?: boolean; prefill?: { name?: string; email?: string }; icon?: string;
}) {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [picked, setPicked] = useState<Product | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const f = (s?: string, v: Record<string, string> = {}) => fillWith(s, v);

  const refreshOrders = useCallback(async () => {
    const list = await Promise.all(saved().slice(-5).map((o) => api<{ order: Order }>(`/api/kit/orders/${o.id}`, { headers: { 'X-Order-Token': o.token } }).then((r) => r.order).catch(() => null)));
    setOrders(list.filter(Boolean).reverse() as Order[]);
  }, []);

  useEffect(() => {
    api<{ products: Product[] }>('/api/kit/products').then((r) => setProducts(r.products)).catch((e) => setError(e.message));
    refreshOrders();
  }, [refreshOrders]);

  async function buy(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!picked) return;
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      const r = await api<{ order: Order; orderToken: string; checkoutUrl?: string }>('/api/kit/orders', {
        method: 'POST',
        body: JSON.stringify({ productId: picked.id, quantity: Number(form.get('quantity') || 1), name: form.get('name'), email: form.get('email'), returnUrl: window.location.href }),
      });
      localStorage.setItem(KEY, JSON.stringify([...saved(), { id: r.order.id, token: r.orderToken }].slice(-20)));
      if (r.checkoutUrl) { window.location.assign(r.checkoutUrl); return; }
      setPicked(null);
      await refreshOrders();
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  if (!products) return error ? <div className="alert error" role="alert">{error}</div> : null;
  return (
    <section className={compact ? 'shop compact' : 'shop'} aria-labelledby="shop-title">
      <h2 id="shop-title" style={{ fontSize: compact ? 20 : undefined }}>{f(copy.title)}</h2>
      {provider === 'test' ? <p className="pay-test" style={{ marginTop: 0 }}>{f(pay.test)}</p> : null}
      <div className="products">
        {products.map((p) => (
          <article className={picked?.id === p.id ? 'product card picked' : 'product card'} key={p.id}>
            <span className="ico" aria-hidden="true">{p.imageUrl ? <img src={p.imageUrl} alt="" /> : <Icon name={icon} />}</span>
            <h3>{p.name}</h3>
            {p.description ? <p className="muted">{p.description}</p> : null}
            <div className="product-foot">
              <strong>{formatMoney(p.price, p.currency)}</strong>
              <button className="btn small" onClick={() => setPicked(p)} aria-pressed={picked?.id === p.id}>{f(copy.buy)}</button>
            </div>
          </article>
        ))}
      </div>
      {picked ? (
        <form className="card order-form" onSubmit={buy}>
          <h3>{picked.name} · {formatMoney(picked.price, picked.currency)}</h3>
          <div className="order-fields">
            <div className="field"><label htmlFor="o-name">Your name</label><input className="input" id="o-name" name="name" required maxLength={60} defaultValue={prefill?.name} autoComplete="name" /></div>
            <div className="field"><label htmlFor="o-email">E-mail</label><input className="input" id="o-email" name="email" type="email" required defaultValue={prefill?.email} autoComplete="email" /></div>
            <div className="field"><label htmlFor="o-qty">{f(copy.quantity)}</label><input className="input" id="o-qty" name="quantity" type="number" min={1} max={10} defaultValue={1} /></div>
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button className="btn" type="submit" disabled={busy}>{busy && provider === 'stripe' ? f(pay.redirect) : f(pay.button, { amount: formatMoney(picked.price, picked.currency) })}</button>
            <button className="btn ghost" type="button" onClick={() => setPicked(null)}>Cancel</button>
          </div>
        </form>
      ) : null}
      {error ? <div className="alert error" role="alert">{error}</div> : null}
      {orders.length ? (
        <div className="list" style={{ marginTop: 16 }} aria-live="polite">
          {orders.map((o) => (
            <div className="row" key={o.id}>
              <span className="who"><strong>{o.productName}{o.quantity > 1 ? ` × ${o.quantity}` : ''}</strong><span className="muted">{formatMoney(o.amount, o.currency)}</span></span>
              <span className={o.status === 'paid' ? 'badge live' : 'badge wait'}>{o.status === 'paid' ? f(pay.paid) : f(pay.unpaid)}</span>
            </div>
          ))}
          {orders.some((o) => o.status === 'paid') ? <p className="muted" style={{ margin: 0 }}>{f(copy.ordered)}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
