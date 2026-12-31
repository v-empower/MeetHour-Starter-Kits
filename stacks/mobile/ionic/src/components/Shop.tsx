// The shop (live shopping, fundraising: payment.mode "products"), on the home and meeting screens: the kit's products
// (GET /api/kit/products), an order form (name, e-mail, quantity) that places the order (POST /api/kit/orders), and this
// device's orders with their status (GET /api/kit/orders/{id} with the order's token, kept on the device). Test
// payments are paid at once; with Stripe the app opens Checkout in the system browser and asks for the orders again
// when it comes back to the front.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useIonViewWillEnter } from '@ionic/react';
import { useKit } from '../KitContext';
import { errorMessage, KitApiError, type Product } from '../lib/api';
import { formatTime } from '../lib/fill';
import { buyerPrefill, buyerProblem, clampQuantity, formatMoney, MAX_QUANTITY, orderOutcome, ordersToRefresh } from '../lib/features';
import { shopModel, type ShopModel } from '../lib/screens';
import { forgetOrder, getOrderToken, listOrders, saveOrder, updateOrder, type SavedOrder } from '../lib/storage';
import { onAppState, openSystemBrowser } from '../lib/native';
import { useMounted } from '../hooks';
import { LoadProblem } from './problems';
import { Alert, Badge, Button, Card, Field, H2, H3, Ico, ListRow, Loading, Muted, Stepper } from './ui';
import { Img } from './Img';

export interface ShopViewProps {
  m: ShopModel; products: Product[] | null; themeIcon: string;
  open?: string | null; name?: string; email?: string; quantity?: number; busy?: boolean; refreshing?: boolean;
  error?: string; note?: string; orders?: SavedOrder[]; problem?: React.ReactNode;
  onChoose?: (p: Product) => void; onCancel?: () => void; onBuy?: (p: Product) => void; onRefresh?: () => void;
  onName?: (v: string) => void; onEmail?: (v: string) => void; onQuantity?: (v: number) => void;
}

export function ShopView({
  m, products, themeIcon, open = null, name = '', email = '', quantity = 1, busy, refreshing, error, note, orders = [], problem,
  onChoose, onCancel, onBuy, onRefresh, onName, onEmail, onQuantity,
}: ShopViewProps) {
  const noop = () => undefined;
  const unpaid = ordersToRefresh(orders).length > 0;
  return (
    <div className="kit-stack" data-testid="shop">
      <H2>{m.title}</H2>
      {m.testNotice ? <Muted small>{m.testNotice}</Muted> : null}
      {problem}
      {products === null ? (problem ? null : <Loading />) : products.length === 0 ? <Muted>Nothing on offer right now.</Muted> : products.map((p, i) => (
        <Card key={p.id}>
          <div className="kit-product">
            {p.imageUrl ? <Img className="kit-product__img" src={p.imageUrl} /> : <Ico name={themeIcon} />}
            <div className="kit-product__text">
              <H3>{m.items[i].name}</H3>
              {m.items[i].description ? <Muted>{m.items[i].description}</Muted> : null}
              <span className="kit-price">{m.items[i].price}</span>
            </div>
          </div>
          {open === p.id ? (
            <div className="kit-stack">
              {error ? <Alert tone="error">{error}</Alert> : null}
              <Field label={m.nameLabel} value={name} onChange={onName ?? noop} maxLength={60} autocomplete="name" />
              <Field label={m.emailLabel} value={email} onChange={onEmail ?? noop} type="email" inputMode="email" autocomplete="email" />
              <Stepper label={m.quantity} value={quantity} min={1} max={MAX_QUANTITY} onChange={onQuantity ?? noop} />
              <Button testId={`buy-${p.id}`} title={m.orderButton(p, quantity)} onClick={() => onBuy?.(p)} busy={busy} />
              <Button title="Cancel" variant="ghost" small onClick={onCancel} disabled={busy} />
            </div>
          ) : (
            <Button title={m.buy} variant="secondary" onClick={() => onChoose?.(p)} label={m.items[i].buyLabel} testId={`choose-${p.id}`} />
          )}
        </Card>
      ))}
      {/* After an order: right above the device's orders, where the person is looking. */}
      {note ? <Alert>{note}</Alert> : null}
      {orders.length ? (
        <Card testId="device-orders">
          <H3>{m.ordersTitle}</H3>
          {orders.map((o) => (
            <ListRow key={o.id} title={`${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ''}`} subtitle={`${formatMoney(o.amount, o.currency)} · ${formatTime(o.createdAt)}`}>
              <Badge tone={o.status === 'paid' ? 'live' : 'wait'}>{o.status === 'paid' ? m.paid : m.unpaid}</Badge>
            </ListRow>
          ))}
          {unpaid ? (
            <>
              <Muted small>{m.back}</Muted>
              <Button title="Refresh" small variant="ghost" iconName="refresh-cw" onClick={onRefresh} busy={refreshing} />
            </>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

export function Shop({ prefill }: { prefill?: { name?: string | null; email?: string | null } | null }) {
  const { api, useCase: u, payments, theme, apiBase } = useKit();
  const mounted = useMounted();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState(() => buyerPrefill(prefill).name);
  const [email, setEmail] = useState(() => buyerPrefill(prefill).email);
  const [quantity, setQuantity] = useState(1);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');
  const [orders, setOrders] = useState<SavedOrder[]>([]);
  // Stripe Checkout is open in the browser: ask for the orders again when the app is back in front.
  const away = useRef(false);

  // The booking's name and e-mail, once known (never over what the person typed).
  const prefillName = prefill?.name ?? '';
  const prefillEmail = prefill?.email ?? '';
  useEffect(() => {
    const p = buyerPrefill({ name: prefillName, email: prefillEmail });
    setName((v) => v || p.name);
    setEmail((v) => v || p.email);
  }, [prefillName, prefillEmail]);

  const loadProducts = useCallback(async () => {
    setLoadError(null);
    try {
      const r = await api.products();
      if (mounted.current) setProducts(r.products ?? []);
    } catch (e) {
      if (mounted.current) setLoadError(e);
    }
  }, [api, mounted]);

  const refreshOrders = useCallback(async () => {
    let list = await listOrders();
    if (mounted.current) setOrders(list);
    for (const o of ordersToRefresh(list)) {
      const token = await getOrderToken(o.id);
      if (!token) continue;
      try {
        const r = await api.getOrder(o.id, token);
        list = await updateOrder({ id: o.id, status: r.order.status });
      } catch (e) {
        // Gone from the kit server (a fresh store): forget it here too.
        if (e instanceof KitApiError && e.status === 404) {
          await forgetOrder(o.id);
          list = await listOrders();
        }
      }
    }
    if (!ordersToRefresh(list).length) away.current = false;
    if (mounted.current) setOrders(list);
  }, [api, mounted]);

  useEffect(() => {
    loadProducts();
    refreshOrders();
  }, [loadProducts, refreshOrders]);
  useIonViewWillEnter(() => {
    refreshOrders();
  });
  useEffect(() => onAppState(() => {
    if (away.current) refreshOrders();
  }), [refreshOrders]);

  async function buy(product: Product) {
    setError('');
    setNote('');
    const problem = buyerProblem({ name, email });
    if (problem) return setError(problem);
    setBusy(true);
    try {
      const r = await api.order({ productId: product.id, quantity: clampQuantity(quantity), name: name.trim(), email: email.trim() });
      const o = r.order;
      await saveOrder({
        id: o.id, productName: o.productName, quantity: o.quantity, amount: o.amount, currency: o.currency, status: o.status,
        createdAt: o.createdAt, buyerName: o.buyerName, buyerEmail: o.buyerEmail,
      }, r.orderToken);
      if (!mounted.current) return;
      setOrders(await listOrders());
      const out = orderOutcome(r);
      const copy = shopModel(u, payments, []);
      setOpen(null);
      if (out.kind === 'paid') {
        setNote(copy.ordered);
      } else if (out.kind === 'checkout') {
        setNote(copy.redirect);
        away.current = true;
        await openSystemBrowser(out.url);
        if (mounted.current) setNote(copy.back);
      } else {
        setNote(copy.unpaid);
      }
    } catch (e) {
      if (mounted.current) setError(errorMessage(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  return (
    <ShopView
      m={shopModel(u, payments, products ?? [])}
      products={products}
      themeIcon={theme.icon}
      open={open}
      name={name}
      email={email}
      quantity={quantity}
      busy={busy}
      refreshing={refreshing}
      error={error}
      note={note}
      orders={orders}
      problem={loadError ? <LoadProblem error={loadError} apiBase={apiBase} onRetry={loadProducts} /> : null}
      onChoose={(p) => {
        setOpen(p.id);
        setQuantity(1);
        setError('');
        setNote('');
      }}
      onCancel={() => setOpen(null)}
      onBuy={buy}
      onRefresh={async () => {
        setRefreshing(true);
        await refreshOrders();
        if (mounted.current) setRefreshing(false);
      }}
      onName={setName}
      onEmail={setEmail}
      onQuantity={setQuantity}
    />
  );
}
