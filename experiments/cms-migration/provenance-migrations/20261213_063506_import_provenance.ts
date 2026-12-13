import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres';

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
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
  CREATE INDEX "payload_locked_documents_rels_import_provenance_id_idx" ON "payload_locked_documents_rels" USING btree ("import_provenance_id");`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_import_provenance_fk";
  DROP INDEX "payload_locked_documents_rels_import_provenance_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "import_provenance_id";
  DROP TABLE "import_provenance";
  DROP TYPE "public"."enum_import_provenance_content_collection";`);
}
