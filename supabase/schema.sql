-- Esquema Multi-Tenant Supabase para FidelizaCard
-- Incluye: tablas aisladas por local_id, RLS estricto y RPCs SECURITY DEFINER

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Locales / Comercios
CREATE TABLE IF NOT EXISTS locales (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text UNIQUE NOT NULL,
  name text NOT NULL,
  logo_url text DEFAULT '',
  stamp_icon text DEFAULT 'burger',
  target_stamps int NOT NULL DEFAULT 8 CHECK (target_stamps BETWEEN 4 AND 20),
  reward_description text NOT NULL,
  whatsapp_delivery text DEFAULT '',
  google_maps_url text DEFAULT '',
  socials jsonb NOT NULL DEFAULT '{}'::jsonb,
  brand_theme jsonb NOT NULL DEFAULT '{}'::jsonb,
  allow_customer_card_styles boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Personal autorizado para operar /admin/
CREATE TABLE IF NOT EXISTS local_staff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  local_id uuid NOT NULL REFERENCES locales(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name text NOT NULL,
  role text NOT NULL DEFAULT 'cashier' CHECK (role IN ('owner', 'cashier', 'waiter')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (local_id, user_id)
);

-- 3. Clientes y su tarjeta (el QR contiene solo card_code)
CREATE TABLE IF NOT EXISTS customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  local_id uuid NOT NULL REFERENCES locales(id) ON DELETE CASCADE,
  card_code text UNIQUE NOT NULL,
  name text NOT NULL,
  phone text NOT NULL,
  birthdate date,
  stamps int NOT NULL DEFAULT 0 CHECK (stamps >= 0),
  cycle int NOT NULL DEFAULT 1 CHECK (cycle >= 1),
  just_redeemed boolean NOT NULL DEFAULT false,
  card_customization jsonb NOT NULL DEFAULT '{}'::jsonb,
  last_stamp_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (local_id, phone)
);

-- 4. Auditoria inmutable de sellos y canjes
CREATE TABLE IF NOT EXISTS stamp_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  local_id uuid NOT NULL REFERENCES locales(id) ON DELETE CASCADE,
  customer_id uuid NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
  staff_id uuid REFERENCES local_staff(id) ON DELETE SET NULL,
  event_type text NOT NULL CHECK (
    event_type IN ('stamp_scan', 'stamp_delivery', 'restore', 'redeem_salon', 'redeem_delivery')
  ),
  delta int NOT NULL,
  cycle_snapshot int NOT NULL,
  stamps_after int NOT NULL,
  note text DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 5. Tokens de un solo uso para Delivery / Reposicion remota
CREATE TABLE IF NOT EXISTS delivery_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  local_id uuid NOT NULL REFERENCES locales(id) ON DELETE CASCADE,
  token text UNIQUE NOT NULL,
  token_type text NOT NULL CHECK (token_type IN ('delivery', 'restore')),
  stamps_amount int NOT NULL DEFAULT 1 CHECK (stamps_amount BETWEEN 1 AND 20),
  created_by uuid REFERENCES local_staff(id) ON DELETE SET NULL,
  claimed_by uuid REFERENCES customers(id) ON DELETE SET NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 6. Ofertas y promociones del local
CREATE TABLE IF NOT EXISTS promotions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  local_id uuid NOT NULL REFERENCES locales(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  cta_label text DEFAULT '',
  cta_url text DEFAULT '',
  target_segment text NOT NULL DEFAULT 'all' CHECK (
    target_segment IN ('all', 'near_reward', 'inactive', 'birthday')
  ),
  is_active boolean NOT NULL DEFAULT true,
  starts_at timestamptz NOT NULL DEFAULT now(),
  ends_at timestamptz,
  created_by uuid REFERENCES local_staff(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_local_code ON customers(local_id, card_code);
CREATE INDEX IF NOT EXISTS idx_ledger_local_created ON stamp_ledger(local_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_promo_local_active ON promotions(local_id, is_active);

-- Habilitar RLS en todas las tablas
ALTER TABLE locales ENABLE ROW LEVEL SECURITY;
ALTER TABLE local_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE stamp_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE delivery_tokens ENABLE ROW LEVEL SECURITY;
ALTER TABLE promotions ENABLE ROW LEVEL SECURITY;

-- Politicas RLS para personal autenticado (/admin/)
CREATE POLICY "staff_read_own_local" ON locales
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM local_staff s
      WHERE s.local_id = locales.id AND s.user_id = auth.uid() AND s.is_active = true
    )
  );

CREATE POLICY "staff_read_own_membership" ON local_staff
  FOR SELECT USING (user_id = auth.uid() AND is_active = true);

CREATE POLICY "staff_read_local_customers" ON customers
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM local_staff s
      WHERE s.local_id = customers.local_id AND s.user_id = auth.uid() AND s.is_active = true
    )
  );

CREATE POLICY "staff_read_local_ledger" ON stamp_ledger
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM local_staff s
      WHERE s.local_id = stamp_ledger.local_id AND s.user_id = auth.uid() AND s.is_active = true
    )
  );

CREATE POLICY "staff_manage_local_promotions" ON promotions
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM local_staff s
      WHERE s.local_id = promotions.local_id AND s.user_id = auth.uid() AND s.is_active = true
    )
  );

-- Helper interno: obtener staff activo del usuario autenticado
CREATE OR REPLACE FUNCTION get_active_staff_record()
RETURNS local_staff
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM local_staff
  WHERE user_id = auth.uid() AND is_active = true
  LIMIT 1;
$$;

-- RPC 1: Registrar o recuperar tarjeta de cliente
CREATE OR REPLACE FUNCTION rpc_register_or_fetch_customer(
  p_local_slug text,
  p_name text,
  p_phone text,
  p_birthdate date DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_local locales;
  v_cust customers;
  v_clean_phone text;
  v_code text;
BEGIN
  SELECT * INTO v_local FROM locales WHERE slug = p_local_slug LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Local no encontrado';
  END IF;

  v_clean_phone := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  IF length(v_clean_phone) < 9 THEN
    RAISE EXCEPTION 'Telefono invalido';
  END IF;

  SELECT * INTO v_cust FROM customers
  WHERE local_id = v_local.id AND phone = v_clean_phone
  LIMIT 1;

  IF NOT FOUND THEN
    v_code := 'FC-' || upper(encode(gen_random_bytes(6), 'hex'));
    INSERT INTO customers (local_id, card_code, name, phone, birthdate)
    VALUES (v_local.id, v_code, left(trim(p_name), 80), v_clean_phone, p_birthdate)
    RETURNING * INTO v_cust;
  END IF;

  RETURN jsonb_build_object(
    'card_code', v_cust.card_code,
    'name', v_cust.name,
    'phone', v_cust.phone,
    'birthdate', v_cust.birthdate,
    'stamps', v_cust.stamps,
    'cycle', v_cust.cycle,
    'just_redeemed', v_cust.just_redeemed,
    'card_customization', v_cust.card_customization,
    'target_stamps', v_local.target_stamps,
    'reward_description', v_local.reward_description
  );
END;
$$;

-- RPC 2: Consultar estado actualizado de tarjeta por card_code
CREATE OR REPLACE FUNCTION rpc_get_card_by_code(p_card_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cust customers;
  v_local locales;
  v_promos jsonb;
BEGIN
  SELECT * INTO v_cust FROM customers WHERE card_code = p_card_code LIMIT 1;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_local FROM locales WHERE id = v_cust.local_id;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'title', p.title,
    'body', p.body,
    'cta_label', p.cta_label,
    'cta_url', p.cta_url,
    'target_segment', p.target_segment,
    'ends_at', p.ends_at,
    'created_at', p.created_at
  ) ORDER BY p.created_at DESC), '[]'::jsonb)
  INTO v_promos
  FROM promotions p
  WHERE p.local_id = v_local.id
    AND p.is_active = true
    AND p.starts_at <= now()
    AND (p.ends_at IS NULL OR p.ends_at > now());

  RETURN jsonb_build_object(
    'card_code', v_cust.card_code,
    'name', v_cust.name,
    'phone', v_cust.phone,
    'birthdate', v_cust.birthdate,
    'stamps', v_cust.stamps,
    'cycle', v_cust.cycle,
    'just_redeemed', v_cust.just_redeemed,
    'card_customization', v_cust.card_customization,
    'target_stamps', v_local.target_stamps,
    'reward_description', v_local.reward_description,
    'allow_customer_card_styles', v_local.allow_customer_card_styles,
    'promotions', v_promos
  );
END;
$$;

-- RPC 3: Guardar personalizacion visual permitida del cliente
CREATE OR REPLACE FUNCTION rpc_update_card_customization(
  p_card_code text,
  p_customization jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cust customers;
  v_local locales;
  v_safe jsonb;
BEGIN
  SELECT * INTO v_cust FROM customers WHERE card_code = p_card_code LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tarjeta no encontrada';
  END IF;
  SELECT * INTO v_local FROM locales WHERE id = v_cust.local_id;
  IF NOT v_local.allow_customer_card_styles THEN
    RAISE EXCEPTION 'Personalizacion deshabilitada por el local';
  END IF;

  v_safe := jsonb_build_object(
    'stylePreset', coalesce(p_customization->>'stylePreset', 'classic'),
    'accentHex', coalesce(p_customization->>'accentHex', '')
  );

  UPDATE customers
  SET card_customization = v_safe
  WHERE id = v_cust.id;

  RETURN v_safe;
END;
$$;

-- RPC 4: Buscar cliente al escanear QR desde /admin/
CREATE OR REPLACE FUNCTION rpc_staff_lookup_customer(p_card_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff local_staff;
  v_cust customers;
  v_local locales;
BEGIN
  v_staff := get_active_staff_record();
  IF v_staff.id IS NULL THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  SELECT * INTO v_cust FROM customers
  WHERE card_code = p_card_code AND local_id = v_staff.local_id
  LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tarjeta no encontrada en este local';
  END IF;

  SELECT * INTO v_local FROM locales WHERE id = v_staff.local_id;

  RETURN jsonb_build_object(
    'card_code', v_cust.card_code,
    'name', v_cust.name,
    'phone_masked', left(v_cust.phone, 3) || ' *** *' || right(v_cust.phone, 2),
    'stamps', v_cust.stamps,
    'cycle', v_cust.cycle,
    'target_stamps', v_local.target_stamps,
    'reward_description', v_local.reward_description,
    'reward_unlocked', v_cust.stamps >= v_local.target_stamps
  );
END;
$$;

-- RPC 5: Sumar sellos desde /admin/ con auditoria
CREATE OR REPLACE FUNCTION rpc_staff_add_stamps(
  p_card_code text,
  p_amount int DEFAULT 1,
  p_note text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff local_staff;
  v_cust customers;
  v_local locales;
  v_new_stamps int;
BEGIN
  v_staff := get_active_staff_record();
  IF v_staff.id IS NULL THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;
  IF p_amount < 1 OR p_amount > 10 THEN
    RAISE EXCEPTION 'Cantidad de sellos fuera de rango';
  END IF;

  SELECT * INTO v_cust FROM customers
  WHERE card_code = p_card_code AND local_id = v_staff.local_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tarjeta no encontrada';
  END IF;

  SELECT * INTO v_local FROM locales WHERE id = v_staff.local_id;
  v_new_stamps := v_cust.stamps + p_amount;

  UPDATE customers
  SET stamps = v_new_stamps,
      just_redeemed = false,
      last_stamp_at = now()
  WHERE id = v_cust.id;

  INSERT INTO stamp_ledger (local_id, customer_id, staff_id, event_type, delta, cycle_snapshot, stamps_after, note)
  VALUES (v_staff.local_id, v_cust.id, v_staff.id, 'stamp_scan', p_amount, v_cust.cycle, v_new_stamps, coalesce(p_note, ''));

  RETURN jsonb_build_object(
    'card_code', v_cust.card_code,
    'name', v_cust.name,
    'stamps', v_new_stamps,
    'cycle', v_cust.cycle,
    'target_stamps', v_local.target_stamps,
    'reward_unlocked', v_new_stamps >= v_local.target_stamps
  );
END;
$$;

-- RPC 6: Canjear premio desde /admin/ con auditoria
CREATE OR REPLACE FUNCTION rpc_staff_redeem_reward(
  p_card_code text,
  p_mode text DEFAULT 'redeem_salon'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff local_staff;
  v_cust customers;
  v_local locales;
  v_new_cycle int;
  v_ev text;
BEGIN
  v_staff := get_active_staff_record();
  IF v_staff.id IS NULL THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  SELECT * INTO v_cust FROM customers
  WHERE card_code = p_card_code AND local_id = v_staff.local_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tarjeta no encontrada';
  END IF;

  SELECT * INTO v_local FROM locales WHERE id = v_staff.local_id;
  IF v_cust.stamps < v_local.target_stamps THEN
    RAISE EXCEPTION 'El cliente aun no completa la meta de sellos';
  END IF;

  v_new_cycle := v_cust.cycle + 1;
  v_ev := CASE WHEN p_mode = 'redeem_delivery' THEN 'redeem_delivery' ELSE 'redeem_salon' END;

  UPDATE customers
  SET stamps = 0,
      cycle = v_new_cycle,
      just_redeemed = true,
      last_stamp_at = now()
  WHERE id = v_cust.id;

  INSERT INTO stamp_ledger (local_id, customer_id, staff_id, event_type, delta, cycle_snapshot, stamps_after, note)
  VALUES (v_staff.local_id, v_cust.id, v_staff.id, v_ev, -v_local.target_stamps, v_cust.cycle, 0, v_local.reward_description);

  RETURN jsonb_build_object(
    'card_code', v_cust.card_code,
    'name', v_cust.name,
    'stamps', 0,
    'cycle', v_new_cycle,
    'redeemed', true
  );
END;
$$;

-- RPC 7: Emitir y reclamar tokens unicos (Delivery / Reposicion)
CREATE OR REPLACE FUNCTION rpc_staff_create_token(
  p_type text,
  p_stamps_amount int DEFAULT 1,
  p_ttl_minutes int DEFAULT 15
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_staff local_staff;
  v_token text;
  v_exp timestamptz;
BEGIN
  v_staff := get_active_staff_record();
  IF v_staff.id IS NULL THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  v_token := upper(left(p_type, 3)) || '-' || upper(encode(gen_random_bytes(5), 'hex'));
  v_exp := now() + make_interval(mins => greatest(5, least(p_ttl_minutes, 1440)));

  INSERT INTO delivery_tokens (local_id, token, token_type, stamps_amount, created_by, expires_at)
  VALUES (v_staff.local_id, v_token, p_type, p_stamps_amount, v_staff.id, v_exp);

  RETURN jsonb_build_object('token', v_token, 'expires_at', v_exp);
END;
$$;

CREATE OR REPLACE FUNCTION rpc_claim_delivery_token(
  p_token text,
  p_card_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_tok delivery_tokens;
  v_cust customers;
  v_local locales;
  v_new_stamps int;
  v_ev text;
BEGIN
  SELECT * INTO v_cust FROM customers WHERE card_code = p_card_code FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tarjeta no encontrada';
  END IF;

  SELECT * INTO v_tok FROM delivery_tokens
  WHERE token = p_token AND local_id = v_cust.local_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Token invalido';
  END IF;
  IF v_tok.used_at IS NOT NULL THEN
    RAISE EXCEPTION 'Este enlace ya fue utilizado';
  END IF;
  IF v_tok.expires_at <= now() THEN
    RAISE EXCEPTION 'El enlace ha caducado';
  END IF;

  SELECT * INTO v_local FROM locales WHERE id = v_cust.local_id;

  IF v_tok.token_type = 'restore' THEN
    v_new_stamps := least(v_local.target_stamps, v_tok.stamps_amount);
    v_ev := 'restore';
  ELSE
    v_new_stamps := v_cust.stamps + v_tok.stamps_amount;
    v_ev := 'stamp_delivery';
  END IF;

  UPDATE delivery_tokens
  SET used_at = now(), claimed_by = v_cust.id
  WHERE id = v_tok.id;

  UPDATE customers
  SET stamps = v_new_stamps,
      just_redeemed = false,
      last_stamp_at = now()
  WHERE id = v_cust.id;

  INSERT INTO stamp_ledger (local_id, customer_id, staff_id, event_type, delta, cycle_snapshot, stamps_after, note)
  VALUES (v_cust.local_id, v_cust.id, v_tok.created_by, v_ev, v_tok.stamps_amount, v_cust.cycle, v_new_stamps, v_tok.token);

  RETURN jsonb_build_object(
    'success', true,
    'stamps', v_new_stamps,
    'target_stamps', v_local.target_stamps,
    'reward_unlocked', v_new_stamps >= v_local.target_stamps
  );
END;
$$;

-- RPC 8: Publicar promocion desde /admin/
CREATE OR REPLACE FUNCTION rpc_staff_publish_promotion(
  p_title text,
  p_body text,
  p_target_segment text DEFAULT 'all',
  p_cta_label text DEFAULT '',
  p_cta_url text DEFAULT '',
  p_hours_valid int DEFAULT 72
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_staff local_staff;
  v_promo promotions;
BEGIN
  v_staff := get_active_staff_record();
  IF v_staff.id IS NULL THEN
    RAISE EXCEPTION 'No autorizado';
  END IF;

  INSERT INTO promotions (local_id, title, body, target_segment, cta_label, cta_url, ends_at, created_by)
  VALUES (
    v_staff.local_id,
    left(trim(p_title), 80),
    left(trim(p_body), 240),
    p_target_segment,
    left(coalesce(p_cta_label, ''), 40),
    coalesce(p_cta_url, ''),
    now() + make_interval(hours => greatest(1, least(p_hours_valid, 720))),
    v_staff.id
  )
  RETURNING * INTO v_promo;

  RETURN to_jsonb(v_promo);
END;
$$;
