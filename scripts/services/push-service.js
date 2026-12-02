/**
 * Servicio Web Push para Clientes - FidelizaCard
 * Responsabilidades:
 * - Solicitar permiso de notificaciones y suscribir al PushManager del navegador
 * - Sincronizar la suscripcion con Supabase (rpc_save_push_subscription)
 * - Mostrar boton tactil discreto para activar avisos de ofertas, cumpleanos y recordatorios
 * Reglas estrictas: Vanilla JS modular, cero dialogos nativos, maximo 300 lineas
 */

import { getSupabaseConfig } from '../config.js';
import { callRpc, isSupabaseConfigured } from './supabase-client.js';
import { createElement, showToast, triggerHaptic } from '../utils/dom.js';

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

function arrayBufferToBase64Url(buffer) {
  if (!buffer) {
    return '';
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function persistSubscription(cardCode, subscription) {
  if (!cardCode || !subscription) {
    return false;
  }
  const json = typeof subscription.toJSON === 'function' ? subscription.toJSON() : null;
  const endpoint = subscription.endpoint || (json ? json.endpoint : '');
  const p256dh = json && json.keys && json.keys.p256dh
    ? json.keys.p256dh
    : arrayBufferToBase64Url(subscription.getKey ? subscription.getKey('p256dh') : null);
  const auth = json && json.keys && json.keys.auth
    ? json.keys.auth
    : arrayBufferToBase64Url(subscription.getKey ? subscription.getKey('auth') : null);

  if (!endpoint || !p256dh || !auth) {
    return false;
  }

  await callRpc(
    'rpc_save_push_subscription',
    {
      p_card_code: cardCode,
      p_endpoint: endpoint,
      p_p256dh: p256dh,
      p_auth: auth
    },
    false
  );
  return true;
}

export async function subscribeCustomerToPush(cardCode) {
  if (!isPushSupported() || !isSupabaseConfigured() || !cardCode) {
    return false;
  }
  const cfg = getSupabaseConfig();
  if (!cfg.vapidPublicKey) {
    return false;
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return false;
  }

  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(cfg.vapidPublicKey)
    });
  }
  return await persistSubscription(cardCode, sub);
}

export async function syncExistingPushSubscription(cardCode) {
  if (!isPushSupported() || !isSupabaseConfigured() || !cardCode) {
    return;
  }
  if (Notification.permission !== 'granted') {
    return;
  }
  try {
    const cfg = getSupabaseConfig();
    if (!cfg.vapidPublicKey) {
      return;
    }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(cfg.vapidPublicKey)
      });
    }
    await persistSubscription(cardCode, sub);
  } catch (e) {
    // Sincronizacion silenciosa
  }
}

const FLOATING_HINT_DISMISSED_KEY = 'fideliza_floating_hint_dismissed';

export function openFloatingNotificationsGuideModal() {
  const existing = document.getElementById('floating-guide-modal');
  if (existing) {
    existing.remove();
  }

  const overlay = createElement('div', {
    id: 'floating-guide-modal',
    className: 'modal-overlay'
  });

  const dialog = createElement('div', { className: 'modal-dialog' });

  const header = createElement('div', { className: 'modal-header' });
  const title = createElement('h3', {
    className: 'modal-title',
    textContent: 'Activar notificaciones flotantes'
  });
  const closeBtn = createElement('button', {
    type: 'button',
    className: 'modal-close-btn',
    textContent: '✕',
    'aria-label': 'Cerrar guia'
  });
  header.appendChild(title);
  header.appendChild(closeBtn);

  const body = createElement('div', { className: 'modal-body' });
  const intro = createElement('p', {
    textContent: 'En algunos celulares Android las alertas flotantes vienen desactivadas por defecto. Activalas en 3 pasos:'
  });

  const stepsWrap = createElement('div', { className: 'guide-steps' });
  const steps = [
    'Manten presionado el icono de FidelizaCard en tu pantalla y toca "Informacion de la app" (o ve a Ajustes > Aplicaciones > FidelizaCard).',
    'Entra en la seccion "Notificaciones".',
    'Activa "Notificaciones flotantes" (y "Pantalla de bloqueo" si quieres verlas al instante).'
  ];

  for (let i = 0; i < steps.length; i++) {
    const stepEl = createElement('div', { className: 'guide-step' });
    const numEl = createElement('span', {
      className: 'guide-step-num',
      textContent: String(i + 1)
    });
    const textEl = createElement('span', { textContent: steps[i] });
    stepEl.appendChild(numEl);
    stepEl.appendChild(textEl);
    stepsWrap.appendChild(stepEl);
  }

  body.appendChild(intro);
  body.appendChild(stepsWrap);

  const actions = createElement('div', { className: 'modal-actions' });
  const okBtn = createElement('button', {
    type: 'button',
    className: 'btn-primary',
    textContent: 'Entendido'
  });
  actions.appendChild(okBtn);

  function closeModal() {
    triggerHaptic(20);
    overlay.remove();
  }

  closeBtn.addEventListener('click', closeModal);
  okBtn.addEventListener('click', closeModal);
  overlay.addEventListener('click', function (ev) {
    if (ev.target === overlay) {
      closeModal();
    }
  });

  dialog.appendChild(header);
  dialog.appendChild(body);
  dialog.appendChild(actions);
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
}

function renderFloatingHintIfNeeded(container) {
  if (!container) {
    return;
  }
  try {
    if (localStorage.getItem(FLOATING_HINT_DISMISSED_KEY) === '1') {
      return;
    }
  } catch (e) {
    // Ignorar error de almacenamiento
  }

  const existing = container.querySelector('.push-floating-hint');
  if (existing) {
    existing.remove();
  }

  const hint = createElement('div', { className: 'push-floating-hint' });
  const openBtn = createElement('button', {
    type: 'button',
    className: 'push-floating-hint-btn',
    textContent: '¿No ves tus avisos arriba? Activa notificaciones flotantes'
  });
  const dismissBtn = createElement('button', {
    type: 'button',
    className: 'push-floating-dismiss-btn',
    textContent: '✕',
    'aria-label': 'Ocultar aviso'
  });

  openBtn.addEventListener('click', function () {
    triggerHaptic(20);
    openFloatingNotificationsGuideModal();
  });

  dismissBtn.addEventListener('click', function () {
    triggerHaptic(15);
    try {
      localStorage.setItem(FLOATING_HINT_DISMISSED_KEY, '1');
    } catch (e) {
      // Ignorar error de almacenamiento
    }
    hint.remove();
  });

  hint.appendChild(openBtn);
  hint.appendChild(dismissBtn);
  container.appendChild(hint);
}

export function renderPushOptInBanner(container, cardCode) {
  if (!container || !cardCode || !isPushSupported() || !isSupabaseConfigured()) {
    return;
  }
  const cfg = getSupabaseConfig();
  if (!cfg.vapidPublicKey) {
    return;
  }
  if (Notification.permission === 'granted') {
    renderFloatingHintIfNeeded(container);
    return;
  }
  if (Notification.permission !== 'default') {
    return;
  }

  const existing = container.querySelector('.push-optin-card');
  if (existing) {
    existing.remove();
  }

  const card = createElement('div', { className: 'push-optin-card' });
  card.style.marginTop = '14px';
  card.style.padding = '12px 14px';
  card.style.borderRadius = '14px';
  card.style.background = 'var(--bg-surface, #efe8db)';
  card.style.display = 'flex';
  card.style.alignItems = 'center';
  card.style.justifyContent = 'space-between';
  card.style.gap = '10px';

  const textWrap = createElement('div');
  const title = createElement('strong', {
    textContent: 'Recibe ofertas y avisos de cumpleanos'
  });
  title.style.display = 'block';
  title.style.fontSize = '0.88rem';
  const desc = createElement('span', {
    textContent: 'Te avisaremos cuando tengas promos o regalos.'
  });
  desc.style.fontSize = '0.78rem';
  desc.style.opacity = '0.85';
  textWrap.appendChild(title);
  textWrap.appendChild(desc);

  const btn = createElement('button', {
    type: 'button',
    className: 'btn-primary',
    textContent: 'Activar'
  });
  btn.style.padding = '8px 14px';
  btn.style.fontSize = '0.82rem';
  btn.style.whiteSpace = 'nowrap';

  btn.addEventListener('click', function () {
    triggerHaptic(30);
    btn.disabled = true;
    btn.textContent = '...';
    subscribeCustomerToPush(cardCode)
      .then(function (ok) {
        if (ok) {
          showToast('Notificaciones activadas en este dispositivo', 'success');
          card.remove();
          openFloatingNotificationsGuideModal();
          renderFloatingHintIfNeeded(container);
        } else {
          showToast('No se activaron las notificaciones', 'warning');
          btn.disabled = false;
          btn.textContent = 'Activar';
        }
      })
      .catch(function () {
        showToast('No se pudo activar notificaciones', 'error');
        btn.disabled = false;
        btn.textContent = 'Activar';
      });
  });

  card.appendChild(textWrap);
  card.appendChild(btn);
  container.appendChild(card);
}
