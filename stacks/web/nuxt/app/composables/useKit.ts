// The pages read the kit from its own API, like the mobile apps: GET /api/kit/config (theme, use case, payments ...) and
// GET /api/kit/products. On the server useFetch calls the Nitro route directly (no HTTP round trip).
import type { ConfigAnswer, PublicProduct } from '#shared/types/kit';

export async function useKit(): Promise<ConfigAnswer> {
  const { data, error } = await useFetch<ConfigAnswer>('/api/kit/config', { key: 'kit-config' });
  if (!data.value) throw createError({ statusCode: 500, statusMessage: error.value?.message || 'The kit settings could not be read.', fatal: true });
  return data.value;
}

/** The products of a use case that sells or takes gifts (live shopping, fundraising), else []. */
export async function useProducts(kit: ConfigAnswer): Promise<PublicProduct[]> {
  if (kit.payments?.mode !== 'products') return [];
  const { data } = await useFetch<{ products: PublicProduct[] }>('/api/kit/products', { key: 'kit-products' });
  return data.value?.products ?? [];
}
