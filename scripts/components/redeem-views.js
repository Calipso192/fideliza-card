/**
 * Vistas secundarias del Modal de Canje - FidelizaCard (v2.1)
 * Responsabilidades:
 * - Renderizar teclado numerico para validacion de PIN de cajero
 * - Renderizar confirmacion deslizante Slide-to-Confirm en salon
 * - Generar cupon unico por ciclo para reclamo por WhatsApp en delivery
 * Reglas estrictas: Vanilla JS modular, cero barras verticales, maximo 300 lineas
 */

import { createElement, showToast, triggerHaptic } from '../utils/dom.js';
import { playKeyTap, playErrorBeep } from '../utils/sound-fx.js';
import { getConfig, getOrCreateRewardVoucherCode, verifyCashierPin, isDemoMode } from '../services/storage-service.js';
import { isSupabaseConfigured } from '../services/supabase-client.js';
import { renderQRCode } from '../utils/qr-generator.js';
import { createSlideConfirm } from './slide-confirm.js';

const KEY_PIN_ATTEMPTS = 'fideliza_pin_attempts';
const KEY_PIN_LOCK_UNTIL = 'fideliza_pin_lock_until';
const MAX_PIN_ATTEMPTS = 4;
const PIN_LOCK_MS = 60000;

export function buildDialogHeader(titleText, onClose) {
  const header = createElement('div', { className: 'modal-header' });
  const title = createElement('h3', {
    className: 'modal-title',
    textContent: titleText
  });
  const closeBtn = createElement('button', {
    type: 'button',
    className: 'modal-close-btn',
    textContent: '✕',
    onclick: onClose
  });
  header.appendChild(title);
  header.appendChild(closeBtn);
  return header;
}

export function renderPinPadView(modalContainer, callbacks) {
  let enteredPin = '';
  let isCheckingPin = false;

  modalContainer.innerHTML = '';

  const dialog = createElement('div', { className: 'modal-dialog' });
  const header = buildDialogHeader('Autorizacion de Caja', callbacks.onClose);

  const hint = createElement('p', {
    className: 'modal-body',
    textContent: 'Entrega tu telefono al cajero para que ingrese su PIN de 4 digitos.'
  });
  hint.style.marginBottom = '8px';
  hint.style.textAlign = 'center';

  const pinWrapper = createElement('div', { className: 'pin-display-wrapper' });
  const dotsRow = createElement('div', { className: 'pin-dots' });
  const dots = [];
  for (let i = 0; i < 4; i++) {
    const dot = createElement('span', { className: 'pin-dot' });
    dots.push(dot);
    dotsRow.appendChild(dot);
  }
  pinWrapper.appendChild(dotsRow);

  function refreshDots() {
    for (let i = 0; i < 4; i++) {
      if (i < enteredPin.length) {
        dots[i].classList.add('filled');
      } else {
        dots[i].classList.remove('filled');
      }
    }
  }

  function getLockRemainingSec() {
    try {
      const until = Number(sessionStorage.getItem(KEY_PIN_LOCK_UNTIL) || '0');
      if (Date.now() < until) {
        return Math.ceil((until - Date.now()) / 1000);
      }
    } catch (e) {
      // Ignorar si sessionStorage no esta disponible
    }
    return 0;
  }

  function handleDigitPress(digit) {
    if (isCheckingPin) {
      return;
    }
    const lockSec = getLockRemainingSec();
    if (lockSec > 0) {
      playErrorBeep();
      showToast('Demasiados intentos. Espera ' + lockSec + 's', 'warning');
      return;
    }
    if (enteredPin.length >= 4) {
      return;
    }
    playKeyTap();
    triggerHaptic(20);
    enteredPin += digit;
    refreshDots();

    if (enteredPin.length === 4) {
      isCheckingPin = true;
      const attempt = enteredPin;
      verifyCashierPin(attempt).then(function (isValid) {
        isCheckingPin = false;
        if (isValid) {
          try {
            sessionStorage.removeItem(KEY_PIN_ATTEMPTS);
            sessionStorage.removeItem(KEY_PIN_LOCK_UNTIL);
          } catch (e) {
            // Limpieza silenciosa
          }
          triggerHaptic(40);
          renderSalonSlideConfirmView(modalContainer, callbacks);
        } else {
          playErrorBeep();
          triggerHaptic(80);
          dialog.classList.remove('modal-shake');
          void dialog.offsetWidth;
          dialog.classList.add('modal-shake');
          let attempts = 1;
          try {
            attempts = Number(sessionStorage.getItem(KEY_PIN_ATTEMPTS) || '0') + 1;
            if (attempts >= MAX_PIN_ATTEMPTS) {
              sessionStorage.setItem(KEY_PIN_LOCK_UNTIL, String(Date.now() + PIN_LOCK_MS));
              sessionStorage.setItem(KEY_PIN_ATTEMPTS, '0');
              showToast('Bloqueado por 60s por intentos fallidos', 'error');
            } else {
              sessionStorage.setItem(KEY_PIN_ATTEMPTS, String(attempts));
              showToast('PIN incorrecto (' + attempts + '/' + MAX_PIN_ATTEMPTS + ')', 'error');
            }
          } catch (e) {
            showToast('PIN de cajero incorrecto', 'error');
          }
          enteredPin = '';
          refreshDots();
        }
      });
    }
  }

  const keypad = createElement('div', { className: 'keypad-grid' });
  const keys = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'Volver', '0', '⌫'];

  for (let k = 0; k < keys.length; k++) {
    const label = keys[k];
    const isAction = label === 'Volver' ? true : label === '⌫';
    const btn = createElement('button', {
      type: 'button',
      className: 'key-btn' + (isAction ? ' action-key' : ''),
      textContent: label
    });

    btn.addEventListener('click', function () {
      if (label === 'Volver') {
        callbacks.onBack();
        return;
      }
      if (label === '⌫') {
        if (enteredPin.length > 0) {
          playKeyTap();
          enteredPin = enteredPin.slice(0, -1);
          refreshDots();
        }
        return;
      }
      handleDigitPress(label);
    });

    keypad.appendChild(btn);
  }

  dialog.appendChild(header);
  dialog.appendChild(hint);
  dialog.appendChild(pinWrapper);
  dialog.appendChild(keypad);
  modalContainer.appendChild(dialog);
}

export function renderSalonSlideConfirmView(modalContainer, callbacks) {
  const config = getConfig();
  modalContainer.innerHTML = '';

  const dialog = createElement('div', { className: 'modal-dialog' });
  const header = buildDialogHeader('Confirmar Entrega', callbacks.onClose);

  const body = createElement('div', { className: 'modal-body' });
  body.style.textAlign = 'center';

  const rewardTag = createElement('p', {
    textContent: 'PIN verificado. Desliza para entregar: ' + config.rewardDescription
  });
  rewardTag.style.fontWeight = '700';
  rewardTag.style.color = 'var(--color-gold)';
  rewardTag.style.marginBottom = '16px';

  const slider = createSlideConfirm({
    label: 'Desliza para entregar premio',
    confirmedLabel: '¡Premio Entregado!',
    onConfirm: function () {
      callbacks.onComplete('¡Premio validado en caja! Nuevo ciclo iniciado');
    }
  });

  body.appendChild(rewardTag);
  body.appendChild(slider);

  const actionsCol = createElement('div', {});
  actionsCol.style.display = 'flex';
  actionsCol.style.flexDirection = 'column';
  actionsCol.style.gap = '10px';

  const backBtn = createElement('button', {
    type: 'button',
    className: 'btn-secondary',
    textContent: 'Cancelar',
    onclick: callbacks.onBack
  });
  actionsCol.appendChild(backBtn);

  dialog.appendChild(header);
  dialog.appendChild(body);
  dialog.appendChild(actionsCol);
  modalContainer.appendChild(dialog);
}

export function renderServerSalonRedeemView(modalContainer, customer, callbacks) {
  modalContainer.innerHTML = '';
  const cardCode = customer && customer.cardCode ? customer.cardCode : 'SIN-CODIGO';

  const dialog = createElement('div', { className: 'modal-dialog' });
  const header = buildDialogHeader('Canjear en Caja', callbacks.onClose);

  const body = createElement('div', { className: 'modal-body' });
  body.style.textAlign = 'center';

  const info = createElement('p', {
    textContent: 'Muestra este codigo QR al cajero para que valide y entregue tu premio desde caja.'
  });
  info.style.fontSize = '0.88rem';
  info.style.marginBottom = '12px';

  const qrCanvas = createElement('canvas', {});
  qrCanvas.width = 180;
  qrCanvas.height = 180;
  qrCanvas.style.borderRadius = '12px';
  qrCanvas.style.background = '#ffffff';
  qrCanvas.style.padding = '8px';
  renderQRCode(qrCanvas, cardCode);

  const codePill = createElement('div', { className: 'reward-capsule' });
  codePill.style.marginTop = '12px';
  codePill.appendChild(createElement('span', {
    className: 'reward-capsule-tag',
    textContent: 'CODIGO DE TARJETA'
  }));
  const codeVal = createElement('span', {
    className: 'reward-capsule-name',
    textContent: cardCode
  });
  codeVal.style.fontFamily = 'var(--font-family-mono)';
  codePill.appendChild(codeVal);

  body.appendChild(info);
  body.appendChild(qrCanvas);
  body.appendChild(codePill);

  const actionsCol = createElement('div', {});
  actionsCol.style.display = 'flex';
  actionsCol.style.flexDirection = 'column';
  actionsCol.style.gap = '10px';

  const checkBtn = createElement('button', {
    type: 'button',
    className: 'btn-primary',
    textContent: 'Ya me canjearon, actualizar tarjeta',
    onclick: function () {
      triggerHaptic(30);
      if (typeof callbacks.onVerifyRemote === 'function') {
        callbacks.onVerifyRemote(checkBtn);
      }
    }
  });

  const backBtn = createElement('button', {
    type: 'button',
    className: 'btn-secondary',
    textContent: 'Volver',
    onclick: callbacks.onBack
  });

  actionsCol.appendChild(checkBtn);
  actionsCol.appendChild(backBtn);

  dialog.appendChild(header);
  dialog.appendChild(body);
  dialog.appendChild(actionsCol);
  modalContainer.appendChild(dialog);
}

export function renderDeliveryVoucherView(modalContainer, customer, callbacks) {
  const config = getConfig();
  const isRemoteMode = isSupabaseConfigured() && !isDemoMode();
  const voucherCode = isRemoteMode && customer.cardCode ? customer.cardCode : getOrCreateRewardVoucherCode();
  const clientName = customer.name ? customer.name : 'Cliente';
  const rawPhone = customer.phone ? customer.phone : (customer.whatsapp || '');

  modalContainer.innerHTML = '';

  const dialog = createElement('div', { className: 'modal-dialog' });
  const header = buildDialogHeader('Cupon Delivery', callbacks.onClose);

  const body = createElement('div', { className: 'modal-body' });
  body.style.textAlign = 'center';

  const codeBox = createElement('div', { className: 'reward-capsule' });
  const codeTag = createElement('span', {
    className: 'reward-capsule-tag',
    textContent: 'CODIGO DE CANJE UNICO'
  });
  const codeValue = createElement('span', {
    className: 'reward-capsule-name',
    textContent: voucherCode
  });
  codeValue.style.fontFamily = 'var(--font-family-mono)';
  codeValue.style.fontSize = '1.2rem';
  codeBox.appendChild(codeTag);
  codeBox.appendChild(codeValue);

  const stepsText = createElement('p', {
    textContent: isRemoteMode
      ? '1. Envia tu solicitud por WhatsApp al local. 2. Cuando caja confirme tu canje, presiona actualizar.'
      : '1. Envia tu cupon por WhatsApp al local. 2. Desliza abajo tras enviarlo para reiniciar tu tarjeta.'
  });
  stepsText.style.marginTop = '12px';
  stepsText.style.fontSize = '0.84rem';

  body.appendChild(codeBox);
  body.appendChild(stepsText);

  const cleanPhone = String(config.whatsappDelivery).replace(/\D/g, '');
  const waText =
    '¡Hola ' +
    config.businessName +
    '! Quiero canjear mi premio de tarjeta digital.\n' +
    '• Cliente: ' +
    clientName +
    '\n' +
    '• WhatsApp: ' +
    rawPhone +
    '\n' +
    '• Premio: ' +
    config.rewardDescription +
    '\n' +
    '• Cupon: ' +
    voucherCode;

  const waHref = 'https://wa.me/' + cleanPhone + '?text=' + encodeURIComponent(waText);

  const actionsCol = createElement('div', {});
  actionsCol.style.display = 'flex';
  actionsCol.style.flexDirection = 'column';
  actionsCol.style.gap = '10px';

  const sendWaBtn = createElement('a', {
    className: 'btn-primary',
    href: waHref,
    target: '_blank',
    rel: 'noopener noreferrer',
    textContent: '1. Enviar Cupon por WhatsApp'
  });
  sendWaBtn.style.background = '#25d366';
  sendWaBtn.style.color = '#ffffff';
  sendWaBtn.style.textDecoration = 'none';
  sendWaBtn.style.boxShadow = '0 4px 12px rgba(37, 211, 102, 0.28)';

  actionsCol.appendChild(sendWaBtn);
  if (isRemoteMode) {
    const syncBtn = createElement('button', {
      type: 'button',
      className: 'btn-secondary',
      textContent: '2. Ya se confirmo en caja, actualizar',
      onclick: function () {
        triggerHaptic(30);
        if (typeof callbacks.onVerifyRemote === 'function') {
          callbacks.onVerifyRemote(syncBtn);
        }
      }
    });
    actionsCol.appendChild(syncBtn);
  } else {
    const confirmSlider = createSlideConfirm({
      label: '2. Desliza tras enviar cupon',
      confirmedLabel: '¡Nuevo ciclo iniciado!',
      onConfirm: function () {
        callbacks.onComplete('¡Cupon registrado! Nuevo ciclo iniciado');
      }
    });
    actionsCol.appendChild(confirmSlider);
  }
  const backBtn = createElement('button', {
    type: 'button',
    className: 'btn-secondary',
    textContent: 'Volver',
    onclick: callbacks.onBack
  });
  actionsCol.appendChild(backBtn);

  dialog.appendChild(header);
  dialog.appendChild(body);
  dialog.appendChild(actionsCol);
  modalContainer.appendChild(dialog);
}
