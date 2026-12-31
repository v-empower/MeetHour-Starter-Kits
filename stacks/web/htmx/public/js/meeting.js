// The embedded meeting, the only page script besides htmx. When htmx puts a meeting slot on the page ([data-meeting]
// with the join answer as JSON in data-join, see src/views/parts.js), this embeds the Meet Hour meeting there with the
// External API script (Kit.meeting in public/js/kit.js: configOverwrite.toolbarButtons = the join's toolbar, the jwt
// and apiKey).
// When the meeting ends or the person leaves, it loads the slot's leave fragment (guests) or opens its page (host).
// Before htmx swaps away what holds a meeting, the meeting is closed.
(function () {
  'use strict';
  const Kit = window.Kit;

  function mount(/** @type {Element} */ root) {
    const slots = root.matches && root.matches('[data-meeting]') ? [root] : Array.from(root.querySelectorAll ? root.querySelectorAll('[data-meeting]') : []);
    for (const slot of slots) {
      const holder = slot.parentElement;
      if (!holder) continue;
      const join = JSON.parse(slot.getAttribute('data-join') || '{}');
      const url = slot.getAttribute('data-leave-url') || '/';
      const target = slot.getAttribute('data-leave-target');
      const leave = () => {
        Kit.closeMeeting(holder);
        if (target) window.htmx.ajax('GET', url, { target, swap: 'innerHTML' });
        else location.href = url;
      };
      const problem = (/** @type {Error} */ e) => {
        Kit.closeMeeting(holder);
        holder.replaceChildren(Kit.joinProblem('script', e.message));
      };
      slot.replaceWith(Kit.meeting(join, leave, problem));
    }
  }

  document.addEventListener('htmx:load', (e) => mount(/** @type {CustomEvent} */ (e).detail.elt));
  document.addEventListener('htmx:beforeSwap', (e) => Kit.closeMeeting(/** @type {CustomEvent} */ (e).detail.target));
})();
