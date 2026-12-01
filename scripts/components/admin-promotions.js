/**
 * Gestor de Ofertas y Promociones en /admin/ - FidelizaCard
 * Responsabilidades:
 * - Publicar promociones segmentadas para clientes del local
 * - Listar ofertas activas recientes desde Supabase
 * Reglas estrictas: Vanilla JS modular, cero barras verticales, maximo 300 lineas
 */

import { qs, createElement, showToast, triggerHaptic } from '../utils/dom.js';
import { isSupabaseConfigured, callRpc, fetchStaffPromotions } from '../services/supabase-client.js';

export function setupAdminPromotions() {
  const container = qs('#admin-promos-container');
  if (!container) {
    return;
  }
  renderPromotionsPanel(container);
}

function renderPromotionsPanel(container) {
  container.innerHTML = '';

  const form = createElement('form', { className: 'admin-form' });

  const titleInput = createElement('input', {
    type: 'text',
    className: 'field-input',
    placeholder: 'Titulo (ej. 2x1 en Hamburguesas hoy)',
    maxlength: '80',
    required: 'true'
  });

  const bodyInput = createElement('textarea', {
    className: 'field-input',
    placeholder: 'Detalle de la oferta para tus clientes...',
    maxlength: '240',
    rows: '3',
    required: 'true'
  });

  let selectedSegment = 'all';
  const segRow = createElement('div', { className: 'dyn-stamps-selector' });
  const segments = [
    { id: 'all', label: 'Todos' },
    { id: 'near_reward', label: 'Casi Premiados' },
    { id: 'inactive', label: 'Inactivos' }
  ];

  function renderSegButtons() {
    segRow.innerHTML = '';
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i];
      const btn = createElement('button', {
        type: 'button',
        className: 'dyn-stamp-btn' + (selectedSegment === seg.id ? ' active' : ''),
        textContent: seg.label,
        onclick: function () {
          selectedSegment = seg.id;
          triggerHaptic(20);
          renderSegButtons();
        }
      });
      segRow.appendChild(btn);
    }
  }
  renderSegButtons();

  const submitBtn = createElement('button', {
    type: 'submit',
    className: 'btn-primary',
    textContent: 'Publicar Oferta en Tarjetas'
  });

  const listBox = createElement('div', { className: 'promos-list-box' });

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (!isSupabaseConfigured()) {
      showToast('Configura Supabase en scripts/config.js para publicar ofertas', 'warning');
      return;
    }
    const title = titleInput.value ? titleInput.value.trim() : '';
    const body = bodyInput.value ? bodyInput.value.trim() : '';
    if (!title || !body) {
      showToast('Completa titulo y detalle de la oferta', 'warning');
      return;
    }
    callRpc(
      'rpc_staff_publish_promotion',
      {
        p_title: title,
        p_body: body,
        p_target_segment: selectedSegment,
        p_hours_valid: 72
      },
      true
    )
      .then(function () {
        triggerHaptic(50);
        showToast('Oferta publicada para los clientes del local', 'success');
        titleInput.value = '';
        bodyInput.value = '';
        refreshPromosList(listBox);
      })
      .catch(function (err) {
        showToast(err && err.message ? err.message : 'No se pudo publicar la oferta', 'error');
      });
  });

  form.appendChild(titleInput);
  form.appendChild(bodyInput);
  form.appendChild(segRow);
  form.appendChild(submitBtn);

  container.appendChild(form);
  container.appendChild(listBox);
  refreshPromosList(listBox);
}

function refreshPromosList(listBox) {
  if (!listBox || !isSupabaseConfigured()) {
    return;
  }
  fetchStaffPromotions()
    .then(function (rows) {
      listBox.innerHTML = '';
      if (!rows || rows.length === 0) {
        return;
      }
      listBox.appendChild(createElement('h4', {
        className: 'guide-title',
        textContent: 'Ofertas Recientes'
      }));
      for (let i = 0; i < rows.length; i++) {
        const item = rows[i];
        const card = createElement('div', { className: 'promo-admin-item' });
        card.appendChild(createElement('strong', { textContent: item.title }));
        card.appendChild(createElement('p', {
          className: 'section-desc',
          textContent: item.body + ' · Segmento: ' + item.target_segment
        }));
        listBox.appendChild(card);
      }
    })
    .catch(function () {});
}
