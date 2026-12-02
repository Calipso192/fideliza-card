/**
 * Gestor de Ofertas y Promociones en /admin/ - FidelizaCard
 * Responsabilidades:
 * - Publicar promociones segmentadas con duracion libre en horas (1 a 720 h)
 * - Listar ofertas activas/todas con opcion de eliminar mediante modal tactil
 * Reglas estrictas: Vanilla JS modular, cero barras verticales, cero dialogos nativos
 */

import { qs, createElement, showToast, triggerHaptic } from '../utils/dom.js';
import { getSupabaseConfig } from '../config.js';
import {
  isSupabaseConfigured,
  callRpc,
  fetchStaffPromotions,
  deleteStaffPromotion,
  getStaffSession
} from '../services/supabase-client.js';

let currentFilter = 'active';

export function setupAdminPromotions() {
  const container = qs('#admin-promos-container');
  if (!container) {
    return;
  }
  renderPromotionsPanel(container);
}

function clampHours(val) {
  const num = parseInt(val, 10);
  if (isNaN(num) || num < 1) {
    return 1;
  }
  return num > 720 ? 720 : num;
}

function isPromoActiveNow(item) {
  if (!item || item.is_active === false) {
    return false;
  }
  if (!item.ends_at) {
    return true;
  }
  return new Date(item.ends_at).getTime() > Date.now();
}

function getSegmentLabel(segment) {
  const labels = {
    near_reward: 'Casi Premiados',
    inactive: 'Inactivos',
    birthday: 'Cumpleanos'
  };
  return labels[segment] || 'Todos';
}

function createFieldGroup(labelText, child) {
  const group = createElement('div', { className: 'field-group' });
  group.appendChild(createElement('label', { className: 'field-label', textContent: labelText }));
  group.appendChild(child);
  return group;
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
  const durRow = createElement('div', { className: 'dyn-stamps-selector' });
  const durations = [
    { hours: 1, label: '1 h' },
    { hours: 2, label: '2 h' },
    { hours: 4, label: '4 h' },
    { hours: 6, label: '6 h' },
    { hours: 12, label: '12 h' },
    { hours: 24, label: '24 h' },
    { hours: 48, label: '48 h' },
    { hours: 168, label: '7 dias' }
  ];

  const customHoursInput = createElement('input', {
    type: 'number',
    className: 'field-input promo-hours-input',
    min: '1',
    max: '720',
    value: String(selectedHours),
    'aria-label': 'Horas personalizadas'
  });

  function renderDurationButtons() {
    durRow.innerHTML = '';
    for (let i = 0; i < durations.length; i++) {
      const dur = durations[i];
      const btn = createElement('button', {
        type: 'button',
        className: 'dyn-stamp-btn' + (selectedHours === dur.hours ? ' active' : ''),
        textContent: dur.label,
        onclick: function () {
          triggerHaptic(20);
          syncHours(dur.hours);
        }
      });
      durRow.appendChild(btn);
    }
  }

  function syncHours(newHours) {
    selectedHours = clampHours(newHours);
    customHoursInput.value = String(selectedHours);
    renderDurationButtons();
  }
  renderDurationButtons();

  const customHoursRow = createElement('div', { className: 'promo-hours-custom' });
  const minusBtn = createElement('button', {
    type: 'button',
    className: 'promo-step-btn',
    textContent: '−',
    'aria-label': 'Restar 1 hora'
  });
  const plusBtn = createElement('button', {
    type: 'button',
    className: 'promo-step-btn',
    textContent: '+',
    'aria-label': 'Sumar 1 hora'
  });

  minusBtn.addEventListener('click', function () {
    triggerHaptic(15);
    syncHours(selectedHours - 1);
  });
  plusBtn.addEventListener('click', function () {
    triggerHaptic(15);
    syncHours(selectedHours + 1);
  });
  customHoursInput.addEventListener('input', function () {
    const raw = parseInt(customHoursInput.value, 10);
    if (!isNaN(raw) && raw >= 1 && raw <= 720) {
      selectedHours = raw;
      renderDurationButtons();
    }
  });
  customHoursInput.addEventListener('change', function () {
    syncHours(customHoursInput.value);
  });

  customHoursRow.appendChild(createElement('span', { className: 'promo-hours-hint', textContent: 'Exactas:' }));
  customHoursRow.appendChild(minusBtn);
  customHoursRow.appendChild(customHoursInput);
  customHoursRow.appendChild(plusBtn);
  customHoursRow.appendChild(createElement('span', { className: 'promo-hours-hint', textContent: 'h (1-720)' }));

  const durGroup = createFieldGroup('Duracion de la oferta (horas)', durRow);
  durGroup.appendChild(customHoursRow);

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
    const hoursToSend = clampHours(customHoursInput.value);
    syncHours(hoursToSend);

    callRpc(
      'rpc_staff_publish_promotion',
      { p_title: title, p_body: body, p_target_segment: selectedSegment, p_hours_valid: hoursToSend },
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

  form.appendChild(createFieldGroup('Titulo de la oferta', titleInput));
  form.appendChild(createFieldGroup('Detalle para tus clientes', bodyInput));
  form.appendChild(createFieldGroup('Publico objetivo', segRow));
  form.appendChild(durGroup);
  form.appendChild(submitBtn);

  container.appendChild(form);
  container.appendChild(listBox);
  refreshPromosList(listBox);
}

function openDeletePromoConfirmModal(item, onConfirm) {
  const existing = document.getElementById('promo-delete-modal');
  if (existing) {
    existing.remove();
  }

  const overlay = createElement('div', { id: 'promo-delete-modal', className: 'modal-overlay' });
  const dialog = createElement('div', { className: 'modal-dialog' });

  const header = createElement('div', { className: 'modal-header' });
  header.appendChild(createElement('h3', { className: 'modal-title', textContent: 'Eliminar oferta' }));
  const closeBtn = createElement('button', {
    type: 'button',
    className: 'modal-close-btn',
    textContent: '✕',
    'aria-label': 'Cerrar'
  });
  header.appendChild(closeBtn);

  const body = createElement('div', { className: 'modal-body' });
  body.appendChild(createElement('p', {
    textContent: '¿Seguro que deseas eliminar "' + item.title + '"? Dejara de mostrarse en las tarjetas de tus clientes.'
  }));

  const actions = createElement('div', { className: 'modal-actions' });
  const cancelBtn = createElement('button', { type: 'button', className: 'btn-secondary', textContent: 'Cancelar' });
  const confirmBtn = createElement('button', {
    type: 'button',
    className: 'btn-primary promo-delete-confirm-btn',
    textContent: 'Eliminar'
  });
  actions.appendChild(cancelBtn);
  actions.appendChild(confirmBtn);

  function closeModal() {
    overlay.remove();
  }

  closeBtn.addEventListener('click', closeModal);
  cancelBtn.addEventListener('click', closeModal);
  overlay.addEventListener('click', function (ev) {
    if (ev.target === overlay) {
      closeModal();
    }
  });
  confirmBtn.addEventListener('click', function () {
    confirmBtn.disabled = true;
    confirmBtn.textContent = 'Eliminando...';
    onConfirm(closeModal, function () {
      confirmBtn.disabled = false;
      confirmBtn.textContent = 'Eliminar';
    });
  });

  dialog.appendChild(header);
  dialog.appendChild(body);
  dialog.appendChild(actions);
  overlay.appendChild(dialog);
  document.body.appendChild(overlay);
}

function renderPromosListContent(listBox, rows) {
  listBox.innerHTML = '';
  if (!rows || rows.length === 0) {
    listBox.appendChild(createElement('p', { className: 'section-desc', textContent: 'Aun no has publicado ofertas.' }));
    return;
  }

  const activeCount = rows.filter(isPromoActiveNow).length;
  const headerRow = createElement('div', { className: 'promos-list-header' });
  headerRow.appendChild(createElement('h4', {
    className: 'guide-title',
    textContent: 'Ofertas (' + activeCount + ' activas)'
  }));

  const filterWrap = createElement('div', { className: 'promos-filter-tabs' });
  const activeTab = createElement('button', {
    type: 'button',
    className: 'promo-filter-btn' + (currentFilter === 'active' ? ' active' : ''),
    textContent: 'Activas (' + activeCount + ')'
  });
  const allTab = createElement('button', {
    type: 'button',
    className: 'promo-filter-btn' + (currentFilter === 'all' ? ' active' : ''),
    textContent: 'Todas (' + rows.length + ')'
  });

  activeTab.addEventListener('click', function () {
    currentFilter = 'active';
    triggerHaptic(15);
    renderPromosListContent(listBox, rows);
  });
  allTab.addEventListener('click', function () {
    currentFilter = 'all';
    triggerHaptic(15);
    renderPromosListContent(listBox, rows);
  });

  filterWrap.appendChild(activeTab);
  filterWrap.appendChild(allTab);
  headerRow.appendChild(filterWrap);
  listBox.appendChild(headerRow);

  const visibleRows = currentFilter === 'active' ? rows.filter(isPromoActiveNow) : rows;
  if (visibleRows.length === 0) {
    listBox.appendChild(createElement('p', {
      className: 'section-desc',
      textContent: 'No hay ofertas activas en este momento.'
    }));
    return;
  }

  for (let i = 0; i < visibleRows.length; i++) {
    const item = visibleRows[i];
    const active = isPromoActiveNow(item);
    const card = createElement('div', { className: 'promo-admin-item' });

    const topRow = createElement('div', { className: 'promo-admin-top' });
    const titleWrap = createElement('div', { className: 'promo-admin-title-wrap' });
    titleWrap.appendChild(createElement('strong', { textContent: item.title }));
    titleWrap.appendChild(createElement('span', {
      className: 'promo-status-badge ' + (active ? 'is-active' : 'is-expired'),
      textContent: active ? 'Activa' : 'Vencida'
    }));

    const delBtn = createElement('button', { type: 'button', className: 'promo-delete-btn', textContent: 'Eliminar' });
    delBtn.addEventListener('click', function () {
      triggerHaptic(25);
      openDeletePromoConfirmModal(item, function (closeModal, onError) {
        deleteStaffPromotion(item.id)
          .then(function () {
            closeModal();
            triggerHaptic(40);
            showToast('Oferta eliminada', 'success');
            refreshPromosList(listBox);
          })
          .catch(function (err) {
            onError();
            showToast(err && err.message ? err.message : 'Error al eliminar oferta', 'error');
          });
      });
    });

    topRow.appendChild(titleWrap);
    topRow.appendChild(delBtn);

    const statusLabel = formatPromoRemainingAdmin(item.ends_at);
    const meta = createElement('p', {
      className: 'section-desc',
      textContent: item.body + ' · ' + getSegmentLabel(item.target_segment) + ' · ' + statusLabel
    });

    card.appendChild(topRow);
    card.appendChild(meta);
    listBox.appendChild(card);
  }
}

function refreshPromosList(listBox) {
  if (!listBox || !isSupabaseConfigured()) {
    return;
  }
  fetchStaffPromotions()
    .then(function (rows) {
      renderPromosListContent(listBox, rows);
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
    body: JSON.stringify({ mode: 'promotion', title: title, body: body, target_segment: targetSegment })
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
  return 'Quedan ' + Math.ceil(hours / 24) + ' d';
}
