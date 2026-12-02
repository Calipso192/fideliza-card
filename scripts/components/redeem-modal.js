/**
 * Modal de Canje Blindado - FidelizaCard (v2.1)
 * Responsabilidades:
 * - Mostrar selector inicial de modalidad de canje (Caja con PIN o Delivery WhatsApp)
 * - Conectar con vistas secundarias de PIN, Slide-to-Confirm y Cupon Delivery
 * - Ejecutar el cierre de ciclo, sonido de celebracion y estado post-canje
 * Reglas estrictas: Vanilla JS modular, cero barras verticales, maximo 300 lineas
 */

import { qs, createElement, showToast, triggerHaptic } from '../utils/dom.js';
import { playRewardFanfare } from '../utils/sound-fx.js';
import { getConfig, claimRewardAndNewCycle, isDemoMode } from '../services/storage-service.js';
import { isSupabaseConfigured, syncCustomerFromBackend } from '../services/supabase-client.js';
import {
  buildDialogHeader,
  renderPinPadView,
  renderServerSalonRedeemView,
  renderDeliveryVoucherView
} from './redeem-views.js';

export function openRedeemModal(customer, onRedeemed) {
  const modalContainer = qs('#modal-container');
  if (!modalContainer) {
    return;
  }

  modalContainer.innerHTML = '';
  modalContainer.classList.remove('hidden');
  modalContainer.setAttribute('aria-hidden', 'false');

  renderModeSelector(modalContainer, customer, onRedeemed);
}

function closeRedeemModal() {
  const modalContainer = qs('#modal-container');
  if (!modalContainer) {
    return;
  }
  modalContainer.classList.add('hidden');
  modalContainer.setAttribute('aria-hidden', 'true');
  modalContainer.innerHTML = '';
}

function renderModeSelector(modalContainer, customer, onRedeemed) {
  const config = getConfig();
  modalContainer.innerHTML = '';

  const callbacks = {
    onClose: closeRedeemModal,
    onBack: function () {
      renderModeSelector(modalContainer, customer, onRedeemed);
    },
    onComplete: function (successMsg) {
      completeRedemption(onRedeemed, successMsg);
    },
    onVerifyRemote: function (btnEl) {
      verifyRemoteRedemption(btnEl, onRedeemed);
    }
  };

  const dialog = createElement('div', { className: 'modal-dialog' });
  const header = buildDialogHeader('Canjear Premio', closeRedeemModal);

  const body = createElement('div', { className: 'modal-body' });
  const rewardLine = createElement('p', {
    textContent: 'Premio listo: ' + config.rewardDescription
  });
  rewardLine.style.fontWeight = '700';
  rewardLine.style.color = 'var(--color-gold)';
  rewardLine.style.marginBottom = '8px';

  const infoLine = createElement('p', {
    textContent: 'Elige como deseas reclamar tu cortesia:'
  });

  body.appendChild(rewardLine);
  body.appendChild(infoLine);

  const optionsCol = createElement('div', {});
  optionsCol.style.display = 'flex';
  optionsCol.style.flexDirection = 'column';
  optionsCol.style.gap = '10px';

  const isRemoteMode = isSupabaseConfigured() && !isDemoMode();
  const salonBtn = createElement('button', {
    type: 'button',
    className: 'btn-primary',
    textContent: isRemoteMode ? 'Canjear en Caja (Mostrar QR)' : 'Validar en Caja (PIN Cajero)',
    onclick: function () {
      triggerHaptic(30);
      if (isRemoteMode) {
        renderServerSalonRedeemView(modalContainer, customer, callbacks);
      } else {
        renderPinPadView(modalContainer, callbacks);
      }
    }
  });
  optionsCol.appendChild(salonBtn);

  if (config.whatsappDelivery) {
    const deliveryBtn = createElement('button', {
      type: 'button',
      className: 'btn-primary',
      textContent: 'Canjear por Delivery WhatsApp',
      onclick: function () {
        triggerHaptic(30);
        renderDeliveryVoucherView(modalContainer, customer, callbacks);
      }
    });
    deliveryBtn.style.background = '#25d366';
    deliveryBtn.style.color = '#ffffff';
    deliveryBtn.style.boxShadow = '0 4px 12px rgba(37, 211, 102, 0.28)';
    optionsCol.appendChild(deliveryBtn);
  }

  dialog.appendChild(header);
  dialog.appendChild(body);
  dialog.appendChild(optionsCol);
  modalContainer.appendChild(dialog);
}

function completeRedemption(onRedeemed, successMsg) {
  if (isSupabaseConfigured() && !isDemoMode()) {
    return;
  }
  claimRewardAndNewCycle();
  closeRedeemModal();
  playRewardFanfare();
  triggerHaptic(70);
  showToast(successMsg, 'success');

  if (typeof onRedeemed === 'function') {
    onRedeemed();
  }
}

async function verifyRemoteRedemption(btnEl, onRedeemed) {
  const cfg = getConfig();
  if (btnEl) {
    btnEl.disabled = true;
  }
  try {
    const updated = await syncCustomerFromBackend();
    if (updated && (updated.justRedeemed || Number(updated.stamps || 0) < Number(cfg.targetStamps || 8))) {
      closeRedeemModal();
      playRewardFanfare();
      triggerHaptic(70);
      showToast('¡Premio canjeado! Nuevo ciclo iniciado', 'success');
      if (typeof onRedeemed === 'function') {
        onRedeemed();
      }
      return;
    }
    showToast('Aun figura pendiente de canje en caja.', 'warning');
  } catch (e) {
    showToast('No se pudo verificar con el servidor. Intenta de nuevo.', 'error');
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
    }
  }
}
