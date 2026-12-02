/**
 * Componente Tarjeta de Sellos Minimalista - FidelizaCard (v3.0)
 * Responsabilidades:
 * - Diseno limpio a pantalla completa sobre el tema del local (logo centrado, titulo, sellos circulares)
 * - Contador central de sellos restantes, acceso claro al QR del cliente y canje con PIN
 * - Dock inferior compacto con WhatsApp, Ver Carta, Instagram (solo icono) y TikTok (solo icono)
 * Reglas estrictas: Vanilla JS modular, cero barras verticales, rango 300-450 lineas
 */

import { createElement, triggerHaptic } from '../utils/dom.js';
import { createStampThemeIcon, createSocialIcon, createUiIcon } from '../utils/icons.js';
import { getConfig } from '../services/storage-service.js';
import { isPwaAlreadyInstalled, triggerPwaInstall } from '../services/install-service.js';
import { openRedeemModal } from './redeem-modal.js';
import {
  openCustomerQrModal,
  openCardCustomizerModal,
  openPromotionsModal,
  getActivePromotions
} from './card-customizer-modal.js';

export function renderLoyaltyCard(container, customer, onUpdate) {
  if (!container) {
    return;
  }
  if (!customer) {
    container.innerHTML = '';
    return;
  }

  const config = getConfig();
  const targetStamps = config.targetStamps ? Number(config.targetStamps) : 8;
  const currentStamps = customer.stamps ? Number(customer.stamps) : 0;
  const currentCycle = customer.cycle ? Number(customer.cycle) : 1;
  const rewardUnlocked = currentStamps >= targetStamps;
  const showPostRedeemReview = customer.justRedeemed === true;

  container.innerHTML = '';

  const preset =
    customer.cardCustomization && customer.cardCustomization.stylePreset
      ? customer.cardCustomization.stylePreset
      : 'classic';

  applyBodyPresetClass(preset);

  const wrapper = createElement('div', {
    className: 'wallet-pass-wrapper'
  });

  const heroHeader = buildHeroHeader(config, customer, currentCycle, onUpdate);
  wrapper.appendChild(heroHeader);

  const grid = buildStampsGrid(targetStamps, currentStamps, config.stampIcon);
  wrapper.appendChild(grid);

  const counterBlock = buildCounterBlock(currentStamps, targetStamps, customer, currentCycle, config);
  wrapper.appendChild(counterBlock);

  if (rewardUnlocked) {
    const unlockedPanel = buildRewardUnlockedPanel(customer, config, onUpdate);
    wrapper.appendChild(unlockedPanel);
  } else {
    const qrTrigger = buildQrAccessButton(customer, config);
    wrapper.appendChild(qrTrigger);

    if (showPostRedeemReview && config.googleMapsReviewUrl) {
      const reviewBox = buildPostRedeemReviewBox(config.googleMapsReviewUrl);
      wrapper.appendChild(reviewBox);
    }
  }

  const bottomDock = buildBottomActionDock(config);
  wrapper.appendChild(bottomDock);

  container.appendChild(wrapper);
}

function applyBodyPresetClass(preset) {
  if (!document.body) {
    return;
  }
  const presets = ['card-preset-classic', 'card-preset-midnight', 'card-preset-sunset', 'card-preset-mint'];
  for (let i = 0; i < presets.length; i++) {
    document.body.classList.remove(presets[i]);
  }
  document.body.classList.add('card-preset-' + preset);
}

function buildHeroHeader(config, customer, currentCycle, onUpdate) {
  const header = createElement('header', { className: 'card-hero-header' });

  const leftActions = createElement('div', { className: 'hero-left-actions' });

  const activePromos = getActivePromotions();
  const notifBtn = createElement('button', {
    type: 'button',
    className: 'btn-hero-notif',
    title: 'Ver ofertas y notificaciones',
    'aria-label': 'Ver ofertas y notificaciones'
  });
  notifBtn.appendChild(createElement('span', { textContent: '🔔' }));
  if (activePromos.length > 0) {
    notifBtn.appendChild(createElement('span', {
      className: 'notif-badge-count',
      textContent: String(activePromos.length)
    }));
  }
  notifBtn.addEventListener('click', function () {
    triggerHaptic(25);
    openPromotionsModal();
  });
  leftActions.appendChild(notifBtn);

  if (!isPwaAlreadyInstalled()) {
    const installBtn = createElement('button', {
      type: 'button',
      className: 'btn-hero-install',
      title: 'Instalar tarjeta como App',
      'aria-label': 'Instalar tarjeta como App'
    });
    installBtn.appendChild(createDownloadArrowIcon());
    installBtn.addEventListener('click', function () {
      triggerHaptic(25);
      triggerPwaInstall();
    });
    leftActions.appendChild(installBtn);
  }

  header.appendChild(leftActions);

  if (config.allowCustomerCardStyles) {
    const styleBtn = createElement('button', {
      type: 'button',
      className: 'btn-hero-style',
      textContent: 'Estilo',
      title: 'Personalizar estilo de tarjeta',
      'aria-label': 'Personalizar estilo de tarjeta'
    });
    styleBtn.addEventListener('click', function () {
      triggerHaptic(25);
      openCardCustomizerModal(customer, onUpdate);
    });
    header.appendChild(styleBtn);
  }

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

  header.appendChild(createElement('h1', {
    className: 'card-hero-title',
    textContent: bizName
  }));

  header.appendChild(createElement('p', {
    className: 'card-hero-subtitle',
    textContent: 'TARJETA DE SELLOS'
  }));

  return header;
}

function createDownloadArrowIcon() {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '15');
  svg.setAttribute('height', '15');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.4');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const p1 = document.createElementNS(ns, 'path');
  p1.setAttribute('d', 'M12 3v12');
  const p2 = document.createElementNS(ns, 'path');
  p2.setAttribute('d', 'M7 11l5 5 5-5');
  const p3 = document.createElementNS(ns, 'path');
  p3.setAttribute('d', 'M5 21h14');
  svg.appendChild(p1);
  svg.appendChild(p2);
  svg.appendChild(p3);
  return svg;
}

function buildStampsGrid(targetStamps, currentStamps, stampIcon) {
  const grid = createElement('div', { className: 'stamps-grid' });
  let cols = 4;
  if (targetStamps === 6 || targetStamps === 9) {
    cols = 3;
  } else if (targetStamps === 10) {
    cols = 5;
  }
  grid.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';

  for (let i = 0; i < targetStamps; i++) {
    const isStamped = i < currentStamps;
    const isTarget = i === targetStamps - 1;
    const slotClass =
      'stamp-slot' + (isStamped ? ' stamped' : '') + (isTarget ? ' target-slot' : '');
    const slot = createElement('div', { className: slotClass });

    if (isStamped) {
      slot.appendChild(createStampThemeIcon(stampIcon, 'slot-theme-svg', 26));
    } else if (isTarget) {
      slot.appendChild(createUiIcon('gift', 'slot-gift-svg', 22));
    } else {
      slot.appendChild(createStampThemeIcon(stampIcon, 'slot-theme-ghost-svg', 24));
    }

    grid.appendChild(slot);
  }

  return grid;
}

function formatDisplayName(rawName) {
  const clean = rawName ? String(rawName).trim() : 'Cliente';
  if (!clean) {
    return 'Cliente';
  }
  return clean
    .split(/\s+/)
    .map(function (word) {
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
}

function buildCounterBlock(currentStamps, targetStamps, customer, currentCycle, config) {
  const block = createElement('div', { className: 'stamps-counter-block' });
  const remaining = Math.max(0, targetStamps - currentStamps);

  if (remaining === 0) {
    block.appendChild(createElement('div', {
      className: 'stamps-big-number',
      textContent: String(targetStamps) + '/' + String(targetStamps)
    }));
    block.appendChild(createElement('p', {
      className: 'stamps-counter-caption',
      textContent: '¡Meta completada! Reclama tu premio:'
    }));
  } else {
    block.appendChild(createElement('div', {
      className: 'stamps-big-number',
      textContent: String(remaining)
    }));
    const labelText =
      remaining === 1
        ? 'Sello para tu próximo premio!'
        : 'Sellos para tu próximo premio!';
    block.appendChild(createElement('p', {
      className: 'stamps-counter-caption',
      textContent: labelText
    }));
  }

  if (config.rewardDescription) {
    block.appendChild(createElement('p', {
      className: 'stamps-reward-line',
      textContent: config.rewardDescription
    }));
  }

  const memberName = formatDisplayName(customer.name);
  block.appendChild(createElement('p', {
    className: 'stamps-holder-line',
    textContent: 'Titular: ' + memberName + ' · Ciclo ' + currentCycle
  }));

  return block;
}

function buildQrAccessButton(customer, config) {
  const row = createElement('div', { className: 'qr-access-row' });
  const qrBtn = createElement('button', {
    type: 'button',
    className: 'btn-show-qr-pill',
    'aria-label': 'Mostrar mi código QR'
  });
  qrBtn.appendChild(createUiIcon('qr', '', 19));
  qrBtn.appendChild(createElement('span', { textContent: 'Mostrar mi QR' }));

  qrBtn.addEventListener('click', function () {
    triggerHaptic(40);
    openCustomerQrModal(customer, config);
  });

  row.appendChild(qrBtn);
  return row;
}

function buildRewardUnlockedPanel(customer, config, onUpdate) {
  const panel = createElement('div', { className: 'reward-unlocked-panel' });
  panel.appendChild(createElement('h3', {
    className: 'reward-title',
    textContent: '¡Premio Desbloqueado!'
  }));

  const actionsWrap = createElement('div', { className: 'reward-actions-row' });

  const claimBtn = createElement('button', {
    className: 'btn-claim',
    type: 'button',
    textContent: 'Canjear Mi Premio'
  });
  claimBtn.addEventListener('click', function () {
    triggerHaptic(50);
    openRedeemModal(customer, onUpdate);
  });

  const qrBtn = createElement('button', {
    type: 'button',
    className: 'btn-qr-secondary',
    title: 'Mostrar mi QR',
    'aria-label': 'Mostrar mi código QR'
  });
  qrBtn.appendChild(createUiIcon('qr', '', 20));
  qrBtn.addEventListener('click', function () {
    triggerHaptic(35);
    openCustomerQrModal(customer, config);
  });

  actionsWrap.appendChild(claimBtn);
  actionsWrap.appendChild(qrBtn);
  panel.appendChild(actionsWrap);
  return panel;
}

function buildPostRedeemReviewBox(mapsUrl) {
  const box = createElement('div', { className: 'post-redeem-review-box' });
  box.appendChild(createElement('p', {
    className: 'post-redeem-text',
    textContent: '¿Disfrutaste tu premio? Apóyanos con 5 estrellas'
  }));
  box.appendChild(createElement('a', {
    className: 'btn-maps-highlight',
    href: mapsUrl,
    target: '_blank',
    rel: 'noopener noreferrer',
    textContent: 'Calificar'
  }));
  return box;
}

function buildBottomActionDock(config) {
  const dock = createElement('nav', {
    className: 'pass-bottom-bar',
    'aria-label': 'Accesos rápidos'
  });

  if (config.whatsappDelivery) {
    const cleanPhone = String(config.whatsappDelivery).replace(/\D/g, '');
    const defaultMsg = '¡Hola! Quiero hacer un pedido por delivery.';
    const msg = config.whatsappMessage ? config.whatsappMessage : defaultMsg;
    const waHref = 'https://wa.me/' + cleanPhone + '?text=' + encodeURIComponent(msg);

    const waItem = createElement('a', {
      className: 'dock-item',
      href: waHref,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: 'WhatsApp',
      'aria-label': 'Pedir por WhatsApp'
    });
    waItem.appendChild(createUiIcon('whatsapp', 'dock-svg', 20));
    waItem.appendChild(createElement('span', {
      className: 'dock-label',
      textContent: 'WhatsApp'
    }));
    dock.appendChild(waItem);
  }

  if (config.menuUrl) {
    const menuItem = createElement('a', {
      className: 'dock-item',
      href: config.menuUrl,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: 'Ver Carta',
      'aria-label': 'Ver Carta'
    });
    menuItem.appendChild(createUiIcon('menu', 'dock-svg', 20));
    menuItem.appendChild(createElement('span', {
      className: 'dock-label',
      textContent: 'Ver Carta'
    }));
    dock.appendChild(menuItem);
  }

  const socials = config.socials || {};
  if (socials.instagramUrl) {
    const igItem = createElement('a', {
      className: 'dock-item dock-item-accent',
      href: socials.instagramUrl,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: 'Instagram',
      'aria-label': 'Instagram'
    });
    igItem.appendChild(createSocialIcon('instagram', 'dock-svg', 23));
    dock.appendChild(igItem);
  }

  if (socials.tiktokUrl) {
    const ttItem = createElement('a', {
      className: 'dock-item dock-item-icon-only',
      href: socials.tiktokUrl,
      target: '_blank',
      rel: 'noopener noreferrer',
      title: 'TikTok',
      'aria-label': 'TikTok'
    });
    ttItem.appendChild(createSocialIcon('tiktok', 'dock-svg', 23));
    dock.appendChild(ttItem);
  }

  return dock;
}
