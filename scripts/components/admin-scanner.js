/**
 * Escaner de Tarjetas de Clientes y Auditoria en Caja - FidelizaCard
 * Responsabilidades:
 * - Escanear o ingresar el codigo QR del cliente (FC-...) desde /admin/
 * - Consultar estado real en Supabase y aplicar +1/+2/+3 sellos o canje
 * - Mostrar ultimos movimientos auditados de stamp_ledger
 * Reglas estrictas: Vanilla JS modular, cero barras verticales, maximo 300 lineas
 */

import { qs, createElement, showToast, triggerHaptic } from '../utils/dom.js';
import { openQrScannerModal } from './qr-scanner-modal.js';
import { isSupabaseConfigured, callRpc, fetchStaffLedger } from '../services/supabase-client.js';

let currentLookup = null;

export function setupAdminScanner() {
  const container = qs('#admin-scanner-container');
  if (!container) {
    return;
  }
  renderScannerHome(container);
}

function renderScannerHome(container) {
  container.innerHTML = '';

  const controls = createElement('div', { className: 'actions-stack' });
  const scanBtn = createElement('button', {
    type: 'button',
    className: 'btn-primary',
    textContent: 'Escanear QR del Cliente',
    onclick: function () {
      triggerHaptic(35);
      openQrScannerModal(function (decodedText) {
        const cleanCode = extractCardCode(decodedText);
        lookupCustomer(container, cleanCode);
      });
    }
  });
  controls.appendChild(scanBtn);

  const manualForm = createElement('form', { className: 'admin-form scanner-manual-lookup' });
  const codeInput = createElement('input', {
    type: 'text',
    className: 'field-input',
    placeholder: 'O escribe codigo (ej. FC-A1B2C3...)'
  });
  const searchBtn = createElement('button', {
    type: 'submit',
    className: 'btn-secondary',
    textContent: 'Buscar Tarjeta'
  });
  manualForm.addEventListener('submit', function (e) {
    e.preventDefault();
    const val = codeInput.value ? codeInput.value.trim().toUpperCase() : '';
    if (!val) {
      showToast('Ingresa un codigo de tarjeta', 'warning');
      return;
    }
    lookupCustomer(container, val);
  });
  manualForm.appendChild(codeInput);
  manualForm.appendChild(searchBtn);

  const resultBox = createElement('div', { id: 'scanner-result-box', className: 'scanner-result-box' });
  const ledgerBox = createElement('div', { id: 'scanner-ledger-box', className: 'scanner-ledger-box' });

  container.appendChild(controls);
  container.appendChild(manualForm);
  container.appendChild(resultBox);
  container.appendChild(ledgerBox);

  if (currentLookup) {
    paintCustomerResult(resultBox, ledgerBox, currentLookup);
  }
  loadLedger(ledgerBox);
}

function extractCardCode(raw) {
  const text = String(raw || '').trim();
  if (text.indexOf('FC-') !== -1) {
    const idx = text.indexOf('FC-');
    return text.substring(idx).split(/[&#?\s]/)[0].toUpperCase();
  }
  return text.toUpperCase();
}

function lookupCustomer(container, cardCode) {
  const resultBox = qs('#scanner-result-box', container);
  const ledgerBox = qs('#scanner-ledger-box', container);
  if (!isSupabaseConfigured()) {
    showToast('Configura Supabase en scripts/config.js para escanear clientes en vivo', 'warning');
    return;
  }
  callRpc('rpc_staff_lookup_customer', { p_card_code: cardCode }, true)
    .then(function (data) {
      currentLookup = data;
      triggerHaptic(40);
      paintCustomerResult(resultBox, ledgerBox, data);
    })
    .catch(function (err) {
      showToast(err && err.message ? err.message : 'Tarjeta no encontrada', 'error');
    });
}

function paintCustomerResult(resultBox, ledgerBox, cust) {
  if (!resultBox || !cust) {
    return;
  }
  resultBox.innerHTML = '';

  const card = createElement('div', { className: 'scanned-customer-card' });
  card.appendChild(createElement('h3', {
    className: 'scanned-name',
    textContent: cust.name + ' (' + (cust.phone_masked || '') + ')'
  }));
  card.appendChild(createElement('p', {
    className: 'scanned-stats',
    textContent:
      'Sellos: ' +
      cust.stamps +
      ' / ' +
      cust.target_stamps +
      ' · Ciclo ' +
      cust.cycle
  }));

  const stampRow = createElement('div', { className: 'dyn-stamps-selector' });
  const amounts = [1, 2, 3];
  for (let i = 0; i < amounts.length; i++) {
    const amt = amounts[i];
    const btn = createElement('button', {
      type: 'button',
      className: 'dyn-stamp-btn',
      textContent: '+' + amt + (amt === 1 ? ' Sello' : ' Sellos'),
      onclick: function () {
        applyStamps(resultBox, ledgerBox, cust.card_code, amt);
      }
    });
    stampRow.appendChild(btn);
  }
  card.appendChild(stampRow);

  if (cust.reward_unlocked) {
    const redeemBtn = createElement('button', {
      type: 'button',
      className: 'btn-primary',
      textContent: 'Canjear Premio: ' + (cust.reward_description || ''),
      onclick: function () {
        applyRedeem(resultBox, ledgerBox, cust.card_code);
      }
    });
    card.appendChild(redeemBtn);
  }

  resultBox.appendChild(card);
}

function applyStamps(resultBox, ledgerBox, cardCode, amount) {
  callRpc('rpc_staff_add_stamps', { p_card_code: cardCode, p_amount: amount, p_note: 'Caja' }, true)
    .then(function (updated) {
      currentLookup = Object.assign({}, currentLookup, updated);
      triggerHaptic(50);
      showToast('+' + amount + ' sellos acreditados a ' + updated.name, 'success');
      paintCustomerResult(resultBox, ledgerBox, currentLookup);
      loadLedger(ledgerBox);
    })
    .catch(function (err) {
      showToast(err && err.message ? err.message : 'No se pudo sumar sello', 'error');
    });
}

function applyRedeem(resultBox, ledgerBox, cardCode) {
  callRpc('rpc_staff_redeem_reward', { p_card_code: cardCode, p_mode: 'redeem_salon' }, true)
    .then(function (res) {
      currentLookup = Object.assign({}, currentLookup, res, { reward_unlocked: false });
      triggerHaptic(70);
      showToast('¡Premio canjeado! Nuevo ciclo iniciado', 'success');
      paintCustomerResult(resultBox, ledgerBox, currentLookup);
      loadLedger(ledgerBox);
    })
    .catch(function (err) {
      showToast(err && err.message ? err.message : 'No se pudo canjear', 'error');
    });
}

function loadLedger(ledgerBox) {
  if (!ledgerBox || !isSupabaseConfigured()) {
    return;
  }
  fetchStaffLedger(6)
    .then(function (rows) {
      ledgerBox.innerHTML = '';
      if (!rows || rows.length === 0) {
        return;
      }
      ledgerBox.appendChild(createElement('h4', {
        className: 'guide-title',
        textContent: 'Auditoria Reciente'
      }));
      const list = createElement('ul', { className: 'ledger-list' });
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        const custName = r.customers && r.customers.name ? r.customers.name : 'Cliente';
        const sign = r.delta > 0 ? '+' + r.delta : String(r.delta);
        list.appendChild(createElement('li', {
          className: 'ledger-item',
          textContent: custName + ' · ' + sign + ' (' + r.event_type + ')'
        }));
      }
      ledgerBox.appendChild(list);
    })
    .catch(function () {});
}
