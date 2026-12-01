/**
 * Gestor de Ofertas y Promociones en /admin/ - FidelizaCard
 * Responsabilidades:
 * - Publicar promociones segmentadas para clientes del local
 * - Listar ofertas activas recientes desde Supabase
 * Reglas estrictas: Vanilla JS modular, cero barras verticales, maximo 300 lineas
 */

import { qs, createElement, showToast, triggerHaptic } from '../utils/dom.js';
import { getSupabaseConfig } from '../config.js';
import {
  isSupabaseConfigured,
  callRpc,
  fetchStaffPromotions,
  getStaffSession
} from '../services/supabase-client.js';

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

  let selectedHours = 24;
  const durLabel = createElement('label', {
    className: 'field-label',
    textContent: 'Duracion de la oferta'
  });
  const durRow = createElement('div', { className: 'dyn-stamps-selector' });
  const durations = [
    { hours: 6, label: '6 h' },
    { hours: 12, label: '12 h' },
    { hours: 24, label: '24 h' },
    { hours: 48, label: '48 h' },
    { hours: 72, label: '3 dias' },
    { hours: 168, label: '7 dias' }
  ];

  function renderDurationButtons() {
    durRow.innerHTML = '';
    for (let i = 0; i < durations.length; i++) {
      const dur = durations[i];
      const btn = createElement('button', {
        type: 'button',
        className: 'dyn-stamp-btn' + (selectedHours === dur.hours ? ' active' : ''),
        textContent: dur.label,
        onclick: function () {
          selectedHours = dur.hours;
          triggerHaptic(20);
          renderDurationButtons();
        }
      });
      durRow.appendChild(btn);
    }
  }
  renderDurationButtons();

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
        p_hours_valid: selectedHours
      },
      true
    )
      .then(function () {
        triggerHaptic(50);
        const sentTitle = title;
        const sentBody = body;
        const sentSegment = selectedSegment;
        titleInput.value = '';
        bodyInput.value = '';
        refreshPromosList(listBox);
        dispatchPromotionPush(sentTitle, sentBody, sentSegment)
          .then(function (sentCount) {
            if (typeof sentCount === 'number') {
              showToast('Oferta publicada y enviada por push a ' + sentCount + ' dispositivos', 'success');
            } else {
              showToast('Oferta publicada para los clientes del local', 'success');
            }
          })
          .catch(function () {
            showToast('Oferta publicada en tarjetas (push pendiente)', 'success');
          });
      })
      .catch(function (err) {
        showToast(err && err.message ? err.message : 'No se pudo publicar la oferta', 'error');
      });
  });

  const titleGroup = createElement('div', { className: 'field-group' });
  titleGroup.appendChild(createElement('label', {
    className: 'field-label',
    textContent: 'Titulo de la oferta'
  }));
  titleGroup.appendChild(titleInput);

  const bodyGroup = createElement('div', { className: 'field-group' });
  bodyGroup.appendChild(createElement('label', {
    className: 'field-label',
    textContent: 'Detalle para tus clientes'
  }));
  bodyGroup.appendChild(bodyInput);

  const segGroup = createElement('div', { className: 'field-group' });
  segGroup.appendChild(createElement('label', {
    className: 'field-label',
    textContent: 'Publico objetivo'
  }));
  segGroup.appendChild(segRow);

  const durGroup = createElement('div', { className: 'field-group' });
  durGroup.appendChild(durLabel);
  durGroup.appendChild(durRow);

  form.appendChild(titleGroup);
  form.appendChild(bodyGroup);
  form.appendChild(segGroup);
  form.appendChild(durGroup);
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
        const statusLabel = formatPromoRemainingAdmin(item.ends_at);
        card.appendChild(createElement('p', {
          className: 'section-desc',
          textContent: item.body + ' · Segmento: ' + item.target_segment + ' · ' + statusLabel
        }));
        listBox.appendChild(card);
      }
    })
    .catch(function () {});
}

async function dispatchPromotionPush(title, body, targetSegment) {
  const cfg = getSupabaseConfig();
  const sess = getStaffSession();
  if (!cfg.url || !cfg.anonKey || !sess || !sess.access_token) {
    return null;
  }
  const url = cfg.url.replace(/\/$/, '') + '/functions/v1/send-push-notifications';
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      apikey: cfg.anonKey,
      Authorization: 'Bearer ' + sess.access_token
    },
    body: JSON.stringify({
      mode: 'promotion',
      title: title,
      body: body,
      target_segment: targetSegment
    })
  });
  if (!res.ok) {
    return null;
  }
  const data = await res.json();
  return data && typeof data.sent === 'number' ? data.sent : null;
}

function formatPromoRemainingAdmin(endsAt) {
  if (!endsAt) {
    return 'Activa';
  }
  const diffMs = new Date(endsAt).getTime() - Date.now();
  if (diffMs <= 0) {
    return 'Vencida';
  }
  const mins = Math.ceil(diffMs / 60000);
  if (mins < 60) {
    return 'Quedan ' + mins + ' min';
  }
  const hours = Math.ceil(mins / 60);
  if (hours < 24) {
    return 'Quedan ' + hours + ' h';
  }
  const days = Math.ceil(hours / 24);
  return 'Quedan ' + days + ' d';
}
