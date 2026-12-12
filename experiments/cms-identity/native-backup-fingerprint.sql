-- Valor usado somente em comparação privada no shell; não publicar o digest.
SELECT encode(sha256(convert_to(jsonb_build_array(
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.users t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.users_sessions t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY account_id) FROM public.ntc_native_totp t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY factor_id, digest) FROM public.ntc_native_recovery t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.foundation_probes t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM public.payload_migrations t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY singleton) FROM public.ntc_identity_bootstrap t),
  (SELECT jsonb_agg(to_jsonb(t) ORDER BY id) FROM ntc_security.events t)
)::text, 'UTF8')), 'hex');
