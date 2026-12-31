// Component tests: a kit context like the server makes it (src/server/page.ts), from the kit's own catalog.
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import catalog from '../../kit/catalog.json';
import type { KitContext, Payments, Theme, UseCase } from '../shared/types';
import { KIT } from '../app/kit-context';

export function kitContext(o: { theme?: string; useCase?: string; mode?: 'demo' | 'live'; payments?: Payments | null } = {}): KitContext {
  const theme = (catalog.themes as unknown as Theme[]).find((t) => t.key === (o.theme ?? 'clinic'))!;
  const useCase = (catalog.useCases as unknown as Record<string, UseCase>)[o.useCase ?? 'telehealth'];
  const pay = useCase.payment;
  const payments: Payments | null = o.payments !== undefined ? o.payments : pay
    ? { provider: 'test', mode: pay.mode, price: pay.price ?? null, currency: pay.currency ?? 'USD', label: pay.label ?? null } : null;
  const circle = '<circle cx="12" cy="12" r="10"></circle>';
  return {
    mode: o.mode ?? 'demo', appName: theme.name, theme, useCase,
    vars: { noun: useCase.session.noun, nounPlural: useCase.session.nounPlural, host: useCase.hostLabel.toLowerCase(), guest: useCase.guestLabel.toLowerCase() },
    timezone: 'UTC', hostCodeHint: (o.mode ?? 'demo') === 'demo' ? 'demo' : null,
    icons: Object.fromEntries([theme.icon, ...theme.featureIcons, ...theme.videoFeatureIcons, 'check', 'video', 'circle', 'shopping-bag', 'heart'].map((n) => [n, n === 'circle' ? circle : `<path d="${n}"></path>`])),
    payments, year: 2026,
  };
}

export function provideKit(o: Parameters<typeof kitContext>[0] = {}) {
  return { provide: KIT, useValue: kitContext(o) };
}

export function provideRoute(params: Record<string, string>, query: Record<string, string> = {}) {
  return { provide: ActivatedRoute, useValue: { snapshot: { paramMap: convertToParamMap(params), queryParamMap: convertToParamMap(query) } } };
}

/** A fake fetch answering by URL part ({ status, ...json }). */
export function answers(map: Record<string, unknown | ((init?: RequestInit) => unknown)>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const fn = async (url: string, init?: RequestInit) => {
    calls.push({ url: String(url), init });
    const key = Object.keys(map).find((k) => String(url).includes(k));
    let a: any = key ? map[key] : { status: 404, error: 'not_found', message: 'no fake' };
    if (typeof a === 'function') a = a(init);
    return new Response(JSON.stringify(a), { status: a?.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  };
  return { fn, calls };
}

/** Let fake fetches answer and Angular render (fetch is not tracked by whenStable). */
export async function settle(fixture: { whenStable(): Promise<unknown> }, rounds = 3) {
  for (let i = 0; i < rounds; i++) {
    await new Promise((r) => setTimeout(r));
    await fixture.whenStable();
  }
}
