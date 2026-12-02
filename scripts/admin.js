/**
 * Orquestador del Panel Operativo de Caja - FidelizaCard (v2.2 PWA Dual)
 * Responsabilidades:
 * - Aplicar la paleta cromatica del negocio al iniciar el panel de caja
 * - Sincronizar identidad de marca e iconos vectoriales en botones operativos
 * - Gestionar navegacion entre 5 pestanas y emision de QR dinamico multi-sello
 * - Conectar despacho delivery, reposicion tactil y lanzador Demo pantalla completa
 * Reglas estrictas: Vanilla JS modular, cero barras verticales, maximo 300 lineas
 */

import { qs, qsa, createElement, showToast, triggerHaptic } from './utils/dom.js';
import { createUiIcon } from './utils/icons.js';
import { applyBusinessTheme } from './utils/theme-applier.js';
import { getBusinessConfig } from './config.js';
import { verifyCashierPin } from './services/storage-service.js';
import { isSupabaseConfigured, getStaffSession, signInStaff, createStaffTokenRemote } from './services/supabase-client.js';
import { renderQRCode } from './utils/qr-generator.js';
import {
  setupDeliveryDispatch,
  setupStampsRestore,
  setupCounterQr
} from './components/admin-ops.js';
import { renderAdminDemoSimulator } from './components/admin-demo-sim.js';
import { setupAdminScanner } from './components/admin-scanner.js';
import { setupAdminPromotions } from './components/admin-promotions.js';

const KEY_ADMIN_UNLOCKED = 'fideliza_admin_unlocked';
const KEY_ADMIN_PIN_ATTEMPTS = 'fideliza_admin_pin_attempts';
const KEY_ADMIN_PIN_LOCK = 'fideliza_admin_pin_lock';

let dynamicTimerInterval = null;
let selectedDynamicStamps = 1;

document.addEventListener('DOMContentLoaded', function () {
  registerAdminServiceWorker();
  if (isAdminUnlocked()) {
    initAdmin();
  } else {
    renderAdminPinGate();
  }
});

function registerAdminServiceWorker() {
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    });
  }
}

function isAdminUnlocked() {
  if (isSupabaseConfigured()) {
    return Boolean(getStaffSession());
  }
  try {
    return sessionStorage.getItem(KEY_ADMIN_UNLOCKED) === '1';
  } catch (e) {
    return false;
  }
}

function renderAdminPinGate() {
  applyBusinessTheme();
  const appRoot = qs('#admin-app');
  if (appRoot) {
    appRoot.classList.add('hidden');
  }

  const gate = createElement('div', {
    id: 'admin-pin-gate',
    className: 'admin-pin-gate'
  });
  const card = createElement('div', { className: 'admin-card admin-pin-card' });
  const usingSupabase = isSupabaseConfigured();
  const title = createElement('h2', {
    className: 'section-title',
    textContent: usingSupabase ? 'Iniciar Sesion de Caja' : 'Acceso a Caja'
  });
  const desc = createElement('p', {
    className: 'section-desc',
    textContent: usingSupabase
      ? 'Usa tu cuenta de personal autorizado del local.'
      : 'Ingresa el PIN de cajero para abrir el panel operativo.'
  });
  const form = createElement('form', { className: 'admin-form' });
  let emailInput = null;
  if (usingSupabase) {
    emailInput = createElement('input', {
      type: 'email',
      className: 'field-input',
      placeholder: 'Correo de caja / mesero',
      autocomplete: 'username',
      required: 'true'
    });
  }
  const input = createElement('input', {
    type: 'password',
    inputmode: usingSupabase ? 'text' : 'numeric',
    maxlength: usingSupabase ? '64' : '8',
    className: 'field-input',
    placeholder: usingSupabase ? 'Contrasena' : 'PIN de caja',
    autocomplete: usingSupabase ? 'current-password' : 'off',
    required: 'true'
  });
  const submitBtn = createElement('button', {
    type: 'submit',
    className: 'btn-primary',
    textContent: usingSupabase ? 'Entrar al Panel' : 'Desbloquear Caja'
  });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (usingSupabase && emailInput) {
      const emailVal = emailInput.value ? emailInput.value.trim() : '';
      const passVal = input.value ? input.value : '';
      signInStaff(emailVal, passVal)
        .then(function () {
          gate.remove();
          if (appRoot) {
            appRoot.classList.remove('hidden');
          }
          triggerHaptic(40);
          initAdmin();
        })
        .catch(function (err) {
          triggerHaptic(80);
          showToast(err && err.message ? err.message : 'Credenciales incorrectas', 'error');
        });
      return;
    }
    let lockUntil = 0;
    try {
      lockUntil = Number(sessionStorage.getItem(KEY_ADMIN_PIN_LOCK) || '0');
    } catch (err) {
      lockUntil = 0;
    }
    if (Date.now() < lockUntil) {
      const rem = Math.ceil((lockUntil - Date.now()) / 1000);
      showToast('Demasiados intentos. Espera ' + rem + 's', 'warning');
      return;
    }

    const val = input.value ? input.value.trim() : '';
    verifyCashierPin(val).then(function (ok) {
      if (ok) {
        try {
          sessionStorage.setItem(KEY_ADMIN_UNLOCKED, '1');
          sessionStorage.removeItem(KEY_ADMIN_PIN_ATTEMPTS);
          sessionStorage.removeItem(KEY_ADMIN_PIN_LOCK);
        } catch (err) {
          // Ignorar si sessionStorage esta bloqueado
        }
        gate.remove();
        if (appRoot) {
          appRoot.classList.remove('hidden');
        }
        triggerHaptic(40);
        initAdmin();
      } else {
        triggerHaptic(80);
        input.value = '';
        try {
          const attempts = Number(sessionStorage.getItem(KEY_ADMIN_PIN_ATTEMPTS) || '0') + 1;
          if (attempts >= 4) {
            sessionStorage.setItem(KEY_ADMIN_PIN_LOCK, String(Date.now() + 60000));
            sessionStorage.setItem(KEY_ADMIN_PIN_ATTEMPTS, '0');
            showToast('Panel bloqueado 60s por intentos fallidos', 'error');
          } else {
            sessionStorage.setItem(KEY_ADMIN_PIN_ATTEMPTS, String(attempts));
            showToast('PIN incorrecto (' + attempts + '/4)', 'error');
          }
        } catch (err) {
          showToast('PIN incorrecto', 'error');
        }
      }
    });
  });

  if (emailInput) {
    form.appendChild(emailInput);
  }
  form.appendChild(input);
  form.appendChild(submitBtn);
  card.appendChild(title);
  card.appendChild(desc);
  card.appendChild(form);
  gate.appendChild(card);
  document.body.appendChild(gate);
  input.focus();
}

function initAdmin() {
  applyBusinessTheme();
  renderBrandHeader();
  decorateAdminButtons();
  setupTabs();
  setupAdminScanner();
  setupAdminPromotions();
  setupDynamicQr();
  setupDeliveryDispatch(getBaseClientUrl);
  setupStampsRestore(getBaseClientUrl);
  setupCounterQr(getBaseClientUrl);
  renderAdminDemoSimulator(qs('#demo-sim-container'));
}

function decorateAdminButtons() {
  const previewLink = qs('#btn-preview-card');
  if (previewLink) {
    previewLink.innerHTML = '';
    previewLink.appendChild(createUiIcon('external', '', 14));
    previewLink.appendChild(createElement('span', { textContent: 'Ver Tarjeta' }));
  }

  const refreshBtn = qs('#btn-refresh-dynamic-qr');
  if (refreshBtn) {
    refreshBtn.innerHTML = '';
    refreshBtn.appendChild(createUiIcon('refresh', '', 17));
    refreshBtn.appendChild(createElement('span', { textContent: 'Renovar Codigo QR' }));
  }
}

function renderBrandHeader() {
  const config = getBusinessConfig();
  const bizName = config.name ? config.name : 'FidelizaCard';
  const initials = bizName.slice(0, 2).toUpperCase();

  const titleEl = qs('#header-business-name');
  if (titleEl) {
    titleEl.textContent = bizName;
  }

  const logoBadge = qs('#admin-logo-preview');
  if (!logoBadge) {
    return;
  }

  if (config.logo) {
    logoBadge.innerHTML = '';
    const img = document.createElement('img');
    img.src = config.logo.indexOf('http') === 0 ? config.logo : '../' + config.logo;
    img.alt = bizName;
    img.onerror = function () {
      logoBadge.innerHTML = '';
      logoBadge.appendChild(createElement('span', {
        className: 'admin-logo-fallback',
        textContent: initials
      }));
    };
    logoBadge.appendChild(img);
  } else {
    const fallback = logoBadge.querySelector('.admin-logo-fallback');
    if (fallback) {
      fallback.textContent = initials;
    }
  }
}

function setupTabs() {
  const tabButtons = qsa('.tab-btn');
  const tabContents = qsa('.tab-content');

  for (let i = 0; i < tabButtons.length; i++) {
    tabButtons[i].addEventListener('click', function () {
      const targetId = this.getAttribute('data-tab');

      for (let j = 0; j < tabButtons.length; j++) {
        tabButtons[j].classList.remove('active');
      }
      for (let k = 0; k < tabContents.length; k++) {
        tabContents[k].classList.remove('active');
        tabContents[k].classList.add('hidden');
      }

      this.classList.add('active');
      const activeContent = qs('#' + targetId);
      if (activeContent) {
        activeContent.classList.remove('hidden');
        activeContent.classList.add('active');
      }

      triggerHaptic(30);
    });
  }
}

function getBaseClientUrl() {
  const config = getBusinessConfig();
  if (config.appUrl) {
    let base = config.appUrl.trim();
    if (!base.endsWith('/')) {
      base = base + '/';
    }
    return base;
  }
  const loc = window.location;
  let path = loc.pathname;
  const adminIndexPos = path.indexOf('/admin/');
  if (adminIndexPos !== -1) {
    path = path.substring(0, adminIndexPos + 1);
  } else if (path.endsWith('/admin')) {
    path = path.substring(0, path.length - 5);
  } else if (path.indexOf('admin.html') !== -1) {
    path = path.replace('admin.html', '');
  }
  if (!path.endsWith('/')) {
    path = path + '/';
  }
  return loc.origin + path;
}

function setupDynamicQr() {
  const stampBtns = qsa('.dyn-stamp-btn');
  const generateBtn = qs('#btn-generate-dynamic-qr');
  const refreshBtn = qs('#btn-refresh-dynamic-qr');
  const qrBox = qs('#dynamic-qr-box');
  const canvas = qs('#dynamic-qr-canvas');
  const badge = qs('#dynamic-qr-badge');
  const timerEl = qs('#dynamic-qr-timer');

  for (let i = 0; i < stampBtns.length; i++) {
    stampBtns[i].addEventListener('click', function () {
      for (let j = 0; j < stampBtns.length; j++) {
        stampBtns[j].classList.remove('active');
      }
      this.classList.add('active');
      const val = parseInt(this.getAttribute('data-stamps'), 10);
      selectedDynamicStamps = isNaN(val) ? 1 : val;
      triggerHaptic(25);
      if (qrBox) {
        if (!qrBox.classList.contains('hidden')) {
          issueDynamicCode();
        }
      }
    });
  }

  async function issueDynamicCode() {
    if (!canvas) {
      return;
    }
    let expiresAt = Date.now() + 10 * 60 * 1000;
    let dynamicUrl = '';

    if (isSupabaseConfigured()) {
      try {
        const res = await createStaffTokenRemote('delivery', selectedDynamicStamps, 10);
        if (!res || !res.token) {
          throw new Error('No se pudo emitir el token');
        }
        expiresAt = res.expires_at ? new Date(res.expires_at).getTime() : expiresAt;
        dynamicUrl = getBaseClientUrl() + '?claim=' + encodeURIComponent(res.token);
      } catch (err) {
        showToast(err && err.message ? err.message : 'Error generando token seguro', 'error');
        return;
      }
    } else {
      const rand = Math.floor(1000 + Math.random() * 9000);
      const token = 'DYN-' + Date.now() + '-' + rand;
      dynamicUrl =
        getBaseClientUrl() +
        '?dyn=' +
        encodeURIComponent(token) +
        '&s=' +
        selectedDynamicStamps +
        '&exp=' +
        expiresAt;
    }

    renderQRCode(canvas, dynamicUrl);

    if (badge) {
      const label =
        selectedDynamicStamps === 1
          ? '+1 SELLO ACTIVO'
          : '+' + selectedDynamicStamps + ' SELLOS ACTIVOS';
      badge.textContent = label;
    }
    if (qrBox) {
      qrBox.classList.remove('hidden');
    }

    startDynamicCountdown(expiresAt, timerEl);
    triggerHaptic(45);
    showToast('QR dinamico generado (' + selectedDynamicStamps + ' sellos)', 'success');
  }

  if (generateBtn) {
    generateBtn.addEventListener('click', issueDynamicCode);
  }
  if (refreshBtn) {
    refreshBtn.addEventListener('click', issueDynamicCode);
  }
}

function startDynamicCountdown(expiresAt, timerEl) {
  if (dynamicTimerInterval) {
    clearInterval(dynamicTimerInterval);
    dynamicTimerInterval = null;
  }
  if (!timerEl) {
    return;
  }

  function updateTick() {
    const remainingMs = expiresAt - Date.now();
    if (remainingMs <= 0) {
      clearInterval(dynamicTimerInterval);
      dynamicTimerInterval = null;
      timerEl.textContent = 'Codigo caducado · Genera uno nuevo';
      timerEl.classList.add('expired');
      return;
    }
    const totalSec = Math.ceil(remainingMs / 1000);
    const mins = String(Math.floor(totalSec / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');
    timerEl.classList.remove('expired');
    timerEl.textContent = 'Valido por ' + mins + ':' + secs + ' min';
  }

  updateTick();
  dynamicTimerInterval = setInterval(updateTick, 1000);
}
