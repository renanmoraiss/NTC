\set ON_ERROR_STOP on
BEGIN;
SET LOCAL search_path = pg_catalog;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

DO $guard$
BEGIN
  IF current_database() <> 'ntc_cms_identity_poc'
    OR current_user <> 'ntc_cms_identity_poc'
    OR session_user <> current_user
    OR inet_server_addr() IS DISTINCT FROM inet '127.0.0.1'
    OR inet_server_port() IS DISTINCT FROM 5432
    OR NOT EXISTS (
      SELECT 1 FROM pg_catalog.pg_roles
      WHERE rolname = current_user
        AND NOT rolsuper AND NOT rolcreatedb AND NOT rolcreaterole
        AND NOT rolreplication AND NOT rolbypassrls
    )
  THEN
    RAISE EXCEPTION 'Banco experimental de identidade não autorizado.';
  END IF;
END;
$guard$;

DO $empty$
BEGIN
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts)
    OR NOT EXISTS (
      SELECT 1 FROM ntc_identity.control
      WHERE singleton AND NOT initialized AND active_administrators = 0
    )
  THEN
    RAISE EXCEPTION 'Esta etapa exige esquema experimental vazio.';
  END IF;
END;
$empty$;

CREATE TABLE ntc_identity.invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text COLLATE "C" NOT NULL,
  role text NOT NULL CHECK (role IN ('editor', 'author')),
  verifier bytea NOT NULL UNIQUE CHECK (octet_length(verifier) = 32),
  issued_by uuid NOT NULL REFERENCES ntc_identity.accounts(id),
  issuer_version bigint NOT NULL CHECK (issuer_version >= 1),
  issued_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  consumed_account_id uuid UNIQUE REFERENCES ntc_identity.accounts(id),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES ntc_identity.accounts(id),
  CHECK (octet_length(email) <= 254 AND email = lower(email)
    AND email ~ '^[a-z0-9_+.-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  CHECK (expires_at = issued_at + interval '24 hours'),
  CHECK ((consumed_at IS NULL) = (consumed_account_id IS NULL)),
  CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CHECK (consumed_at IS NULL OR (consumed_at >= issued_at AND consumed_at < expires_at)),
  CHECK (revoked_at IS NULL OR revoked_at >= issued_at),
  CHECK (consumed_at IS NULL OR revoked_at IS NULL)
);
CREATE UNIQUE INDEX invitation_pending_email
ON ntc_identity.invitations(email)
WHERE consumed_at IS NULL AND revoked_at IS NULL;

-- Dados do ator devem vir do servidor autenticado no futuro. Não é autenticação.
CREATE FUNCTION ntc_identity.require_invitation_admin(p_actor uuid, p_version bigint)
RETURNS void
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog
AS $function$
BEGIN
  PERFORM 1 FROM ntc_identity.accounts
  WHERE id = p_actor AND security_version = p_version
    AND role = 'administrator' AND status = 'active'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Operação não autorizada.';
  END IF;
END;
$function$;

CREATE FUNCTION ntc_identity.issue_invitation(
  p_actor uuid, p_version bigint, p_email text, p_role text, p_verifier bytea
)
RETURNS uuid
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  invitation_id uuid;
  issued timestamptz;
BEGIN
  PERFORM ntc_identity.require_invitation_admin(p_actor, p_version);
  IF p_role IS NULL OR p_role NOT IN ('editor', 'author')
    OR p_verifier IS NULL OR octet_length(p_verifier) <> 32
    OR p_email IS NULL OR octet_length(p_email) > 254
    OR p_email COLLATE "C" !~ '^[a-z0-9_+.-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$'
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Convite inválido.';
  END IF;
  IF EXISTS (SELECT 1 FROM ntc_identity.accounts WHERE email = p_email) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Convite indisponível.';
  END IF;
  issued := clock_timestamp();
  INSERT INTO ntc_identity.invitations (
    email, role, verifier, issued_by, issuer_version, issued_at, expires_at
  ) VALUES (p_email, p_role, p_verifier, p_actor, p_version, issued, issued + interval '24 hours')
  RETURNING id INTO invitation_id;
  RETURN invitation_id;
END;
$function$;

CREATE FUNCTION ntc_identity.consume_invitation(p_token text)
RETURNS uuid
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  digest bytea;
  invite ntc_identity.invitations%ROWTYPE;
  issuer_id uuid;
  issuer_epoch bigint;
  accepted timestamptz;
  account_id uuid;
BEGIN
  IF p_token IS NULL OR octet_length(p_token) <> 64
    OR p_token COLLATE "C" !~ '^[0-9a-f]{64}$'
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Convite indisponível.';
  END IF;
  digest := sha256(decode(p_token, 'hex'));

  -- Ordem de locks: conta emissora, depois convite. Releitura após espera.
  SELECT issued_by, issuer_version INTO issuer_id, issuer_epoch
  FROM ntc_identity.invitations WHERE verifier = digest;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Convite indisponível.';
  END IF;
  BEGIN
    PERFORM ntc_identity.require_invitation_admin(issuer_id, issuer_epoch);
  EXCEPTION WHEN insufficient_privilege THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Convite indisponível.';
  END;

  SELECT * INTO invite FROM ntc_identity.invitations
  WHERE verifier = digest FOR UPDATE;
  IF NOT FOUND OR invite.issued_by IS DISTINCT FROM issuer_id
    OR invite.issuer_version IS DISTINCT FROM issuer_epoch
    OR invite.consumed_at IS NOT NULL OR invite.revoked_at IS NOT NULL
  THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Convite indisponível.';
  END IF;

  -- Criar a conta e consumir o convite na mesma transação. O e-mail e o
  -- papel são os registrados no convite, nunca escolhidos pelo portador.
  INSERT INTO ntc_identity.accounts (email, role, status)
  VALUES (invite.email, invite.role, 'active')
  RETURNING id INTO account_id;

  -- Medir após as operações potencialmente bloqueantes.
  accepted := clock_timestamp();
  IF accepted >= invite.expires_at OR accepted < invite.issued_at THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Convite indisponível.';
  END IF;
  UPDATE ntc_identity.invitations
  SET consumed_at = accepted, consumed_account_id = account_id
  WHERE id = invite.id;
  RETURN account_id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Convite indisponível.';
END;
$function$;

CREATE FUNCTION ntc_identity.revoke_invitation(
  p_actor uuid, p_version bigint, p_invitation uuid
)
RETURNS void
LANGUAGE plpgsql VOLATILE
SET search_path = pg_catalog
AS $function$
BEGIN
  PERFORM ntc_identity.require_invitation_admin(p_actor, p_version);
  PERFORM 1 FROM ntc_identity.invitations
  WHERE id = p_invitation AND consumed_at IS NULL AND revoked_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Convite indisponível.';
  END IF;
  UPDATE ntc_identity.invitations
  SET revoked_at = clock_timestamp(), revoked_by = p_actor
  WHERE id = p_invitation;
END;
$function$;

REVOKE ALL ON ALL TABLES IN SCHEMA ntc_identity FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ntc_identity FROM PUBLIC;
COMMIT;
