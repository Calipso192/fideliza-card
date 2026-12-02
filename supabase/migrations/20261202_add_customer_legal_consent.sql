-- Migracion: Consentimiento legal verificable (Ley N 29733 / D.S. N 016-2024-JUS / INDECOPI)

ALTER TABLE public.customers
  ADD COLUMN IF NOT EXISTS accepted_terms_at timestamptz,
  ADD COLUMN IF NOT EXISTS accepted_terms_version text,
  ADD COLUMN IF NOT EXISTS marketing_opt_in boolean NOT NULL DEFAULT false;

REVOKE EXECUTE ON FUNCTION public.rpc_register_or_fetch_customer(text, text, text, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.rpc_register_or_fetch_customer(
  p_local_slug text,
  p_name text,
  p_phone text,
  p_birthdate date DEFAULT NULL,
  p_accepted_terms boolean DEFAULT false,
  p_terms_version text DEFAULT '2026-12-01',
  p_marketing_opt_in boolean DEFAULT false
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
  v_terms_version text;
  v_code text;
BEGIN
  IF NOT COALESCE(p_accepted_terms, false) THEN
    RAISE EXCEPTION 'Debes aceptar la Politica de Privacidad y Terminos del programa.';
  END IF;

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

  v_terms_version := left(trim(coalesce(p_terms_version, '2026-12-01')), 32);
  v_code := 'FC-' || upper(encode(gen_random_bytes(6), 'hex'));
  INSERT INTO customers (
    local_id,
    card_code,
    name,
    phone,
    birthdate,
    accepted_terms_at,
    accepted_terms_version,
    marketing_opt_in
  )
  VALUES (
    v_local.id,
    v_code,
    v_clean_name,
    v_clean_phone,
    p_birthdate,
    now(),
    v_terms_version,
    COALESCE(p_marketing_opt_in, false)
  )
  RETURNING * INTO v_cust;

  RETURN jsonb_build_object(
    'card_code', v_cust.card_code,
    'name', v_cust.name,
    'phone_masked', left(v_cust.phone, 3) || ' *** *' || right(v_cust.phone, 2),
    'stamps', v_cust.stamps,
    'cycle', v_cust.cycle,
    'just_redeemed', v_cust.just_redeemed,
    'card_customization', v_cust.card_customization,
    'accepted_terms_at', v_cust.accepted_terms_at,
    'accepted_terms_version', v_cust.accepted_terms_version,
    'marketing_opt_in', v_cust.marketing_opt_in,
    'target_stamps', v_local.target_stamps,
    'reward_description', v_local.reward_description
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.rpc_register_or_fetch_customer(text, text, text, date, boolean, text, boolean) TO anon, authenticated;
