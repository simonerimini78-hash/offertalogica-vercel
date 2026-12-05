/* OFFERTALOGICA_PUBLIC_V143 — scelta centrale assistenza/personalizzazione, una volta per sessione. */
(() => {
  'use strict';
  // La personalizzazione appartiene solo alla landing e al suo calcolatore.
  // Anche se un vecchio loader condiviso invoca il modulo altrove, non fare nulla.
  const home = location.pathname === '/' || location.pathname === '/index.html';
  if (!home || window.OLLandingAverageRecovery) return;
  const KEY = 'olLandingAverageRecoveryV143';
  // Lo stato V137 e' ambiguo (shown/cancelled anche dopo un occultamento).
  // Rimuoviamo solo quel record, per impedire ai vecchi loader di riattivarlo.
  try { sessionStorage.removeItem('olLandingAverageRecoveryV137'); } catch {}
  let memory = null, timer = null, config = null, prompt = null, scrim = null, pausedAt = 0, lastFocus = null;
  let ownVisible = false, pageSuspended = false, exposureReported = false;
  // V139 non interpreta gli indicatori V134–V137: non distinguono un rifiuto da un occultamento.
  // Una nuova classifica media inizializza autonomamente il recupero della versione corrente.
  function state() {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (raw) {
        const value = JSON.parse(raw);
        if (['pending', 'shown', 'cancelled'].includes(value.status) && Number.isFinite(value.due)) return value;
      }
    } catch {}
    return memory;
  }
  function save(status, due) {
    memory = { status, due };
    try { sessionStorage.setItem(KEY, JSON.stringify(memory)); } catch {}
  }
  function pending() { return state()?.status === 'pending'; }
  function hide() {
    if (prompt) { prompt.hidden = true; prompt.style.setProperty('display', 'none', 'important'); prompt.setAttribute('aria-hidden', 'true'); }
    if (scrim) scrim.hidden = true;
    if (ownVisible && lastFocus?.isConnected) lastFocus.focus?.({ preventScroll: true });
    ownVisible = false;
  }
  function stop() { if (timer !== null) clearInterval(timer); timer = null; }
  function cancel() {
    const current = state();
    if (current) save('cancelled', current.due);
    pausedAt = 0;
    hide(); stop();
  }
  function visibleBox(element) {
    if (!element || !element.isConnected) return false;
    for (let node = element; node; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (node.hidden || node.getAttribute('aria-hidden') === 'true' || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || Number(style.opacity) === 0) return false;
    }
    const rect = element.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || innerWidth;
    const vh = document.documentElement.clientHeight || innerHeight;
    return rect.width > 0 && rect.height > 0 && rect.right > 0 && rect.left < vw && rect.bottom > 0 && rect.top < vh;
  }
  function blocked() {
    // La barra Iubenda ha padding forzato via CSS anche quando e' vuota. Verificare
    // contenuto o comandi effettivamente presenti, non il rettangolo del wrapper.
    const cookieContent = document.querySelector('#iubenda-cs-banner .iubenda-cs-content');
    if (visibleBox(cookieContent) && [...cookieContent.querySelectorAll('button, a, .iubenda-banner-content, .iubenda-cs-rationale')].some(node =>
      visibleBox(node) && (node.matches('button, a') || node.textContent.trim()))) return true;
    return [...document.querySelectorAll('[aria-modal="true"], #tariffa-modal, #ol-menu-backdrop.is-open, .ol-mobile-menu-backdrop:not([hidden]), #guided-assistant-panel.is-open, #mobile-fast-help-backdrop:not([hidden])')]
      .some(element => element !== prompt && !element.closest('#iubenda-cs-banner') && visibleBox(element));
  }
  function panelReachable(panel) {
    if (!visibleBox(panel)) return false;
    const rect = panel.getBoundingClientRect();
    const vw = document.documentElement.clientWidth || innerWidth;
    const vh = document.documentElement.clientHeight || innerHeight;
    const left = Math.max(0, rect.left), right = Math.min(vw, rect.right);
    const top = Math.max(0, rect.top), bottom = Math.min(vh, rect.bottom);
    if (right <= left || bottom <= top) return false;
    // Controllare il vero hit-test delle azioni, non soltanto il display CSS.
    return [...panel.querySelectorAll('button')].some(button => {
      const r = button.getBoundingClientRect();
      const x = (r.left + r.right) / 2, y = (r.top + r.bottom) / 2;
      return x >= left && x < right && y >= top && y < bottom && button.contains(document.elementFromPoint(x, y));
    });
  }
  function returnToPersonalization() {
    const url = new URL('/index.html', location.origin);
    url.searchParams.set('landing', '0');
    url.searchParams.set('from', 'landing');
    url.searchParams.set('compare_start', 'average');
    url.searchParams.set('ol_personalize', '1');
    location.assign(url.toString());
  }
  function observe(action) { try { config?.observe?.(action); } catch {} }
  function getPrompt() {
    if (prompt) return prompt;
    prompt = config?.element?.() || document.getElementById('offers-personalize-prompt');
    if (!prompt) return null; // Solo il markup gia' esistente del calcolatore.
    prompt.classList.add('offers-personalize-prompt', 'ol-recovery-prompt');
    prompt.setAttribute('role', 'dialog');
    prompt.setAttribute('aria-modal', 'true');
    prompt.setAttribute('aria-label', prompt.querySelector('strong').textContent);
    prompt.hidden = true;
    // Fuori dai contenitori del calcolatore: resta visibile anche se la classifica viene nascosta.
    scrim = document.createElement('div');
    scrim.id = 'ol-recovery-scrim';
    scrim.setAttribute('aria-hidden', 'true');
    scrim.hidden = true;
    document.body.appendChild(scrim);
    document.body.appendChild(prompt);
    const css = document.createElement('style');
    css.textContent = `
      html body #ol-recovery-scrim[hidden]{display:none!important}
      html body #ol-recovery-scrim:not([hidden]){position:fixed;inset:0;z-index:11999;background:rgba(15,35,28,.50);touch-action:none}
      html body #offers-personalize-prompt.ol-recovery-prompt[hidden]{display:none!important}
      html body #offers-personalize-prompt.ol-recovery-prompt:not([hidden]){display:block!important;position:fixed!important;z-index:12000!important;top:50%!important;left:50%!important;bottom:auto!important;right:auto!important;transform:translate(-50%,-50%)!important;width:min(440px,calc(100% - 28px))!important;max-height:calc(100dvh - 28px)!important;overflow-y:auto!important;box-sizing:border-box!important;margin:0!important;padding:22px 18px 16px!important;box-shadow:0 24px 70px rgba(0,0,0,.32)!important;border:2px solid #166534!important;border-radius:18px!important;background:#fff!important;color:#163525!important;text-align:center!important}
      html body #offers-personalize-prompt.ol-recovery-prompt strong{display:block;margin:0 0 8px;font-size:clamp(21px,5vw,25px);font-weight:800;line-height:1.2;color:#14532d;text-align:center}
      html body #offers-personalize-prompt.ol-recovery-prompt .offers-personalize-copy{margin:0 0 16px;font-size:16px;line-height:1.4;color:#334155;text-align:center}
      html body #offers-personalize-prompt.ol-recovery-prompt .offers-personalize-actions{display:grid;grid-template-columns:1fr;gap:10px}
      html body #offers-personalize-prompt.ol-recovery-prompt .offers-personalize-actions button{display:flex;flex-direction:column;justify-content:center;align-items:center;gap:3px;min-height:64px;width:100%;margin:0;padding:12px;border-radius:12px;font-family:inherit;font-size:17px;font-weight:800;line-height:1.25;cursor:pointer;text-align:center;white-space:normal}
      html body #offers-personalize-prompt.ol-recovery-prompt .offers-personalize-actions button small{display:block;font-size:13px;font-weight:500;line-height:1.3}
      html body #offers-personalize-prompt.ol-recovery-prompt .offers-personalize-upload{border:1px solid #166534;background:linear-gradient(135deg,#166534,#16a34a);color:#fff;box-shadow:0 4px 12px rgba(22,163,74,.20);animation:none}
      html body #offers-personalize-prompt.ol-recovery-prompt .offers-personalize-callback{border:2px solid #166534;background:#f0fdf4;color:#14532d}
      html body #offers-personalize-prompt.ol-recovery-prompt .offers-personalize-continue{display:block;width:100%;min-height:44px;margin:9px 0 0;padding:8px 10px;border:0;background:transparent;color:#334155;font:inherit;font-size:15px;text-decoration:underline;text-underline-offset:3px;cursor:pointer}
      html body #offers-personalize-prompt.ol-recovery-prompt .offers-personalize-close{position:absolute;top:7px;right:9px;min-width:44px;min-height:44px;padding:0;border:0;background:transparent;color:#14532d;font:inherit;font-size:28px;line-height:1;cursor:pointer}
      html body #offers-personalize-prompt.ol-recovery-prompt button:focus-visible{outline:3px solid #14532d;outline-offset:3px}
      @media(max-height:520px){html body #offers-personalize-prompt.ol-recovery-prompt:not([hidden]){max-height:calc(100dvh - 16px)!important;padding:14px!important}}
    `;
    document.head.appendChild(css);
    prompt.querySelector('#offers-upload-bill').addEventListener('click', event => {
      if (event.isTrusted && ownVisible && document.visibilityState === 'visible') { if (!exposureReported) { exposureReported = true; observe("shown"); } observe("accepted"); }
      cancel();
      config?.accept?.();
    });
    prompt.querySelector('#offers-request-help').addEventListener('click', event => {
      if (event.isTrusted && ownVisible && document.visibilityState === 'visible') { if (!exposureReported) { exposureReported = true; observe("shown"); } }
      cancel(); config?.callback?.();
    });
    prompt.querySelector('#offers-dismiss-x').addEventListener('click', event => {
      if (event.isTrusted && ownVisible && document.visibilityState === 'visible') observe('closed');
      cancel(); config?.dismiss?.();
    });
    prompt.querySelector('#offers-keep-average').addEventListener('click', event => {
      if (event.isTrusted && ownVisible && document.visibilityState === 'visible') { if (!exposureReported) { exposureReported = true; observe("shown"); } observe("closed"); }
      cancel(); config?.dismiss?.();
    });
    return prompt;
  }
  function tick() {
    if (!document.body || pageSuspended || !config) return;
    let current = state();
    if (!current || !['pending','shown'].includes(current.status)) { hide(); stop(); return; }
    if (config?.ineligible?.()) { cancel(); return; }
    if (document.visibilityState !== 'visible' || blocked()) {
      if (!pausedAt) pausedAt = Date.now();
      hide();
      return;
    }
    if (pausedAt) {
      if (current.status === 'pending' && current.due > 0) save('pending', current.due + Date.now() - pausedAt);
      pausedAt = 0;
      current = state();
    }
    if (current.status === 'pending' && !current.due) {
      if (!visibleBox(config?.viewTarget?.())) return;
      save('pending', Date.now() + 25000);
      return;
    }
    if (current.status === 'pending' && Date.now() < current.due) { hide(); return; }
    const panel = getPrompt();
    if (!panel) return;
    if (!panel.isConnected || panel.parentNode !== document.body) document.body.appendChild(panel);
    if (!ownVisible) lastFocus = document.activeElement;
    if (scrim) scrim.hidden = false;
    panel.hidden = false;
    panel.style.setProperty('display', 'block', 'important');
    panel.setAttribute('aria-hidden', 'false');
    if (!panelReachable(panel)) { hide(); return; }
    const firstDisplay = !ownVisible;
    ownVisible = true;
    if (firstDisplay) panel.querySelector('#offers-upload-bill')?.focus({ preventScroll: true });
    if (current.status === 'pending') save('shown', current.due);
    if (!exposureReported) { exposureReported = true; observe('shown'); }
  }
  function resume() {
    if (!['pending','shown'].includes(state()?.status) || pageSuspended) return;
    if (timer === null) timer = setInterval(tick, 250);
    tick();
  }
  function arm() {
    if (!state()) save('pending', 0);
    resume();
  }
  function configure(options) { config = options; resume(); }
  window.OLLandingAverageRecovery = { arm, cancel, configure, resume, pending, active: pending, returnToPersonalization };
  if (home) {
    const params = new URLSearchParams(location.search);
    const hashParams = new URLSearchParams(String(location.hash || '').replace(/^#/, ''));
    if (['photo','pdf','manual'].includes(params.get('compare_start') || hashParams.get('compare_start')) || params.has('bill_input') || params.get('ol_personalize') === '1') cancel();
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') resume(); });
  window.addEventListener('pageshow', () => { pageSuspended = false; if (pending()) resume(); else hide(); });
  window.addEventListener('pagehide', () => { pageSuspended = true; if (state()?.status === 'shown') cancel(); else { hide(); stop(); } });
  window.addEventListener('popstate', resume);
  window.addEventListener('focus', resume);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && ownVisible) { event.preventDefault(); cancel(); config?.dismiss?.(); }
    if (event.key === 'Tab' && ownVisible && prompt) {
      const buttons = [...prompt.querySelectorAll('button:not([disabled])')];
      if (!buttons.length) return;
      const index = buttons.indexOf(document.activeElement);
      if (event.shiftKey && index <= 0) { event.preventDefault(); buttons[buttons.length - 1].focus(); }
      else if (!event.shiftKey && index === buttons.length - 1) { event.preventDefault(); buttons[0].focus(); }
    }
  });
  document.addEventListener('click', event => {
    if (!pending() && !ownVisible) return;
    const link = event.target?.closest?.('a[href]');
    if (!link) return;
    try {
      const url = new URL(link.href, location.href);
      if (url.origin === location.origin && (/^\/(carica-pdf|protezione-accesso)(\.html)?\/?$/.test(url.pathname) || ['photo','pdf','manual'].includes(url.searchParams.get('compare_start')) || url.searchParams.has('bill_input') || url.hash === '#business-panel')) cancel();
      if (url.origin !== location.origin && (/(^|\.)(switcho\.it|awin1\.com|tradedoubler\.com)$/i.test(url.hostname))) cancel();
    } catch {}
  }, true);
  // Anche il ritorno alla landing ripristina una sessione gia' armata, senza attendere una nuova classifica.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', resume, { once:true }); else resume();
})();
