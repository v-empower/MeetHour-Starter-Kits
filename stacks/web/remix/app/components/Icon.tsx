// A Feather icon the server rendered (app/.server/icons.ts) and the loader handed over: trusted markup from the catalog's
// icon names, never from what people type.
export default function Icon({ svg, className, hidden = false }: { svg: string; className?: string; hidden?: boolean }) {
  return <span className={className} aria-hidden={hidden ? 'true' : undefined} dangerouslySetInnerHTML={{ __html: svg }} />;
}
