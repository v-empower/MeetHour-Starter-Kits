(() => {
  const issues = [];
  const de = document.documentElement;
  if (de.scrollWidth > de.clientWidth + 1) issues.push({ kind: 'page scrolls sideways', by: de.scrollWidth - de.clientWidth });
  const name = el => {
    const parts = [];
    for (let e = el, i = 0; e && e !== document.body && i < 4; e = e.parentElement, i++) {
      let p = e.tagName.toLowerCase();
      if (e.classList.length) p += '.' + [...e.classList].slice(0, 2).join('.');
      parts.unshift(p);
    }
    return parts.join(' > ') + ' «' + (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40) + '»';
  };
  const isBox = (el, cs) =>
    (cs.backgroundColor !== 'rgba(0, 0, 0, 0)' && cs.backgroundColor !== 'transparent') ||
    parseFloat(cs.borderLeftWidth) > 0 || cs.backgroundImage !== 'none' ||
    /(hidden|clip)/.test(cs.overflowX) || /(card|chip|tag|btn|kit|field|pill|tabs|seg|res|step|fact|lang|uccard|note|bub|confirm|composer|export|dock|phead|stabs|side-menu|top-bar)/.test(el.className || '');
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('script,style,svg,noscript,.modal,[hidden],[aria-hidden="true"]')) continue;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.display === 'contents') continue;
    if (el.offsetParent === null && cs.position !== 'fixed') continue;
    if (/(auto|scroll)/.test(cs.overflowX) && /(auto|scroll)/.test(cs.overflowY)) continue; // its own scroller
    if (cs.textOverflow === 'ellipsis') continue; // intentional
    if (!isBox(el, cs)) continue;
    const dx = el.scrollWidth - el.clientWidth, dy = el.scrollHeight - el.clientHeight;
    const scrollX = /(auto|scroll)/.test(cs.overflowX), scrollY = /(auto|scroll)/.test(cs.overflowY);
    if (dx > 1 && !scrollX) issues.push({ kind: /(hidden|clip)/.test(cs.overflowX) ? 'clipped sideways' : 'spills sideways', by: dx, el: name(el) });
    if (dy > 2 && !scrollY) issues.push({ kind: /(hidden|clip)/.test(cs.overflowY) ? 'clipped below' : 'spills below', by: dy, el: name(el) });
    // child sticking out of a box (absolute children excluded)
    const r = el.getBoundingClientRect();
    for (const c of el.children) {
      const ccs = getComputedStyle(c);
      if (ccs.position === 'absolute' || ccs.position === 'fixed' || ccs.display === 'none') continue;
      const cr = c.getBoundingClientRect();
      if (cr.width && (cr.right > r.right + 1.5 || cr.left < r.left - 1.5) && !scrollX) issues.push({ kind: 'child sticks out', by: Math.round(Math.max(cr.right - r.right, r.left - cr.left)), el: name(c) });
    }
  }
  const seen = new Set();
  const uniq = issues.filter(i => { const k = i.kind + i.el; if (seen.has(k)) return false; seen.add(k); return true; });
  return { width: de.clientWidth, count: uniq.length, issues: uniq.slice(0, 25) };
})()
