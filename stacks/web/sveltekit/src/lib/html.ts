// Raw <script> and <style> elements the pages write with {@html} (a .svelte file cannot hold them as text). Trusted
// markup only: the values are the kit's own (theme colours, page data as escaped JSON, script paths).

/** JSON for a <script type="application/json"> element: nothing in it can end the element. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** <script type="application/json" id="..."> with the value, for static/js/*.js. */
export function dataScript(id: string, value: unknown): string {
  return `<script type="application/json" id="${id}">${scriptJson(value)}</script>`;
}

/** <script src> for files in static/, with ?v=<build> so browsers fetch them again after each build. */
export function scriptTags(paths: string[], version: string): string {
  return paths.map((p) => `<script src="/${p}?v=${encodeURIComponent(version)}"></script>`).join('');
}

/** The theme's colour rules (CSS variables, hex colours only). */
export function styleTag(css: string): string {
  return `<style>${css}</style>`;
}

/** Light by default, dark with the system setting, and the switch's choice (data-scheme, kept on this device) over both. */
export const schemeScript = "<script>try{var s=localStorage.getItem('kit-scheme');if(s)document.documentElement.dataset.scheme=s}catch(e){}</script>";
