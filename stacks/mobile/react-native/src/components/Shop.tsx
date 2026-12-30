// The shop (live shopping, fundraising: payment.mode "products"), on the home and visit screens: the kit's products
// (GET /api/kit/products), an order form (name, e-mail, quantity) that places the order (POST /api/kit/orders), and this
// device's orders with their status (GET /api/kit/orders/{id} with the order's token, kept in the keychain). Test
// payments are paid at once; with Stripe the app opens Checkout in the system browser and asks for the orders again
// when it comes back to the front.
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Image, Linking, Text, View } from 'react-native';
import { useFocusEffect } from '../nav';
import { useKit } from '../kit-context';
import { errorMessage, KitApiError, type Product } from '../api';
import { formatTime } from '../fill';
import {
  buyerPrefill, buyerProblem, clampQuantity, formatMoney, isTestPayments, MAX_QUANTITY, orderOutcome, ordersToRefresh,
  orderTotal, payCopy, shopCopy,
} from '../features';
import { forgetOrder, getOrderToken, listOrders, saveOrder, updateOrder, type SavedOrder } from '../storage';
import { useMounted } from '../hooks';
import { LoadProblem } from './problems';
import { Stepper } from './Stepper';
import { Alert, Badge, Button, Card, Field, H2, H3, Icon, ListRow, Loading, Muted } from './ui';

export function Shop({ prefill }: { prefill?: { name?: string | null; email?: string | null } | null }) {
  const { api, useCase: u, payments, t, theme, f } = useKit();
  const copy = shopCopy(u);
  const pay = payCopy(u);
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
  }, [loadProducts]);

  useFocusEffect(useCallback(() => {
    refreshOrders();
  }, [refreshOrders]));

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active' && away.current) refreshOrders();
    });
    return () => sub.remove();
  }, [refreshOrders]);

  function choose(product: Product) {
    setOpen(product.id);
    setQuantity(1);
    setError('');
    setNote('');
  }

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
      setOpen(null);
      if (out.kind === 'paid') {
        setNote(copy.ordered);
      } else if (out.kind === 'checkout') {
        setNote(pay.redirect);
        away.current = true;
        await Linking.openURL(out.url);
        if (mounted.current) setNote(pay.back);
      } else {
        setNote(pay.unpaid);
      }
    } catch (e) {
      if (mounted.current) setError(errorMessage(e));
    } finally {
      if (mounted.current) setBusy(false);
    }
  }

  async function check() {
    setRefreshing(true);
    await refreshOrders();
    if (mounted.current) setRefreshing(false);
  }

  const unpaid = ordersToRefresh(orders).length > 0;
  return (
    <View style={{ gap: 14 }} testID="shop">
      <H2>{f(copy.title)}</H2>
      {isTestPayments(payments) ? <Muted style={{ fontSize: 14 }}>{pay.test}</Muted> : null}
      {loadError ? <LoadProblem error={loadError} onRetry={loadProducts} /> : null}
      {note ? <Alert>{note}</Alert> : null}
      {products === null ? (loadError ? null : <Loading text="Loading…" />) : products.length === 0 ? <Muted>Nothing on offer right now.</Muted> : products.map((p) => (
        <Card key={p.id}>
          <View style={{ flexDirection: 'row', gap: 14, alignItems: 'flex-start' }}>
            {p.imageUrl ? (
              <Image source={{ uri: p.imageUrl }} style={{ width: 56, height: 56, borderRadius: 12, backgroundColor: t.surface }} accessibilityIgnoresInvertColors />
            ) : (
              <View style={{ width: 56, height: 56, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: t.primarySoft }}>
                <Icon name={theme.icon} color={t.link} />
              </View>
            )}
            <View style={{ flex: 1, gap: 2 }}>
              <H3>{p.name}</H3>
              {p.description ? <Muted style={{ fontSize: 15 }}>{p.description}</Muted> : null}
              <Text style={{ color: t.text, fontSize: 17, fontWeight: '700', marginTop: 2 }}>{formatMoney(p.price, p.currency)}</Text>
            </View>
          </View>
          {open === p.id ? (
            <View style={{ gap: 10 }}>
              {error ? <Alert tone="error">{error}</Alert> : null}
              <Field label={f(u.copy.book?.name || 'Your name')} value={name} onChangeText={setName} autoComplete="name" textContentType="name" maxLength={60} />
              <Field
                label={f(u.copy.book?.email || 'E-mail')}
                value={email}
                onChangeText={setEmail}
                autoComplete="email"
                textContentType="emailAddress"
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <Stepper label={copy.quantity} value={quantity} min={1} max={MAX_QUANTITY} onChange={setQuantity} />
              <Button
                testID={`buy-${p.id}`}
                title={`${copy.buy} · ${formatMoney(orderTotal(p.price, quantity), p.currency)}`}
                onPress={() => buy(p)}
                busy={busy}
              />
              <Button title="Cancel" variant="ghost" small onPress={() => setOpen(null)} disabled={busy} />
            </View>
          ) : (
            <Button title={copy.buy} variant="secondary" onPress={() => choose(p)} accessibilityLabel={`${copy.buy}: ${p.name}`} />
          )}
        </Card>
      ))}
      {orders.length ? (
        <Card>
          <H3>{copy.orders}</H3>
          {orders.map((o) => (
            <ListRow
              key={o.id}
              title={`${o.productName}${o.quantity > 1 ? ` × ${o.quantity}` : ''}`}
              subtitle={`${formatMoney(o.amount, o.currency)} · ${formatTime(o.createdAt)}`}
              right={<Badge tone={o.status === 'paid' ? 'live' : 'wait'}>{o.status === 'paid' ? pay.paid : pay.unpaid}</Badge>}
            />
          ))}
          {unpaid ? (
            <>
              <Muted style={{ fontSize: 14 }}>{pay.back}</Muted>
              <Button title="Refresh" small variant="ghost" icon="refresh-cw" onPress={check} busy={refreshing} />
            </>
          ) : null}
        </Card>
      ) : null}
    </View>
  );
}
