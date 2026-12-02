/**
 * Modal de Privacidad (ARCO) y Terminos del Programa BLAP
 * Cumplimiento Ley N 29733, D.S. N 016-2024-JUS y Ley N 29571 (INDECOPI)
 */

import { qs, createElement } from '../utils/dom.js';
import { getBusinessConfig, getLegalConfig } from '../config.js';

export function openLegalModal(initialTab) {
  const modalContainer = qs('#modal-container');
  if (!modalContainer) {
    return;
  }

  const activeTab = initialTab === 'terms' ? 'terms' : 'privacy';
  modalContainer.innerHTML = '';
  modalContainer.classList.remove('hidden');
  modalContainer.setAttribute('aria-hidden', 'false');

  modalContainer.onclick = function (event) {
    if (event.target === modalContainer) {
      closeLegalModal();
    }
  };

  renderLegalDialog(modalContainer, activeTab);
}

export function closeLegalModal() {
  const modalContainer = qs('#modal-container');
  if (!modalContainer) {
    return;
  }
  modalContainer.classList.add('hidden');
  modalContainer.setAttribute('aria-hidden', 'true');
  modalContainer.onclick = null;
  modalContainer.innerHTML = '';
}

function renderLegalDialog(container, activeTab) {
  container.innerHTML = '';
  const dialog = createElement('div', {
    className: 'modal-dialog legal-modal-dialog',
    role: 'dialog',
    'aria-modal': 'true',
    'aria-label': 'Informacion legal de BLAP'
  });

  const header = createElement('div', { className: 'modal-header' });
  header.appendChild(createElement('h3', {
    className: 'modal-title',
    textContent: activeTab === 'terms' ? 'Terminos del Programa' : 'Privacidad y Derechos ARCO'
  }));
  header.appendChild(createElement('button', {
    type: 'button',
    className: 'modal-close-btn',
    'aria-label': 'Cerrar aviso legal',
    textContent: '✕',
    onclick: closeLegalModal
  }));

  const tabs = createElement('div', { className: 'legal-tabs' });
  tabs.appendChild(createElement('button', {
    type: 'button',
    className: 'legal-tab-btn' + (activeTab === 'privacy' ? ' is-active' : ''),
    textContent: 'Privacidad y ARCO',
    onclick: function () {
      renderLegalDialog(container, 'privacy');
    }
  }));
  tabs.appendChild(createElement('button', {
    type: 'button',
    className: 'legal-tab-btn' + (activeTab === 'terms' ? ' is-active' : ''),
    textContent: 'Terminos BLAP',
    onclick: function () {
      renderLegalDialog(container, 'terms');
    }
  }));

  const body = createElement('div', { className: 'legal-modal-body' });
  const sections = activeTab === 'terms' ? buildTermsSections() : buildPrivacySections();
  for (let i = 0; i < sections.length; i++) {
    const sec = sections[i];
    const block = createElement('div', { className: 'legal-section' });
    block.appendChild(createElement('h4', {
      className: 'legal-section-title',
      textContent: sec.title
    }));
    block.appendChild(createElement('p', {
      className: 'legal-section-text',
      textContent: sec.text
    }));
    body.appendChild(block);
  }

  const footerBtn = createElement('button', {
    type: 'button',
    className: 'btn-primary btn-full',
    textContent: 'Entendido',
    onclick: closeLegalModal
  });

  dialog.appendChild(header);
  dialog.appendChild(tabs);
  dialog.appendChild(body);
  dialog.appendChild(footerBtn);
  container.appendChild(dialog);
}

function buildPrivacySections() {
  const biz = getBusinessConfig();
  const legal = getLegalConfig();
  const titular = legal.businessLegalName || biz.name || 'BLAP';
  const ruc = legal.ruc || 'Por configurar';
  const address = legal.address || 'Lima, Peru';
  const email = legal.arcoEmail || 'privacidad@blap.pe';
  const wa = legal.arcoWhatsapp || biz.whatsappDelivery || '';

  return [
    {
      title: '1. Titular del Banco de Datos (Ley N 29733)',
      text: titular + ' (RUC: ' + ruc + ', domicilio: ' + address + ') es responsable del tratamiento de los datos personales registrados en esta tarjeta de fidelizacion.'
    },
    {
      title: '2. Datos recopilados y finalidad',
      text: 'Tratamos tu nombre, numero de WhatsApp y fecha de cumpleaños (opcional) para emitir tu tarjeta digital, registrar sellos, validar canjes de premios y prevenir fraudes. Solo enviaremos recordatorios, promociones o saludos de cumpleaños si marcas la casilla opcional.'
    },
    {
      title: '3. Almacenamiento seguro en la nube',
      text: 'Tu informacion se almacena localmente en tu dispositivo para acceso rapido y se sincroniza de forma cifrada con servidores en la nube (Supabase) para resguardar tus sellos y permitir la validacion en caja.'
    },
    {
      title: '4. Derechos ARCO y revocacion',
      text: 'Puedes ejercer tus derechos de Acceso, Rectificacion, Cancelacion y Oposicion (ARCO), o retirar tu consentimiento promocional en cualquier momento escribiendo a ' + email + (wa ? ' o por WhatsApp al +' + wa : '') + '.'
    }
  ];
}

function buildTermsSections() {
  const biz = getBusinessConfig();
  const legal = getLegalConfig();
  const target = biz.targetStamps || 8;
  const reward = biz.rewardDescription || 'Premio vigente de BLAP';
  const version = legal.termsVersion || '2026-12-01';
  const validity = legal.programValidityText || 'Programa vigente para compras en BLAP.';

  return [
    {
      title: '1. Mecanica de acumulacion y premio',
      text: 'Al acumular ' + target + ' sellos validos en ' + (biz.name || 'BLAP') + ', puedes canjear: ' + reward + '. Cada sello corresponde a una compra o pedido calificado segun las condiciones vigentes en local.'
    },
    {
      title: '2. Validacion y canje seguro',
      text: 'Los sellos y canjes se registran unicamente mediante lectura de tu codigo QR en caja o enlaces de un solo uso emitidos por el personal autorizado de BLAP.'
    },
    {
      title: '3. Uso personal',
      text: 'La tarjeta digital es personal e intransferible. Los sellos y premios no son canjeables por dinero en efectivo.'
    },
    {
      title: '4. Vigencia y modificaciones (Version ' + version + ')',
      text: validity
    }
  ];
}
