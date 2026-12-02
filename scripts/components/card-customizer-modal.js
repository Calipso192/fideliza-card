/**
 * Modal de Personalizacion Visual y QR del Cliente - FidelizaCard
 * Responsabilidades:
 * - Mostrar el QR unico del cliente (cardCode) para que el cajero lo escanee desde /admin/
 * - Permitir al cliente elegir estilo de fondo de su tarjeta manteniendo la marca del local
 * Reglas estrictas: Vanilla JS modular, cero barras verticales, maximo 300 lineas
 */

import { qs, createElement, showToast, triggerHaptic } from '../utils/dom.js';
import { renderQRCode } from '../utils/qr-generator.js';
import { saveCardCustomization } from '../services/supabase-client.js';
import { getCachedPromotions, getCustomer } from '../services/storage-service.js';
import { buildNotificationSettingsSection } from '../services/push-service.js';

const CARD_PRESETS = [
  { id: 'classic', label: 'Clasico del Local', color: '#fffdf9' },
  { id: 'midnight', label: 'Nocturno VIP', color: '#1f2430' },
  { id: 'sunset', label: 'Terracota Calida', color: '#f9e6d8' },
  { id: 'mint', label: 'Menta Fresca', color: '#e6f4ee' }
];

export function openCustomerQrModal(customer, config) {
  const modalContainer = qs('#modal-container');
  if (!modalContainer || !customer) {
    return;
  }

  modalContainer.innerHTML = '';
  modalContainer.classList.remove('hidden');
  modalContainer.setAttribute('aria-hidden', 'false');

  const dialog = createElement('div', { className: 'modal-dialog' });
  dialog.addEventListener('click', function (e) {
    e.stopPropagation();
  });
  modalContainer.onclick = closeOverlayModal;

  const header = createElement('div', { className: 'modal-header' });
  header.appendChild(createElement('h3', {
    className: 'modal-title',
    textContent: 'Mi Código QR'
  }));
  header.appendChild(createElement('button', {
    type: 'button',
    className: 'modal-close-btn',
    textContent: '✕',
    'aria-label': 'Cerrar',
    onclick: closeOverlayModal
  }));

  const body = createElement('div', { className: 'modal-body customer-qr-body' });
  body.appendChild(createElement('p', {
    className: 'customer-qr-hint',
    textContent: 'Muestra este QR en caja o al mesero para sumar tu sello.'
  }));

  const canvasFrame = createElement('div', { className: 'customer-qr-frame' });
  const canvas = createElement('canvas', { width: '220', height: '220' });
  canvasFrame.appendChild(canvas);
  body.appendChild(canvasFrame);

  const codeBadge = createElement('p', {
    className: 'customer-qr-code-label',
    textContent: customer.cardCode || 'FC-LOCAL'
  });
  body.appendChild(codeBadge);

  dialog.appendChild(header);
  dialog.appendChild(body);
  modalContainer.appendChild(dialog);

  renderQRCode(canvas, customer.cardCode || 'FC-LOCAL');
}

export function openCardCustomizerModal(customer, onUpdated) {
  const modalContainer = qs('#modal-container');
  if (!modalContainer || !customer) {
    return;
  }

  modalContainer.innerHTML = '';
  modalContainer.classList.remove('hidden');
  modalContainer.setAttribute('aria-hidden', 'false');

  const current = customer.cardCustomization || { stylePreset: 'classic', accentHex: '' };
  let selectedPreset = current.stylePreset || 'classic';

  const dialog = createElement('div', { className: 'modal-dialog' });
  const header = createElement('div', { className: 'modal-header' });
  header.appendChild(createElement('h3', {
    className: 'modal-title',
    textContent: 'Estilo de Mi Tarjeta'
  }));
  header.appendChild(createElement('button', {
    type: 'button',
    className: 'modal-close-btn',
    textContent: '✕',
    onclick: closeOverlayModal
  }));

  const body = createElement('div', { className: 'modal-body' });
  body.appendChild(createElement('p', {
    className: 'customer-qr-hint',
    textContent: 'Elige el acabado de tu pase digital sin perder los sellos ni la marca del local.'
  }));

  const grid = createElement('div', { className: 'customizer-preset-grid' });

  function renderOptions() {
    grid.innerHTML = '';
    for (let i = 0; i < CARD_PRESETS.length; i++) {
      const item = CARD_PRESETS[i];
      const active = item.id === selectedPreset;
      const btn = createElement('button', {
        type: 'button',
        className: 'customizer-preset-btn' + (active ? ' active' : '')
      });
      const swatch = createElement('span', { className: 'customizer-swatch' });
      swatch.style.background = item.color;
      btn.appendChild(swatch);
      btn.appendChild(createElement('span', { textContent: item.label }));
      btn.addEventListener('click', function () {
        selectedPreset = item.id;
        triggerHaptic(25);
        renderOptions();
      });
      grid.appendChild(btn);
    }
  }

  renderOptions();
  body.appendChild(grid);

  const saveBtn = createElement('button', {
    type: 'button',
    className: 'btn-primary',
    textContent: 'Guardar Estilo',
    onclick: function () {
      saveCardCustomization({ stylePreset: selectedPreset, accentHex: '' }).then(function () {
        triggerHaptic(40);
        showToast('Estilo de tarjeta actualizado', 'success');
        closeOverlayModal();
        if (typeof onUpdated === 'function') {
          onUpdated();
        }
      });
    }
  });

  dialog.appendChild(header);
  dialog.appendChild(body);
  dialog.appendChild(saveBtn);
  modalContainer.appendChild(dialog);
}

export function getActivePromotions() {
  const promos = getCachedPromotions();
  if (!Array.isArray(promos) || promos.length === 0) {
    return [];
  }
  const nowMs = Date.now();
  const active = [];
  for (let i = 0; i < promos.length; i++) {
    const p = promos[i];
    if (!p) {
      continue;
    }
    if (p.ends_at && new Date(p.ends_at).getTime() <= nowMs) {
      continue;
    }
    active.push(p);
  }
  return active;
}

function formatRemainingTime(endsAt) {
  if (!endsAt) {
    return 'Vigente';
  }
  const diffMs = new Date(endsAt).getTime() - Date.now();
  if (diffMs <= 0) {
    return 'Vencida';
  }
  const totalMins = Math.ceil(diffMs / 60000);
  if (totalMins < 60) {
    return 'Vence en ' + totalMins + ' min';
  }
  const totalHours = Math.floor(totalMins / 60);
  if (totalHours < 24) {
    const remMins = totalMins % 60;
    return remMins > 0 ? 'Vence en ' + totalHours + ' h ' + remMins + ' m' : 'Vence en ' + totalHours + ' h';
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? 'Vence en ' + days + ' d ' + remHours + ' h' : 'Vence en ' + days + ' dias';
}

export function openPromotionsModal() {
  const modalContainer = qs('#modal-container');
  if (!modalContainer) {
    return;
  }

  modalContainer.innerHTML = '';
  modalContainer.classList.remove('hidden');
  modalContainer.setAttribute('aria-hidden', 'false');

  const dialog = createElement('div', { className: 'modal-dialog' });
  dialog.addEventListener('click', function (e) {
    e.stopPropagation();
  });
  modalContainer.onclick = closeOverlayModal;

  const header = createElement('div', { className: 'modal-header' });
  header.appendChild(createElement('h3', {
    className: 'modal-title',
    textContent: 'Ofertas y Avisos'
  }));
  header.appendChild(createElement('button', {
    type: 'button',
    className: 'modal-close-btn',
    textContent: '✕',
    'aria-label': 'Cerrar',
    onclick: closeOverlayModal
  }));

  const body = createElement('div', { className: 'modal-body' });
  const customer = getCustomer();
  const notifSettings = buildNotificationSettingsSection(customer ? customer.cardCode : '');
  if (notifSettings) {
    body.appendChild(notifSettings);
  }
  const active = getActivePromotions();

  if (active.length === 0) {
    body.appendChild(createElement('p', {
      className: 'customer-qr-hint',
      textContent: 'No tienes ofertas vigentes en este momento.'
    }));
  } else {
    const list = createElement('div', { className: 'promo-modal-list' });
    for (let i = 0; i < active.length; i++) {
      const promo = active[i];
      const item = createElement('div', { className: 'promo-modal-item' });
      const topRow = createElement('div', { className: 'promo-modal-top' });
      topRow.appendChild(createElement('strong', {
        className: 'promo-modal-title',
        textContent: promo.title || 'Oferta Especial'
      }));
      topRow.appendChild(createElement('span', {
        className: 'promo-modal-timer',
        textContent: formatRemainingTime(promo.ends_at)
      }));
      item.appendChild(topRow);
      if (promo.body) {
        item.appendChild(createElement('p', {
          className: 'promo-modal-body',
          textContent: promo.body
        }));
      }
      list.appendChild(item);
    }
    body.appendChild(list);
  }

  dialog.appendChild(header);
  dialog.appendChild(body);
  modalContainer.appendChild(dialog);
}

function closeOverlayModal() {
  const modalContainer = qs('#modal-container');
  if (!modalContainer) {
    return;
  }
  modalContainer.classList.add('hidden');
  modalContainer.setAttribute('aria-hidden', 'true');
  modalContainer.innerHTML = '';
}
