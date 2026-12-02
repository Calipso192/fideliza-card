/**
 * Servicio de Instalacion PWA Controlada - FidelizaCard
 * Responsabilidades:
 * - Capturar beforeinstallprompt y appinstalled evitando instalaciones duplicadas
 * - Mostrar aviso flotante con boton X dentro de la app (sin empujar el footer)
 * - Proveer triggerPwaInstall() para el boton permanente de descarga (flechita abajo)
 */

import { createElement, showToast, triggerHaptic } from '../utils/dom.js';

const KEY_PWA_INSTALLED = 'fideliza_pwa_installed';
const KEY_PWA_BANNER_DISMISSED = 'fideliza_pwa_banner_dismissed';

let deferredInstallPrompt = null;
let installInProgress = false;
let activeContainer = null;
let listenersBound = false;

export function isPwaAlreadyInstalled() {
  if (typeof window === 'undefined') {
    return false;
  }
  const isStandalone =
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true;
  if (isStandalone) {
    return true;
  }
  try {
    return localStorage.getItem(KEY_PWA_INSTALLED) === '1';
  } catch (e) {
    return false;
  }
}

function isBannerDismissed() {
  try {
    return localStorage.getItem(KEY_PWA_BANNER_DISMISSED) === '1';
  } catch (e) {
    return false;
  }
}

function markBannerDismissed() {
  try {
    localStorage.setItem(KEY_PWA_BANNER_DISMISSED, '1');
  } catch (e) {
    // Ignorar error de almacenamiento
  }
}

function removeExistingBanner() {
  const existing = document.querySelector('.pwa-install-floating');
  if (existing) {
    existing.remove();
  }
}

export function initPwaInstallListener() {
  if (listenersBound || typeof window === 'undefined') {
    return;
  }
  listenersBound = true;

  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    if (isPwaAlreadyInstalled() || installInProgress) {
      return;
    }
    deferredInstallPrompt = event;
    if (activeContainer) {
      renderInstallBanner(activeContainer);
    }
  });

  window.addEventListener('appinstalled', function () {
    deferredInstallPrompt = null;
    installInProgress = false;
    try {
      localStorage.setItem(KEY_PWA_INSTALLED, '1');
    } catch (e) {
      // Ignorar error de almacenamiento
    }
    removeExistingBanner();
    const headerBtn = document.querySelector('.btn-hero-install');
    if (headerBtn) {
      headerBtn.remove();
    }
    showToast('App instalada en tu dispositivo', 'success');
  });
}

export function triggerPwaInstall() {
  if (isPwaAlreadyInstalled()) {
    showToast('La app ya esta instalada en tu dispositivo', 'info');
    return;
  }
  if (installInProgress) {
    showToast('Instalacion en curso, espera unos segundos...', 'info');
    return;
  }
  if (!deferredInstallPrompt) {
    showToast('Abre el menu de tu navegador y elige "Instalar app" o "Agregar a pantalla"', 'info');
    return;
  }

  triggerHaptic(30);
  installInProgress = true;
  const promptEvent = deferredInstallPrompt;
  deferredInstallPrompt = null;

  promptEvent.prompt();
  promptEvent.userChoice
    .then(function (choiceResult) {
      if (choiceResult && choiceResult.outcome === 'accepted') {
        removeExistingBanner();
        showToast('Instalando aplicacion en segundo plano...', 'info');
      } else {
        installInProgress = false;
        showToast('Puedes instalarla cuando quieras desde la flechita arriba', 'info');
      }
    })
    .catch(function () {
      installInProgress = false;
    });
}

export function renderInstallBanner(container) {
  if (!container) {
    return;
  }
  activeContainer = container;

  if (isPwaAlreadyInstalled() || !deferredInstallPrompt || installInProgress || isBannerDismissed()) {
    return;
  }

  removeExistingBanner();

  const card = createElement('div', {
    className: 'floating-inapp-notice pwa-install-floating',
    role: 'status'
  });

  const textWrap = createElement('div', { className: 'floating-notice-text' });
  textWrap.appendChild(createElement('strong', {
    className: 'floating-notice-title',
    textContent: 'Instala tu tarjeta BLAP como App'
  }));
  textWrap.appendChild(createElement('span', {
    className: 'floating-notice-desc',
    textContent: 'Acceso directo desde tu pantalla sin abrir el navegador.'
  }));

  const actionsWrap = createElement('div', { className: 'floating-notice-actions' });
  const installBtn = createElement('button', {
    type: 'button',
    className: 'btn-primary floating-notice-cta',
    textContent: 'Instalar'
  });
  installBtn.addEventListener('click', function () {
    installBtn.disabled = true;
    installBtn.textContent = '...';
    triggerPwaInstall();
  });

  const closeBtn = createElement('button', {
    type: 'button',
    className: 'floating-notice-close',
    textContent: '✕',
    'aria-label': 'Cerrar aviso de instalacion'
  });
  closeBtn.addEventListener('click', function () {
    triggerHaptic(15);
    markBannerDismissed();
    card.remove();
  });

  actionsWrap.appendChild(installBtn);
  actionsWrap.appendChild(closeBtn);
  card.appendChild(textWrap);
  card.appendChild(actionsWrap);
  document.body.appendChild(card);
}
