-- Migracion de endurecimiento de seguridad (Fase 1)
-- Aplicable en Supabase SQL Editor o mediante supabase db push

-- 1. Determinismo en get_active_staff_record
CREATE OR REPLACE FUNCTION public.get_active_staff_record()
RETURNS local_staff
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT * FROM local_staff
  WHERE user_id = auth.uid() AND is_active = true
  ORDER BY created_at ASC
  LIMIT 1;
$$;

-- 2. Separar registro de recuperacion anonima (no exponer card_code existente por telefono)
CREATE OR REPLACE FUNCTION public.rpc_register_or_fetch_customer(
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
  v_clean_name text;
  v_code text;
BEGIN
  SELECT * INTO v_local FROM locales WHERE slug = p_local_slug LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Local no encontrado';
  END IF;

  v_clean_name := left(trim(coalesce(p_name, '')), 80);
  IF length(v_clean_name) < 2 THEN
    RAISE EXCEPTION 'Nombre invalido (minimo 2 caracteres)';
  END IF;

  v_clean_phone := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  IF length(v_clean_phone) < 9 OR length(v_clean_phone) > 15 THEN
    RAISE EXCEPTION 'Telefono invalido';
  END IF;

  SELECT * INTO v_cust FROM customers
  WHERE local_id = v_local.id AND phone = v_clean_phone
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION 'Ya existe una tarjeta con este numero. Pide tu codigo en caja o abre tu tarjeta guardada.';
  END IF;

  v_code := 'FC-' || upper(encode(gen_random_bytes(6), 'hex'));
  INSERT INTO customers (local_id, card_code, name, phone, birthdate)
  VALUES (v_local.id, v_code, v_clean_name, v_clean_phone, p_birthdate)
  RETURNING * INTO v_cust;

  RETURN jsonb_build_object(
    'card_code', v_cust.card_code,
    'name', v_cust.name,
    'phone_masked', left(v_cust.phone, 3) || ' *** *' || right(v_cust.phone, 2),
    'stamps', v_cust.stamps,
    'cycle', v_cust.cycle,
    'just_redeemed', v_cust.just_redeemed,
    'card_customization', v_cust.card_customization,
    'target_stamps', v_local.target_stamps,
    'reward_description', v_local.reward_description
  );
END;
$$;

-- 3. Ocultar PII completo en rpc_get_card_by_code
CREATE OR REPLACE FUNCTION public.rpc_get_card_by_code(p_card_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cust customers;
  v_local locales;
  v_promos jsonb;
  v_bday_today boolean;
BEGIN
  SELECT * INTO v_cust FROM customers WHERE card_code = p_card_code LIMIT 1;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  SELECT * INTO v_local FROM locales WHERE id = v_cust.local_id;

  v_bday_today := (
    v_cust.birthdate IS NOT NULL
    AND to_char(v_cust.birthdate, 'MM-DD') = to_char((now() AT TIME ZONE 'America/Lima')::date, 'MM-DD')
  );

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
    'phone_masked', left(v_cust.phone, 3) || ' *** *' || right(v_cust.phone, 2),
    'is_birthday_today', v_bday_today,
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

-- 4. Lista cerrada y regex en rpc_update_card_customization
CREATE OR REPLACE FUNCTION public.rpc_update_card_customization(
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
  v_preset text;
  v_accent text;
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

  v_preset := coalesce(p_customization->>'stylePreset', 'classic');
  IF v_preset NOT IN ('classic', 'midnight', 'sunset', 'mint') THEN
    v_preset := 'classic';
  END IF;

  v_accent := trim(coalesce(p_customization->>'accentHex', ''));
  IF v_accent !~ '^#[0-9a-fA-F]{6}$' THEN
    v_accent := '';
  END IF;

  v_safe := jsonb_build_object(
    'stylePreset', v_preset,
    'accentHex', v_accent
  );

  UPDATE customers
  SET card_customization = v_safe
  WHERE id = v_cust.id;

  RETURN v_safe;
END;
$$;

-- 5. Tope diario y limite de nota en rpc_staff_add_stamps
CREATE OR REPLACE FUNCTION public.rpc_staff_add_stamps(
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
  v_daily_stamps int;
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

  IF v_staff.role <> 'owner' THEN
    SELECT coalesce(sum(delta), 0) INTO v_daily_stamps
    FROM stamp_ledger
    WHERE customer_id = v_cust.id
      AND delta > 0
      AND created_at >= now() - interval '24 hours';
    IF v_daily_stamps + p_amount > 15 THEN
      RAISE EXCEPTION 'Limite diario de sellos alcanzado para este cliente';
    END IF;
  END IF;

  SELECT * INTO v_local FROM locales WHERE id = v_staff.local_id;
  v_new_stamps := v_cust.stamps + p_amount;

  UPDATE customers
  SET stamps = v_new_stamps,
      just_redeemed = false,
      last_stamp_at = now()
  WHERE id = v_cust.id;

  INSERT INTO stamp_ledger (local_id, customer_id, staff_id, event_type, delta, cycle_snapshot, stamps_after, note)
  VALUES (v_staff.local_id, v_cust.id, v_staff.id, 'stamp_scan', p_amount, v_cust.cycle, v_new_stamps, left(coalesce(p_note, ''), 120));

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

-- 6. Validacion de rol owner/cashier en rpc_staff_redeem_reward
CREATE OR REPLACE FUNCTION public.rpc_staff_redeem_reward(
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
  IF v_staff.id IS NULL OR v_staff.role NOT IN ('owner', 'cashier') THEN
    RAISE EXCEPTION 'No autorizado para canjear premios';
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
  VALUES (v_staff.local_id, v_cust.id, v_staff.id, v_ev, -v_local.target_stamps, v_cust.cycle, 0, left(v_local.reward_description, 120));

  RETURN jsonb_build_object(
    'card_code', v_cust.card_code,
    'name', v_cust.name,
    'stamps', 0,
    'cycle', v_new_cycle,
    'redeemed', true
  );
END;
$$;

-- 7. Validacion de rol y parametros en rpc_staff_create_token
CREATE OR REPLACE FUNCTION public.rpc_staff_create_token(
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
  IF v_staff.id IS NULL OR v_staff.role NOT IN ('owner', 'cashier') THEN
    RAISE EXCEPTION 'No autorizado para emitir tokens';
  END IF;
  IF p_type NOT IN ('delivery', 'restore') THEN
    RAISE EXCEPTION 'Tipo de token invalido';
  END IF;
  IF p_stamps_amount < 1 OR p_stamps_amount > 20 THEN
    RAISE EXCEPTION 'Cantidad de sellos fuera de rango';
  END IF;

  v_token := upper(left(p_type, 3)) || '-' || upper(encode(gen_random_bytes(5), 'hex'));
  v_exp := now() + make_interval(mins => greatest(5, least(p_ttl_minutes, 1440)));

  INSERT INTO delivery_tokens (local_id, token, token_type, stamps_amount, created_by, expires_at)
  VALUES (v_staff.local_id, v_token, p_type, p_stamps_amount, v_staff.id, v_exp);

  RETURN jsonb_build_object('token', v_token, 'expires_at', v_exp);
END;
$$;

-- 8. Validacion de rol y https:// en rpc_staff_publish_promotion
CREATE OR REPLACE FUNCTION public.rpc_staff_publish_promotion(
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
  v_safe_url text;
BEGIN
  v_staff := get_active_staff_record();
  IF v_staff.id IS NULL OR v_staff.role NOT IN ('owner', 'cashier') THEN
    RAISE EXCEPTION 'No autorizado para publicar promociones';
  END IF;
  IF p_target_segment NOT IN ('all', 'near_reward', 'inactive', 'birthday') THEN
    RAISE EXCEPTION 'Segmento invalido';
  END IF;

  v_safe_url := trim(coalesce(p_cta_url, ''));
  IF v_safe_url <> '' AND v_safe_url !~ '^https://' THEN
    RAISE EXCEPTION 'URL de CTA debe iniciar con https://';
  END IF;

  INSERT INTO promotions (local_id, title, body, target_segment, cta_label, cta_url, ends_at, created_by)
  VALUES (
    v_staff.local_id,
    left(trim(p_title), 80),
    left(trim(p_body), 240),
    p_target_segment,
    left(coalesce(p_cta_label, ''), 40),
    left(v_safe_url, 300),
    now() + make_interval(hours => greatest(1, least(p_hours_valid, 720))),
    v_staff.id
  )
  RETURNING * INTO v_promo;

  RETURN to_jsonb(v_promo);
END;
$$;

-- 9. Validacion https:// en rpc_save_push_subscription
CREATE OR REPLACE FUNCTION public.rpc_save_push_subscription(
  p_card_code text,
  p_endpoint text,
  p_p256dh text,
  p_auth text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cust customers;
  v_ep text;
  v_p256 text;
  v_auth text;
BEGIN
  v_ep := trim(coalesce(p_endpoint, ''));
  v_p256 := trim(coalesce(p_p256dh, ''));
  v_auth := trim(coalesce(p_auth, ''));

  IF v_ep = '' OR v_p256 = '' OR v_auth = '' THEN
    RAISE EXCEPTION 'Datos de suscripcion push incompletos';
  END IF;
  IF v_ep !~ '^https://' OR length(v_ep) > 1000 OR length(v_p256) > 300 OR length(v_auth) > 300 THEN
    RAISE EXCEPTION 'Endpoint o llaves push invalidos';
  END IF;

  SELECT * INTO v_cust FROM customers WHERE card_code = p_card_code LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Tarjeta no encontrada';
  END IF;

  INSERT INTO push_subscriptions (local_id, customer_id, endpoint, p256dh, auth, updated_at)
  VALUES (v_cust.local_id, v_cust.id, v_ep, v_p256, v_auth, now())
  ON CONFLICT (endpoint) DO UPDATE SET
    local_id = EXCLUDED.local_id,
    customer_id = EXCLUDED.customer_id,
    p256dh = EXCLUDED.p256dh,
    auth = EXCLUDED.auth,
    updated_at = now();

  RETURN jsonb_build_object('success', true);
END;
$$;

-- 10. Politicas RLS de promotions por rol
DROP POLICY IF EXISTS "staff_manage_local_promotions" ON promotions;
CREATE POLICY "staff_read_local_promotions" ON promotions
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM local_staff s
      WHERE s.local_id = promotions.local_id AND s.user_id = auth.uid() AND s.is_active = true
    )
  );
CREATE POLICY "staff_write_local_promotions" ON promotions
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM local_staff s
      WHERE s.local_id = promotions.local_id
        AND s.user_id = auth.uid()
        AND s.is_active = true
        AND s.role IN ('owner', 'cashier')
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM local_staff s
      WHERE s.local_id = promotions.local_id
        AND s.user_id = auth.uid()
        AND s.is_active = true
        AND s.role IN ('owner', 'cashier')
    )
  );

-- 11. Revocar EXECUTE de funciones internas/staff al rol anon y PUBLIC
REVOKE EXECUTE ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.get_active_staff_record() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_staff_record() TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.rpc_staff_lookup_customer(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_staff_lookup_customer(text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.rpc_staff_add_stamps(text, int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_staff_add_stamps(text, int, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.rpc_staff_redeem_reward(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_staff_redeem_reward(text, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.rpc_staff_create_token(text, int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_staff_create_token(text, int, int) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.rpc_staff_publish_promotion(text, text, text, text, text, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_staff_publish_promotion(text, text, text, text, text, int) TO authenticated, service_role;
