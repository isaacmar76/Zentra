(function () {
  const APP_NAME = 'Zentra';
  const ACCENT = '#006C46';
  const DISMISS_KEY = 'zentra_pwa_banner_dismissed_at';

  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true;

  if (isStandalone()) return;

  const wasDismissedRecently = () => {
    try {
      const ts = Number(localStorage.getItem(DISMISS_KEY) || 0);
      return ts && (Date.now() - ts) < 1000 * 3600 * 12;
    } catch (_) {
      return false;
    }
  };

  let deferredPrompt = null;

  function removeBanner() {
    const el = document.getElementById('pwaInstallBanner');
    if (el) el.remove();
  }

  function showBanner({ title, subtitle, actionLabel, onAction }) {
    if (isStandalone() || wasDismissedRecently() || document.getElementById('pwaInstallBanner')) return;
    const bar = document.createElement('div');
    bar.id = 'pwaInstallBanner';
    bar.style.cssText = [
      'position:fixed',
      'left:12px',
      'right:12px',
      'bottom:14px',
      'z-index:9400',
      'max-width:460px',
      'margin:0 auto',
      'background:#FFFFFF',
      'border:1.5px solid #CBD5E1',
      'border-radius:16px',
      'padding:11px 13px',
      'box-shadow:0 12px 32px rgba(15,23,42,0.22)',
      'display:flex',
      'align-items:center',
      'gap:10px',
      'font-family:"Plus Jakarta Sans",Inter,sans-serif'
    ].join(';');

    bar.innerHTML = `
      <img src="img/icon-192.png" alt="${APP_NAME}" style="width:40px;height:40px;border-radius:10px;flex-shrink:0;object-fit:cover;">
      <div style="flex:1;min-width:0;">
        <div style="font-size:12.5px;font-weight:800;color:#0F172A;line-height:1.2;">${title}</div>
        <div style="font-size:11px;color:#475569;margin-top:2px;line-height:1.3;">${subtitle}</div>
      </div>
      ${actionLabel ? `<button type="button" id="pwaInstallActionBtn" style="background:${ACCENT};color:#FFFFFF;border:none;border-radius:10px;padding:8px 12px;font-size:11.5px;font-weight:800;cursor:pointer;white-space:nowrap;flex-shrink:0;">${actionLabel}</button>` : ''}
      <button type="button" id="pwaInstallCloseBtn" aria-label="Cerrar" style="background:#F1F5F9;color:#475569;border:none;width:26px;height:26px;border-radius:50%;font-size:13px;font-weight:800;cursor:pointer;flex-shrink:0;">✕</button>
    `;

    document.body.appendChild(bar);

    const btnClose = document.getElementById('pwaInstallCloseBtn');
    if (btnClose) {
      btnClose.onclick = () => {
        try { localStorage.setItem(DISMISS_KEY, String(Date.now())); } catch (_) {}
        removeBanner();
      };
    }

    const btnAct = document.getElementById('pwaInstallActionBtn');
    if (btnAct && typeof onAction === 'function') {
      btnAct.onclick = onAction;
    }
  }

  // 1. Android / Chrome / Edge: evento nativo beforeinstallprompt
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    showBanner({
      title: `Instala ${APP_NAME} como App`,
      subtitle: 'Acceso directo en tu pantalla de inicio en 1 toque.',
      actionLabel: '📲 Instalar',
      onAction: async () => {
        if (!deferredPrompt) return;
        deferredPrompt.prompt();
        try { await deferredPrompt.userChoice; } catch (_) {}
        deferredPrompt = null;
        removeBanner();
      }
    });
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    removeBanner();
  });

  // 2. iPhone / iPad Safari o WebView interno (WhatsApp / Instagram)
  window.addEventListener('load', () => {
    const ua = navigator.userAgent || '';
    const isInAppWebView = /WhatsApp|Instagram|FBAN|FBAV|Line\//i.test(ua);
    const isIOS = /iPhone|iPad|iPod/i.test(ua);

    if (isInAppWebView) {
      setTimeout(() => {
        showBanner({
          title: `Instala ${APP_NAME} en tu celular`,
          subtitle: 'Toca el menú ⋮ arriba y elige "Abrir en Chrome" o "Safari" para instalarla como App.',
          actionLabel: null
        });
      }, 1500);
    } else if (isIOS && !isStandalone()) {
      setTimeout(() => {
        showBanner({
          title: `Instala ${APP_NAME} en tu iPhone`,
          subtitle: 'Toca Compartir (⬆️) abajo y selecciona "Agregar a inicio".',
          actionLabel: null
        });
      }, 1800);
    }
  });
})();

