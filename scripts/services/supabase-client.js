/**
 * Cliente ligero REST / Auth / RPC para Supabase - FidelizaCard
 * Responsabilidades:
 * - Ejecutar llamadas RPC SECURITY DEFINER sin librerias externas
 * - Gestionar sesion JWT del personal (/admin/) en sessionStorage
 * - Consultar auditoria (stamp_ledger) y promociones del local
 * Reglas estrictas: Vanilla JS modular, cero barras verticales, maximo 300 lineas
 */

import { getSupabaseConfig } from '../config.js';
import {
  getCustomer,
  saveCustomer,
  isDemoMode,
  setCachedPromotions
} from './storage-service.js';

const KEY_STAFF_SESSION = 'fideliza_staff_session';

export function isSupabaseConfigured() {
  const cfg = getSupabaseConfig();
  return Boolean(cfg.url && cfg.anonKey);
}

function getBaseHeaders(bearerToken) {
  const cfg = getSupabaseConfig();
  const token = bearerToken ? bearerToken : cfg.anonKey;
  return {
    'Content-Type': 'application/json',
    apikey: cfg.anonKey,
    Authorization: 'Bearer ' + token
  };
}

export function getStaffSession() {
  try {
    const raw = sessionStorage.getItem(KEY_STAFF_SESSION);
    if (!raw) {
      return null;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || !parsed.access_token) {
      return null;
    }
    if (parsed.expires_at && Date.now() >= parsed.expires_at) {
      sessionStorage.removeItem(KEY_STAFF_SESSION);
      return null;
    }
    return parsed;
  } catch (e) {
    return null;
  }
}

export function clearStaffSession() {
  try {
    sessionStorage.removeItem(KEY_STAFF_SESSION);
  } catch (e) {
    // Limpieza silenciosa
  }
}

export async function signInStaff(email, password) {
  const cfg = getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey) {
    throw new Error('Supabase no configurado en scripts/config.js');
  }
  const url = cfg.url.replace(/\/$/, '') + '/auth/v1/token?grant_type=password';
  const res = await fetch(url, {
    method: 'POST',
    headers: getBaseHeaders(''),
    body: JSON.stringify({ email: email, password: password })
  });
  const data = await res.json();
  if (!res.ok) {
    throw new Error(data.error_description || data.msg || 'Credenciales invalidas');
  }
  const session = {
    access_token: data.access_token,
    user: data.user || null,
    expires_at: Date.now() + ((data.expires_in ? Number(data.expires_in) : 3600) - 60) * 1000
  };
  try {
    sessionStorage.setItem(KEY_STAFF_SESSION, JSON.stringify(session));
  } catch (e) {
    // Ignorar cuota
  }
  return session;
}

export async function callRpc(fnName, params, useStaffToken) {
  const cfg = getSupabaseConfig();
  if (!cfg.url || !cfg.anonKey) {
    throw new Error('Supabase no configurado');
  }
  let bearer = '';
  if (useStaffToken) {
    const sess = getStaffSession();
    if (!sess) {
      throw new Error('Sesion de caja expirada. Inicia sesion nuevamente.');
    }
    bearer = sess.access_token;
  }
  const url = cfg.url.replace(/\/$/, '') + '/rest/v1/rpc/' + encodeURIComponent(fnName);
  const res = await fetch(url, {
    method: 'POST',
    headers: getBaseHeaders(bearer),
    body: JSON.stringify(params ? params : {})
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch (e) {
    data = null;
  }
  if (!res.ok) {
    const msg = data && data.message ? data.message : 'Error en servidor (' + res.status + ')';
    throw new Error(msg);
  }
  return data;
}

export async function fetchStaffLedger(limitCount) {
  const cfg = getSupabaseConfig();
  const sess = getStaffSession();
  if (!cfg.url || !cfg.anonKey || !sess) {
    return [];
  }
  const lim = limitCount ? Number(limitCount) : 20;
  const url =
    cfg.url.replace(/\/$/, '') +
    '/rest/v1/stamp_ledger?select=event_type,delta,stamps_after,note,created_at,customers(name)&order=created_at.desc&limit=' +
    lim;
  const res = await fetch(url, {
    method: 'GET',
    headers: getBaseHeaders(sess.access_token)
  });
  if (!res.ok) {
    return [];
  }
  return await res.json();
}

export async function registerCustomerWithBackend(customerData) {
  if (!isSupabaseConfigured() || isDemoMode()) {
    saveCustomer(customerData);
    return getCustomer();
  }
  const supaCfg = getSupabaseConfig();
  const payload = {
    p_local_slug: supaCfg.localSlug,
    p_name: customerData.name,
    p_phone: customerData.whatsapp || customerData.phone,
    p_birthdate: customerData.birthdate || null
  };
  const remote = await callRpc('rpc_register_or_fetch_customer', payload, false);
  if (remote && remote.card_code) {
    const merged = Object.assign({}, customerData, {
      cardCode: remote.card_code,
      name: remote.name,
      whatsapp: remote.phone,
      phone: remote.phone,
      birthdate: remote.birthdate || customerData.birthdate || '',
      stamps: Number(remote.stamps || 0),
      cycle: Number(remote.cycle || 1),
      justRedeemed: Boolean(remote.just_redeemed),
      cardCustomization: remote.card_customization || { stylePreset: 'classic', accentHex: '' }
    });
    saveCustomer(merged);
    return getCustomer();
  }
  saveCustomer(customerData);
  return getCustomer();
}

export async function syncCustomerFromBackend() {
  if (!isSupabaseConfigured() || isDemoMode()) {
    return getCustomer();
  }
  const local = getCustomer();
  if (!local || !local.cardCode) {
    return local;
  }
  const remote = await callRpc('rpc_get_card_by_code', { p_card_code: local.cardCode }, false);
  if (!remote) {
    return local;
  }
  const updated = Object.assign({}, local, {
    name: remote.name || local.name,
    stamps: Number(remote.stamps || 0),
    cycle: Number(remote.cycle || 1),
    justRedeemed: Boolean(remote.just_redeemed),
    cardCustomization: remote.card_customization || local.cardCustomization
  });
  saveCustomer(updated);
  if (Array.isArray(remote.promotions)) {
    setCachedPromotions(remote.promotions);
  }
  return getCustomer();
}

export async function saveCardCustomization(customization) {
  const local = getCustomer();
  if (!local) {
    return false;
  }
  local.cardCustomization = customization;
  saveCustomer(local);
  if (isSupabaseConfigured() && !isDemoMode() && local.cardCode) {
    try {
      await callRpc(
        'rpc_update_card_customization',
        { p_card_code: local.cardCode, p_customization: customization },
        false
      );
    } catch (e) {
      // Mantiene copia local si esta sin conexion
    }
  }
  return true;
}

export async function claimDeliveryTokenRemote(token) {
  const local = getCustomer();
  if (!local || !local.cardCode || !isSupabaseConfigured() || isDemoMode()) {
    return null;
  }
  return await callRpc(
    'rpc_claim_delivery_token',
    { p_token: token, p_card_code: local.cardCode },
    false
  );
}

export async function fetchStaffPromotions() {
  const cfg = getSupabaseConfig();
  const sess = getStaffSession();
  if (!cfg.url || !cfg.anonKey || !sess) {
    return [];
  }
  const url =
    cfg.url.replace(/\/$/, '') +
    '/rest/v1/promotions?select=id,title,body,target_segment,is_active,ends_at,created_at&order=created_at.desc&limit=20';
  const res = await fetch(url, {
    method: 'GET',
    headers: getBaseHeaders(sess.access_token)
  });
  if (!res.ok) {
    return [];
  }
  return await res.json();
}

export async function registerCustomerWithBackend(customerData) {
  if (!isSupabaseConfigured() || isDemoMode()) {
    saveCustomer(customerData);
    return getCustomer();
  }
  const supaCfg = getSupabaseConfig();
  const payload = {
    p_local_slug: supaCfg.localSlug,
    p_name: customerData.name,
    p_phone: customerData.whatsapp || customerData.phone,
    p_birthdate: customerData.birthdate || null
  };
  const remote = await callRpc('rpc_register_or_fetch_customer', payload, false);
  if (remote && remote.card_code) {
    const merged = Object.assign({}, customerData, {
      cardCode: remote.card_code,
      name: remote.name,
      whatsapp: remote.phone,
      phone: remote.phone,
      birthdate: remote.birthdate || customerData.birthdate || '',
      stamps: Number(remote.stamps || 0),
      cycle: Number(remote.cycle || 1),
      justRedeemed: Boolean(remote.just_redeemed),
      cardCustomization: remote.card_customization || { stylePreset: 'classic', accentHex: '' }
    });
    saveCustomer(merged);
    return getCustomer();
  }
  saveCustomer(customerData);
  return getCustomer();
}

export async function syncCustomerFromBackend() {
  if (!isSupabaseConfigured() || isDemoMode()) {
    return getCustomer();
  }
  const local = getCustomer();
  if (!local || !local.cardCode) {
    return local;
  }
  const remote = await callRpc('rpc_get_card_by_code', { p_card_code: local.cardCode }, false);
  if (!remote) {
    return local;
  }
  const updated = Object.assign({}, local, {
    name: remote.name || local.name,
    stamps: Number(remote.stamps || 0),
    cycle: Number(remote.cycle || 1),
    justRedeemed: Boolean(remote.just_redeemed),
    cardCustomization: remote.card_customization || local.cardCustomization
  });
  saveCustomer(updated);
  if (Array.isArray(remote.promotions)) {
    setCachedPromotions(remote.promotions);
  }
  return getCustomer();
}

export async function saveCardCustomization(customization) {
  const local = getCustomer();
  if (!local) {
    return false;
  }
  local.cardCustomization = customization;
  saveCustomer(local);
  if (isSupabaseConfigured() && !isDemoMode() && local.cardCode) {
    try {
      await callRpc(
        'rpc_update_card_customization',
        { p_card_code: local.cardCode, p_customization: customization },
        false
      );
    } catch (e) {
      // Mantiene copia local si esta sin conexion
    }
  }
  return true;
}

export async function claimDeliveryTokenRemote(token) {
  const local = getCustomer();
  if (!local || !local.cardCode || !isSupabaseConfigured() || isDemoMode()) {
    return null;
  }
  return await callRpc(
    'rpc_claim_delivery_token',
    { p_token: token, p_card_code: local.cardCode },
    false
  );
}
