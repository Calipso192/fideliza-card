/**
 * Servicio Web Push para Clientes - FidelizaCard / BLAP
 * Responsabilidades:
 * - Solicitar permiso de notificaciones y suscribir al PushManager del navegador
 * - Sincronizar la suscripcion con Supabase (rpc_save_push_subscription)
 * - Mostrar aviso flotante con boton X al activar tarjeta y seccion permanente en el area de notificaciones
 */

import { getSupabaseConfig } from '../config.js';
import { callRpc, isSupabaseConfigured } from './supabase-client.js';
import { createElement, showToast, triggerHaptic } from '../utils/dom.js';

const KEY_PUSH_PROMPT_DISMISSED = 'fideliza_push_prompt_dismissed';

export function isPushSupported() {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

function isPushPromptDismissed() {
  try {
    return localStorage.getItem(KEY_PUSH_PROMPT_DISMISSED) === '1';
  } catch (e) {
    return false;
  }
}

function markPushPromptDismissed() {
  try {
    localStorage.setItem(KEY_PUSH_PROMPT_DISMISSED, '1');
  } catch (e) {
    // Ignorar error de almacenamiento
  }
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
  header.appendChild(createElement('h3', {
    className: 'modal-title',
    textContent: 'Activar notificaciones flotantes'
  }));
  const closeBtn = createElement('button', {
    type: 'button',
    className: 'modal-close-btn',
    textContent: '✕',
    'aria-label': 'Cerrar guia'
  });
  header.appendChild(closeBtn);

  const body = createElement('div', { className: 'modal-body' });
  body.appendChild(createElement('p', {
    textContent: 'En algunos celulares Android las alertas flotantes vienen desactivadas por defecto. Activalas en 3 pasos:'
  }));

  const stepsWrap = createElement('div', { className: 'guide-steps' });
  const steps = [
    'Manten presionado el icono de BLAP en tu pantalla y toca "Informacion de la app" (o ve a Ajustes > Aplicaciones).',
    'Entra en la seccion "Notificaciones".',
    'Activa "Notificaciones flotantes" (y "Pantalla de bloqueo" si quieres verlas al instante).'
  ];

  for (let i = 0; i < steps.length; i++) {
    const stepEl = createElement('div', { className: 'guide-step' });
    stepEl.appendChild(createElement('span', {
      className: 'guide-step-num',
      textContent: String(i + 1)
    }));
    stepEl.appendChild(createElement('span', { textContent: steps[i] }));
    stepsWrap.appendChild(stepEl);
  }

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

export function renderPushOptInBanner(container, cardCode) {
  if (!cardCode || !isPushSupported() || !isSupabaseConfigured()) {
    return;
  }
  const cfg = getSupabaseConfig();
  if (!cfg.vapidPublicKey) {
    return;
  }
  if (Notification.permission !== 'default' || isPushPromptDismissed()) {
    return;
  }
  if (document.querySelector('.pwa-install-floating')) {
    return;
  }

  const existing = document.querySelector('.push-optin-floating');
  if (existing) {
    existing.remove();
  }

  const card = createElement('div', {
    className: 'floating-inapp-notice push-optin-floating',
    role: 'status'
  });

  const textWrap = createElement('div', { className: 'floating-notice-text' });
  textWrap.appendChild(createElement('strong', {
    className: 'floating-notice-title',
    textContent: 'Activa avisos de BLAP'
  }));
  textWrap.appendChild(createElement('span', {
    className: 'floating-notice-desc',
    textContent: 'Recibe ofertas, recordatorios y regalos de cumpleaños.'
  }));

  const actionsWrap = createElement('div', { className: 'floating-notice-actions' });
  const btn = createElement('button', {
    type: 'button',
    className: 'btn-primary floating-notice-cta',
    textContent: 'Activar'
  });

  btn.addEventListener('click', function () {
    triggerHaptic(30);
    btn.disabled = true;
    btn.textContent = '...';
    subscribeCustomerToPush(cardCode)
      .then(function (ok) {
        if (ok) {
          showToast('Notificaciones activadas en este dispositivo', 'success');
          card.remove();
        } else {
          showToast('Puedes activarlas luego desde la campanita', 'info');
          markPushPromptDismissed();
          card.remove();
        }
      })
      .catch(function () {
        showToast('No se pudo activar notificaciones', 'error');
        btn.disabled = false;
        btn.textContent = 'Activar';
      });
  });

  const closeBtn = createElement('button', {
    type: 'button',
    className: 'floating-notice-close',
    textContent: '✕',
    'aria-label': 'Cerrar aviso de notificaciones'
  });
  closeBtn.addEventListener('click', function () {
    triggerHaptic(15);
    markPushPromptDismissed();
    card.remove();
    showToast('Podras activarlas luego desde la campanita', 'info');
  });

  actionsWrap.appendChild(btn);
  actionsWrap.appendChild(closeBtn);
  card.appendChild(textWrap);
  card.appendChild(actionsWrap);
  document.body.appendChild(card);
}

export function buildNotificationSettingsSection(cardCode) {
  const box = createElement('div', { className: 'notif-settings-card' });
  if (!isPushSupported() || !isSupabaseConfigured()) {
    return null;
  }
  const cfg = getSupabaseConfig();
  if (!cfg.vapidPublicKey || !cardCode) {
    return null;
  }

  const perm = Notification.permission;
  const info = createElement('div', { className: 'notif-settings-info' });
  info.appendChild(createElement('strong', {
    className: 'notif-settings-title',
    textContent: perm === 'granted' ? 'Notificaciones activadas' : 'Avisos y notificaciones en este celular'
  }));
  info.appendChild(createElement('span', {
    className: 'notif-settings-desc',
    textContent:
      perm === 'granted'
        ? 'Si no ves las alertas arriba de tu pantalla, puedes habilitar avisos flotantes.'
        : perm === 'denied'
          ? 'Permiso bloqueado en tu navegador. Activalo desde la configuracion del sitio.'
          : 'Activa alertas para enterarte de promociones y tu regalo de cumpleaños.'
  }));
  box.appendChild(info);

  if (perm === 'default') {
    const activateBtn = createElement('button', {
      type: 'button',
      className: 'btn-primary notif-settings-btn',
      textContent: 'Activar notificaciones'
    });
    activateBtn.addEventListener('click', function () {
      activateBtn.disabled = true;
      activateBtn.textContent = '...';
      subscribeCustomerToPush(cardCode)
        .then(function (ok) {
          if (ok) {
            showToast('Notificaciones activadas', 'success');
            box.replaceWith(buildNotificationSettingsSection(cardCode));
          } else {
            showToast('No se activaron las notificaciones', 'warning');
            activateBtn.disabled = false;
            activateBtn.textContent = 'Activar notificaciones';
          }
        })
        .catch(function () {
          showToast('Error al activar notificaciones', 'error');
          activateBtn.disabled = false;
          activateBtn.textContent = 'Activar notificaciones';
        });
    });
    box.appendChild(activateBtn);
  } else {
    const guideBtn = createElement('button', {
      type: 'button',
      className: 'consent-link-btn notif-guide-link',
      textContent: 'Ver guia de notificaciones flotantes'
    });
    guideBtn.addEventListener('click', function () {
      triggerHaptic(20);
      openFloatingNotificationsGuideModal();
    });
    box.appendChild(guideBtn);
  }

  return box;
}
