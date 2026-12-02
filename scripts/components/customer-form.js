/**
 * Componente Formulario de Registro de Cliente - FidelizaCard (v3.0)
 * Responsabilidades:
 * - Mostrar identidad visual limpia del negocio (misma tematica de la tarjeta)
 * - Animacion ligera del puntero tematico al escribir en cada campo
 * - Easter egg de gravedad en letras al inclinar el telefono lateralmente
 * - Captura y validacion de datos con mascara DD-MM-AAAA
 * Reglas estrictas: Vanilla JS modular, cero barras verticales, rango 300-450 lineas
 */

import { createElement, showToast, triggerHaptic } from '../utils/dom.js';
import { createStampThemeIcon } from '../utils/icons.js';
import { attachGravityEgg } from '../utils/gravity-egg.js';
import { getConfig } from '../services/storage-service.js';
import { getLegalConfig } from '../config.js';
import { registerCustomerWithBackend, recoverCustomerByCode, isSupabaseConfigured } from '../services/supabase-client.js';
import { openLegalModal } from './legal-modal.js';

let activeGravityCleanup = null;

export function renderCustomerForm(container, onComplete) {
  if (!container) {
    return;
  }

  if (typeof activeGravityCleanup === 'function') {
    activeGravityCleanup();
    activeGravityCleanup = null;
  }

  container.innerHTML = '';

  const config = getConfig();
  const formWrapper = createElement('div', { className: 'form-card' });

  const heroHeader = buildFormHeroHeader(config);
  formWrapper.appendChild(heroHeader);

  const title = createElement('h2', {
    className: 'form-title gravity-text',
    textContent: 'Bienvenido'
  });

  const subtitle = createElement('p', {
    className: 'form-subtitle gravity-text',
    textContent: 'Activa tu tarjeta de sellos y acumula premios.'
  });

  const form = createElement('form', {
    className: 'customer-registration-form',
    onsubmit: function (event) {
      event.preventDefault();
      handleSubmit(form, onComplete);
    }
  });

  const nameField = buildAnimatedField({
    id: 'customer-name-input',
    label: 'Tu Nombre Completo',
    type: 'text',
    placeholder: 'Ej. Juan Perez',
    required: 'true',
    autocomplete: 'name',
    stampIcon: config.stampIcon
  });

  const phoneField = buildAnimatedField({
    id: 'customer-phone-input',
    label: 'WhatsApp (9 digitos)',
    type: 'tel',
    placeholder: 'Ej. 987654321',
    pattern: '[0-9]{9,15}',
    required: 'true',
    inputmode: 'numeric',
    autocomplete: 'tel',
    stampIcon: config.stampIcon
  });

  const birthField = buildAnimatedField({
    id: 'customer-birth-input',
    label: 'Fecha de Cumpleanos (Opcional)',
    type: 'text',
    placeholder: 'DD-MM-AAAA (Ej. 15-08-1998)',
    inputmode: 'numeric',
    maxlength: '10',
    autocomplete: 'bday',
    stampIcon: config.stampIcon
  });

  birthField.input.addEventListener('input', function () {
    birthField.input.value = formatBirthDateMask(birthField.input.value);
  });

  const consentGroup = buildConsentCheckboxes();

  const submitBtn = createElement('button', {
    type: 'submit',
    className: 'btn-primary btn-form-pill',
    textContent: 'Activar Mi Tarjeta'
  });

  form.appendChild(nameField.group);
  form.appendChild(phoneField.group);
  form.appendChild(birthField.group);
  form.appendChild(consentGroup);
  form.appendChild(submitBtn);

  formWrapper.appendChild(title);
  formWrapper.appendChild(subtitle);
  formWrapper.appendChild(form);

  if (isSupabaseConfigured()) {
    formWrapper.appendChild(buildRecoverySection(onComplete));
  }

  container.appendChild(formWrapper);

  activeGravityCleanup = attachGravityEgg(formWrapper);
}

function buildFormHeroHeader(config) {
  const header = createElement('div', { className: 'form-hero-header' });
  const bizName = config.businessName ? config.businessName : 'FidelizaCard';
  const initials = bizName.slice(0, 2).toUpperCase();

  if (config.businessLogo) {
    const logoImg = createElement('img', {
      className: 'card-hero-logo',
      src: config.businessLogo,
      alt: bizName
    });
    logoImg.onerror = function () {
      const fallback = createElement('div', {
        className: 'card-hero-logo-fallback',
        textContent: initials
      });
      logoImg.replaceWith(fallback);
    };
    header.appendChild(logoImg);
  } else {
    header.appendChild(createElement('div', {
      className: 'card-hero-logo-fallback',
      textContent: initials
    }));
  }

  header.appendChild(createElement('span', {
    className: 'form-brand-name gravity-text',
    textContent: bizName
  }));

  return header;
}

function buildAnimatedField(opts) {
  const group = createElement('div', { className: 'field-group' });
  const label = createElement('label', {
    className: 'field-label gravity-text',
    textContent: opts.label,
    htmlFor: opts.id
  });

  const inputWrap = createElement('div', { className: 'field-input-wrap' });
  const inputAttrs = {
    type: opts.type,
    id: opts.id,
    className: 'field-input field-input-with-buddy',
    placeholder: opts.placeholder
  };

  if (opts.pattern) {
    inputAttrs.pattern = opts.pattern;
  }
  if (opts.required) {
    inputAttrs.required = opts.required;
  }
  if (opts.inputmode) {
    inputAttrs.inputmode = opts.inputmode;
  }
  if (opts.maxlength) {
    inputAttrs.maxlength = opts.maxlength;
  }
  if (opts.autocomplete) {
    inputAttrs.autocomplete = opts.autocomplete;
  }

  const input = createElement('input', inputAttrs);
  const mirror = createElement('div', {
    className: 'input-gravity-mirror',
    'aria-hidden': 'true'
  });
  const buddy = createElement('span', {
    className: 'input-jump-buddy',
    'aria-hidden': 'true'
  });
  buddy.appendChild(createStampThemeIcon(opts.stampIcon, 'buddy-svg', 18));

  input.addEventListener('input', function () {
    triggerBuddyHop(buddy, inputWrap);
  });

  inputWrap.appendChild(input);
  inputWrap.appendChild(mirror);
  inputWrap.appendChild(buddy);

  group.appendChild(label);
  group.appendChild(inputWrap);

  return { group: group, input: input };
}

function buildConsentCheckboxes() {
  const wrap = createElement('div', { className: 'consent-group' });

  const termsLabel = createElement('label', { className: 'consent-row' });
  const termsInput = createElement('input', {
    type: 'checkbox',
    id: 'customer-terms-checkbox',
    className: 'consent-checkbox'
  });
  const termsText = createElement('span', { className: 'consent-text' });
  termsText.appendChild(document.createTextNode('Acepto la '));
  termsText.appendChild(createElement('button', {
    type: 'button',
    className: 'consent-link-btn',
    textContent: 'Politica de Privacidad',
    onclick: function () {
      openLegalModal('privacy');
    }
  }));
  termsText.appendChild(document.createTextNode(' y los '));
  termsText.appendChild(createElement('button', {
    type: 'button',
    className: 'consent-link-btn',
    textContent: 'Terminos del programa',
    onclick: function () {
      openLegalModal('terms');
    }
  }));
  termsText.appendChild(document.createTextNode(' de BLAP.'));
  termsLabel.appendChild(termsInput);
  termsLabel.appendChild(termsText);

  const mktLabel = createElement('label', { className: 'consent-row' });
  const mktInput = createElement('input', {
    type: 'checkbox',
    id: 'customer-marketing-checkbox',
    className: 'consent-checkbox'
  });
  const mktText = createElement('span', {
    className: 'consent-text',
    textContent: 'Deseo recibir recordatorios de sellos, promociones y saludos de cumpleaños de BLAP (opcional).'
  });
  mktLabel.appendChild(mktInput);
  mktLabel.appendChild(mktText);

  wrap.appendChild(termsLabel);
  wrap.appendChild(mktLabel);
  return wrap;
}

function buildRecoverySection(onComplete) {
  const wrap = createElement('div', { className: 'recover-card-wrap' });
  const toggleBtn = createElement('button', {
    type: 'button',
    className: 'recover-toggle-btn',
    textContent: '¿Ya tienes tarjeta? Recuperala con tu codigo'
  });

  const panel = createElement('div', {
    id: 'recover-card-panel',
    className: 'recover-card-panel hidden'
  });
  const codeInput = createElement('input', {
    type: 'text',
    id: 'recover-code-input',
    className: 'field-input recover-code-input',
    placeholder: 'Ej. FC-A1B2C3D4E5F6',
    autocomplete: 'off'
  });
  const submitRecoverBtn = createElement('button', {
    type: 'button',
    className: 'btn-secondary recover-submit-btn',
    textContent: 'Recuperar'
  });

  toggleBtn.addEventListener('click', function () {
    const isHidden = panel.classList.contains('hidden');
    if (isHidden) {
      panel.classList.remove('hidden');
      codeInput.focus();
    } else {
      panel.classList.add('hidden');
    }
  });

  submitRecoverBtn.addEventListener('click', function () {
    const code = codeInput.value.trim();
    submitRecoverBtn.disabled = true;
    submitRecoverBtn.textContent = '...';
    recoverCustomerByCode(code)
      .then(function () {
        if (typeof activeGravityCleanup === 'function') {
          activeGravityCleanup();
          activeGravityCleanup = null;
        }
        showToast('¡Tarjeta recuperada con exito!', 'success');
        triggerHaptic(50);
        if (typeof onComplete === 'function') {
          onComplete(hasIncomingStampAction());
        }
      })
      .catch(function (err) {
        showToast(err && err.message ? err.message : 'No se pudo recuperar la tarjeta', 'error');
        submitRecoverBtn.disabled = false;
        submitRecoverBtn.textContent = 'Recuperar';
      });
  });

  panel.appendChild(codeInput);
  panel.appendChild(submitRecoverBtn);
  wrap.appendChild(toggleBtn);
  wrap.appendChild(panel);
  return wrap;
}

function triggerBuddyHop(buddy, wrap) {
  buddy.classList.remove('hop');
  wrap.classList.remove('typing-pop');
  void buddy.offsetWidth;
  buddy.classList.add('hop');
  wrap.classList.add('typing-pop');
}

function formatBirthDateMask(rawValue) {
  const digits = String(rawValue).replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) {
    return digits;
  }
  if (digits.length <= 4) {
    return digits.slice(0, 2) + '-' + digits.slice(2);
  }
  return digits.slice(0, 2) + '-' + digits.slice(2, 4) + '-' + digits.slice(4);
}

function parseAndValidateBirthDate(maskedValue) {
  const trimmed = String(maskedValue).trim();
  if (!trimmed) {
    return { valid: true, isoValue: '' };
  }

  const parts = trimmed.split('-');
  if (parts.length !== 3) {
    return { valid: false, isoValue: '' };
  }

  const day = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const year = parseInt(parts[2], 10);

  if (parts[0].length !== 2 || parts[1].length !== 2 || parts[2].length !== 4) {
    return { valid: false, isoValue: '' };
  }

  if (isNaN(day) || isNaN(month) || isNaN(year)) {
    return { valid: false, isoValue: '' };
  }

  const currentYear = new Date().getFullYear();
  if (year < 1920 || year > currentYear || month < 1 || month > 12) {
    return { valid: false, isoValue: '' };
  }

  const maxDaysInMonth = new Date(year, month, 0).getDate();
  if (day < 1 || day > maxDaysInMonth) {
    return { valid: false, isoValue: '' };
  }

  const dd = String(day).padStart(2, '0');
  const mm = String(month).padStart(2, '0');
  const yyyy = String(year);

  return {
    valid: true,
    isoValue: yyyy + '-' + mm + '-' + dd
  };
}

function hasIncomingStampAction() {
  const urlParams = new URLSearchParams(window.location.search);
  const keys = ['welcome', 'dyn', 'rst', 'claim', 'scan', 'sello'];
  for (let i = 0; i < keys.length; i++) {
    if (urlParams.has(keys[i])) {
      return true;
    }
  }
  return false;
}

function handleSubmit(formElement, onComplete) {
  const nameInput = formElement.querySelector('#customer-name-input');
  const phoneInput = formElement.querySelector('#customer-phone-input');
  const birthInput = formElement.querySelector('#customer-birth-input');

  const nameVal = nameInput ? nameInput.value.trim() : '';
  const rawPhone = phoneInput ? phoneInput.value.replace(/\D/g, '') : '';
  const birthRaw = birthInput ? birthInput.value : '';

  if (nameVal.length < 2) {
    showToast('Ingresa un nombre valido', 'error');
    if (nameInput) {
      nameInput.focus();
    }
    return;
  }

  if (rawPhone.length < 9) {
    showToast('El WhatsApp debe tener al menos 9 digitos', 'error');
    if (phoneInput) {
      phoneInput.focus();
    }
    return;
  }

  const parsedBirth = parseAndValidateBirthDate(birthRaw);
  if (!parsedBirth.valid) {
    showToast('Fecha invalida. Usa formato DD-MM-AAAA', 'error');
    if (birthInput) {
      birthInput.focus();
    }
    return;
  }

  const termsCheckbox = formElement.querySelector('#customer-terms-checkbox');
  const marketingCheckbox = formElement.querySelector('#customer-marketing-checkbox');
  if (!termsCheckbox || !termsCheckbox.checked) {
    showToast('Debes aceptar la Politica de Privacidad y Terminos del programa', 'error');
    if (termsCheckbox) {
      termsCheckbox.focus();
    }
    return;
  }

  const legalCfg = getLegalConfig();

  registerCustomerWithBackend({
    name: nameVal,
    whatsapp: rawPhone,
    birthdate: parsedBirth.isoValue,
    acceptedTerms: true,
    termsVersion: legalCfg.termsVersion || '2026-12-01',
    marketingOptIn: Boolean(marketingCheckbox && marketingCheckbox.checked)
  })
    .then(function (savedCustomer) {
      if (!savedCustomer) {
        showToast('No se pudo guardar la informacion', 'error');
        return;
      }

      if (typeof activeGravityCleanup === 'function') {
        activeGravityCleanup();
        activeGravityCleanup = null;
      }

      const incomingWithAction = hasIncomingStampAction();

      if (incomingWithAction) {
        showToast('¡Tarjeta activada! Aplicando tu sello...', 'info');
      } else {
        showToast('¡Tarjeta activada! Muestra tu QR en caja para sumar sellos', 'success');
      }

      triggerHaptic(50);

      if (typeof onComplete === 'function') {
        onComplete(incomingWithAction);
      }
    })
    .catch(function (err) {
      showToast(err && err.message ? err.message : 'Error al registrar tarjeta', 'error');
    });
}
