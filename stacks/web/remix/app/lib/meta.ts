// <title> and description for a page: "<page> · <app name>", from the root loader's frame.
import type { MetaDescriptor } from 'react-router';

type Match = { id: string; loaderData?: unknown } | undefined;

export function pageMeta(matches: Match[], title?: string): MetaDescriptor[] {
  const frame = matches.find((m) => m?.id === 'root')?.loaderData as { appName?: string; description?: string } | undefined;
  const app = frame?.appName ?? 'Meet Hour';
  return [{ title: title ? `${title} · ${app}` : app }, { name: 'description', content: frame?.description ?? '' }];
}
