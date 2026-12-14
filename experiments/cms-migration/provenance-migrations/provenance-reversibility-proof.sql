-- Disposable provenance proof only. No migration ledger changes.
\set ON_ERROR_STOP on
BEGIN;
DO $$
BEGIN
  IF current_database() <> 'ntc_cms_provenance_poc'
     OR current_user <> 'ntc_cms_provenance_poc'
     OR session_user <> current_user
     OR NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = current_database()
       AND shobj_description(oid, 'pg_database') = 'ntc-cms-provenance-disposable-v1') THEN
    RAISE EXCEPTION 'Wrong disposable database or role';
  END IF;
  IF EXISTS (SELECT 1 FROM public.import_provenance)
     OR EXISTS (SELECT 1 FROM public.payload_locked_documents_rels WHERE import_provenance_id IS NOT NULL) THEN
    RAISE EXCEPTION 'Fresh provenance schema required';
  END IF;
END $$;
-- Exact corrected down SQL.

  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_import_provenance_fk";
  DROP INDEX "payload_locked_documents_rels_import_provenance_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "import_provenance_id";
  DROP TABLE "import_provenance";
  DROP TYPE "public"."enum_import_provenance_content_collection";
DO $$
BEGIN
  IF to_regclass('public.import_provenance') IS NOT NULL
     OR to_regtype('public.enum_import_provenance_content_collection') IS NOT NULL
     OR EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public'
       AND table_name = 'payload_locked_documents_rels' AND column_name = 'import_provenance_id')
     OR to_regclass('public.entries') IS NULL
     OR to_regclass('public.categories') IS NULL
     OR to_regclass('public.payload_locked_documents_rels') IS NULL THEN
    RAISE EXCEPTION 'Incorrect down schema';
  END IF;
END $$;
-- Exact reviewed up SQL.

   CREATE TYPE "public"."enum_import_provenance_content_collection" AS ENUM('categories', 'entries', 'services', 'laboratories', 'equipment', 'people', 'partners', 'publications', 'projects', 'media');
  CREATE TABLE "import_provenance" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"logical_key" varchar NOT NULL,
  	"physical_key" varchar NOT NULL,
  	"content_collection" "enum_import_provenance_content_collection" NOT NULL,
  	"document_id" numeric NOT NULL,
  	"operation_fingerprint" varchar NOT NULL,
  	"data_fingerprint" varchar NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "import_provenance_id" integer;
  CREATE UNIQUE INDEX "import_provenance_logical_key_idx" ON "import_provenance" USING btree ("logical_key");
  CREATE UNIQUE INDEX "import_provenance_physical_key_idx" ON "import_provenance" USING btree ("physical_key");
  CREATE INDEX "import_provenance_updated_at_idx" ON "import_provenance" USING btree ("updated_at");
  CREATE INDEX "import_provenance_created_at_idx" ON "import_provenance" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_import_provenance_fk" FOREIGN KEY ("import_provenance_id") REFERENCES "public"."import_provenance"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_import_provenance_id_idx" ON "payload_locked_documents_rels" USING btree ("import_provenance_id");
DO $$
BEGIN
  IF to_regclass('public.import_provenance') IS NULL
     OR (SELECT count(*) FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
         WHERE i.indrelid = 'public.import_provenance'::regclass AND i.indisunique AND i.indisvalid
           AND c.relname IN ('import_provenance_logical_key_idx', 'import_provenance_physical_key_idx')) <> 2
     OR NOT EXISTS (SELECT 1 FROM pg_constraint
         WHERE conrelid = 'public.payload_locked_documents_rels'::regclass
           AND conname = 'payload_locked_documents_rels_import_provenance_fk'
           AND confrelid = 'public.import_provenance'::regclass AND convalidated) THEN
    RAISE EXCEPTION 'Incorrect restored schema';
  END IF;
END $$;
ROLLBACK;
SELECT 'Provenance down/up SQL proof passed; transaction rolled back.' AS result;
