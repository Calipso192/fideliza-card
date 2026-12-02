/**
 * Servicio de Instalacion PWA Controlada - FidelizaCard
 * Responsabilidades:
 * - Capturar beforeinstallprompt y appinstalled evitando instalaciones duplicadas
 * - Bloquear el boton tras el primer toque e informar al usuario mientras Android empaqueta la PWA
 * Reglas estrictas: Vanilla JS modular, cero dialogos nativos, maximo 300 lineas
 */

import { createElement, showToast, triggerHaptic } from '../utils/dom.js';

const KEY_PWA_INSTALLED = 'fideliza_pwa_installed';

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

function removeExistingBanner(container) {
  const target = container || activeContainer;
  if (!target) {
    return;
  }
  const existing = target.querySelector('.pwa-install-card');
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
    removeExistingBanner(activeContainer);
    showToast('FidelizaCard instalada en tu dispositivo', 'success');
  });
}

export function renderInstallBanner(container) {
  if (!container) {
    return;
  }
  activeContainer = container;

  if (isPwaAlreadyInstalled() || !deferredInstallPrompt || installInProgress) {
    return;
  }

  removeExistingBanner(container);

  const card = createElement('div', { className: 'pwa-install-card' });
  card.style.marginTop = '12px';
  card.style.padding = '12px 14px';
  card.style.borderRadius = '14px';
  card.style.background = 'var(--bg-surface, #efe8db)';
  card.style.display = 'flex';
  card.style.alignItems = 'center';
  card.style.justifyContent = 'space-between';
  card.style.gap = '10px';

  const textWrap = createElement('div');
  const title = createElement('strong', {
    textContent: 'Instala tu tarjeta como App'
  });
  title.style.display = 'block';
  title.style.fontSize = '0.88rem';
  const desc = createElement('span', {
    textContent: 'Acceso directo desde tu pantalla sin abrir el navegador.'
  });
  desc.style.fontSize = '0.78rem';
  desc.style.opacity = '0.85';
  textWrap.appendChild(title);
  textWrap.appendChild(desc);

  const btn = createElement('button', {
    type: 'button',
    className: 'btn-primary',
    textContent: 'Instalar App'
  });
  btn.style.padding = '8px 14px';
  btn.style.fontSize = '0.82rem';
  btn.style.whiteSpace = 'nowrap';

  btn.addEventListener('click', function () {
    if (installInProgress || !deferredInstallPrompt) {
      return;
    }
    triggerHaptic(30);
    installInProgress = true;
    btn.disabled = true;
    btn.textContent = 'Instalando...';
    desc.textContent = 'Android esta preparando la app (15-30s). No cierres ni vuelvas a pulsar.';

    const promptEvent = deferredInstallPrompt;
    deferredInstallPrompt = null;

    promptEvent.prompt();
    promptEvent.userChoice
      .then(function (choiceResult) {
        if (choiceResult && choiceResult.outcome === 'accepted') {
          showToast('Instalando aplicacion en segundo plano...', 'info');
        } else {
          installInProgress = false;
          card.remove();
          showToast('Instalacion cancelada', 'warning');
        }
      })
      .catch(function () {
        installInProgress = false;
        card.remove();
      });
  });

  card.appendChild(textWrap);
  card.appendChild(btn);
  container.appendChild(card);
}
