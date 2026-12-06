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

CREATE SCHEMA ntc_identity;
REVOKE ALL ON SCHEMA ntc_identity FROM PUBLIC;

CREATE TABLE ntc_identity.control (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  initialized boolean NOT NULL DEFAULT false,
  active_administrators integer NOT NULL DEFAULT 0,
  CHECK (
    (NOT initialized AND active_administrators = 0)
    OR (initialized AND active_administrators >= 1)
  )
);
INSERT INTO ntc_identity.control DEFAULT VALUES;

CREATE TABLE ntc_identity.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text COLLATE "C" NOT NULL UNIQUE,
  role text NOT NULL CHECK (role IN ('administrator', 'editor', 'author')),
  status text NOT NULL CHECK (status IN ('invited', 'active', 'suspended')),
  security_version bigint NOT NULL DEFAULT 1 CHECK (security_version >= 1),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (
    octet_length(email) <= 254
    AND email = lower(email)
    AND email ~ '^[a-z0-9_+.-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$'
  )
);

-- Esta regra roda no banco, não somente em um check-then-act da aplicação.
-- O contador e a alteração da conta participam da mesma transação.
CREATE FUNCTION ntc_identity.guard_account()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Exclusão de identidade não permitida.';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.email IS DISTINCT FROM OLD.email
      OR NEW.created_at IS DISTINCT FROM OLD.created_at
    THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Identidade imutável nesta etapa.';
    END IF;

    IF OLD.status <> NEW.status AND NOT (
      (OLD.status = 'invited' AND NEW.status = 'active')
      OR (OLD.status = 'active' AND NEW.status = 'suspended')
      OR (OLD.status = 'suspended' AND NEW.status = 'active')
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Transição de identidade inválida.';
    END IF;

    NEW.security_version := OLD.security_version + CASE
      WHEN NEW.role IS DISTINCT FROM OLD.role OR NEW.status IS DISTINCT FROM OLD.status
        THEN 1 ELSE 0
    END;
    NEW.updated_at := clock_timestamp();
  ELSE
    NEW.security_version := 1;
    NEW.created_at := clock_timestamp();
    NEW.updated_at := NEW.created_at;
  END IF;

  RETURN NEW;
END;
$function$;

CREATE TRIGGER account_guard
BEFORE INSERT OR UPDATE OR DELETE ON ntc_identity.accounts
FOR EACH ROW EXECUTE FUNCTION ntc_identity.guard_account();

-- AFTER garante que INSERT ... ON CONFLICT DO NOTHING não contabilize
-- uma linha que não foi criada; UPSERT contabiliza apenas a alteração efetiva.
CREATE FUNCTION ntc_identity.count_active_administrators()
RETURNS trigger
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  previous_admin integer := 0;
  next_admin integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    previous_admin := CASE
      WHEN OLD.role = 'administrator' AND OLD.status = 'active' THEN 1 ELSE 0
    END;
  END IF;
  next_admin := CASE
    WHEN NEW.role = 'administrator' AND NEW.status = 'active' THEN 1 ELSE 0
  END;

  -- UPDATE do singleton serializa escritores. O predicado é reavaliado
  -- após esperar pelo escritor anterior em READ COMMITTED.
  UPDATE ntc_identity.control
  SET initialized = true,
      active_administrators = active_administrators + next_admin - previous_admin
  WHERE singleton
    AND active_administrators + next_admin - previous_admin >= 1;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'Ao menos um administrador ativo deve permanecer.';
  END IF;
  RETURN NULL;
END;
$function$;

CREATE TRIGGER account_count
AFTER INSERT OR UPDATE ON ntc_identity.accounts
FOR EACH ROW EXECUTE FUNCTION ntc_identity.count_active_administrators();

CREATE FUNCTION ntc_identity.deny_truncate()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = pg_catalog
AS $function$
BEGIN
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'TRUNCATE não permitido.';
END;
$function$;

CREATE TRIGGER accounts_no_truncate
BEFORE TRUNCATE ON ntc_identity.accounts
FOR EACH STATEMENT EXECUTE FUNCTION ntc_identity.deny_truncate();

-- Somente o operador local pode chamar esta função no experimento.
-- Ainda não cria senha, segredo MFA, convite ou sessão.
CREATE FUNCTION ntc_identity.bootstrap_admin(p_email text)
RETURNS uuid
LANGUAGE plpgsql
VOLATILE
SET search_path = pg_catalog
AS $function$
DECLARE
  already_initialized boolean;
  account_id uuid;
BEGIN
  SELECT initialized INTO STRICT already_initialized
  FROM ntc_identity.control WHERE singleton FOR UPDATE;

  IF already_initialized THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Bootstrap já realizado.';
  END IF;

  INSERT INTO ntc_identity.accounts (email, role, status)
  VALUES (p_email, 'administrator', 'active')
  RETURNING id INTO account_id;
  RETURN account_id;
END;
$function$;

REVOKE ALL ON ALL TABLES IN SCHEMA ntc_identity FROM PUBLIC;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA ntc_identity FROM PUBLIC;
COMMIT;
