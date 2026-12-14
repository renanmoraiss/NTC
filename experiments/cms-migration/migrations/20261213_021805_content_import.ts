import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres';

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_users_role" AS ENUM('administrator', 'editor', 'author');
  CREATE TYPE "public"."enum_users_status" AS ENUM('active', 'suspended');
  CREATE TYPE "public"."enum_entries_blocks_paragraph_runs_format" AS ENUM('plain', 'strong', 'emphasis', 'both');
  CREATE TYPE "public"."enum_entries_blocks_heading_level" AS ENUM('h2', 'h3', 'h4');
  CREATE TYPE "public"."enum_entries_blocks_list_items_runs_format" AS ENUM('plain', 'strong', 'emphasis', 'both');
  CREATE TYPE "public"."enum_entries_blocks_list_style" AS ENUM('unordered', 'ordered');
  CREATE TYPE "public"."enum_entries_kind" AS ENUM('page', 'post');
  CREATE TYPE "public"."enum_entries_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__entries_v_blocks_paragraph_runs_format" AS ENUM('plain', 'strong', 'emphasis', 'both');
  CREATE TYPE "public"."enum__entries_v_blocks_heading_level" AS ENUM('h2', 'h3', 'h4');
  CREATE TYPE "public"."enum__entries_v_blocks_list_items_runs_format" AS ENUM('plain', 'strong', 'emphasis', 'both');
  CREATE TYPE "public"."enum__entries_v_blocks_list_style" AS ENUM('unordered', 'ordered');
  CREATE TYPE "public"."enum__entries_v_version_kind" AS ENUM('page', 'post');
  CREATE TYPE "public"."enum__entries_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_categories_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__categories_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_laboratories_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__laboratories_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_equipment_kind" AS ENUM('equipment', 'resource', 'software');
  CREATE TYPE "public"."enum_equipment_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__equipment_v_version_kind" AS ENUM('equipment', 'resource', 'software');
  CREATE TYPE "public"."enum__equipment_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_people_membership" AS ENUM('current', 'former', 'unverified');
  CREATE TYPE "public"."enum_people_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__people_v_version_membership" AS ENUM('current', 'former', 'unverified');
  CREATE TYPE "public"."enum__people_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_publications_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__publications_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_partners_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__partners_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_projects_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__projects_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_services_blocks_paragraph_runs_format" AS ENUM('plain', 'strong', 'emphasis', 'both');
  CREATE TYPE "public"."enum_services_blocks_heading_level" AS ENUM('h2', 'h3', 'h4');
  CREATE TYPE "public"."enum_services_blocks_list_items_runs_format" AS ENUM('plain', 'strong', 'emphasis', 'both');
  CREATE TYPE "public"."enum_services_blocks_list_style" AS ENUM('unordered', 'ordered');
  CREATE TYPE "public"."enum_services_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__services_v_blocks_paragraph_runs_format" AS ENUM('plain', 'strong', 'emphasis', 'both');
  CREATE TYPE "public"."enum__services_v_blocks_heading_level" AS ENUM('h2', 'h3', 'h4');
  CREATE TYPE "public"."enum__services_v_blocks_list_items_runs_format" AS ENUM('plain', 'strong', 'emphasis', 'both');
  CREATE TYPE "public"."enum__services_v_blocks_list_style" AS ENUM('unordered', 'ordered');
  CREATE TYPE "public"."enum__services_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_media_rights" AS ENUM('unverified', 'authorized', 'restricted');
  CREATE TYPE "public"."enum_media_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__media_v_version_rights" AS ENUM('unverified', 'authorized', 'restricted');
  CREATE TYPE "public"."enum__media_v_version_status" AS ENUM('draft', 'published');
  CREATE TABLE "users_sessions" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"mfa_factor" varchar,
  	"mfa_seen" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone,
  	"expires_at" timestamp(3) with time zone NOT NULL
  );
  
  CREATE TABLE "users" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"role" "enum_users_role" NOT NULL,
  	"status" "enum_users_status" NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"email" varchar NOT NULL,
  	"reset_password_token" varchar,
  	"reset_password_expiration" timestamp(3) with time zone,
  	"salt" varchar,
  	"hash" varchar,
  	"reset_password_requested_at" timestamp(3) with time zone,
  	"_verified" boolean,
  	"_verificationtoken" varchar,
  	"login_attempts" numeric DEFAULT 0,
  	"lock_until" timestamp(3) with time zone
  );
  
  CREATE TABLE "entries_blocks_paragraph_runs" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"format" "enum_entries_blocks_paragraph_runs_format" DEFAULT 'plain',
  	"href" varchar
  );
  
  CREATE TABLE "entries_blocks_paragraph" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"block_name" varchar
  );
  
  CREATE TABLE "entries_blocks_heading" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"level" "enum_entries_blocks_heading_level" DEFAULT 'h2',
  	"block_name" varchar
  );
  
  CREATE TABLE "entries_blocks_list_items_runs" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"format" "enum_entries_blocks_list_items_runs_format" DEFAULT 'plain',
  	"href" varchar
  );
  
  CREATE TABLE "entries_blocks_list_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "entries_blocks_list" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"style" "enum_entries_blocks_list_style" DEFAULT 'unordered',
  	"block_name" varchar
  );
  
  CREATE TABLE "entries_blocks_image" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"media_id" integer,
  	"alt" varchar,
  	"caption" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "entries" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"owner_id" integer,
  	"slug" varchar,
  	"title" varchar,
  	"kind" "enum_entries_kind" DEFAULT 'page',
  	"summary" varchar,
  	"publication_date" timestamp(3) with time zone,
  	"source_date" varchar,
  	"source_modified" varchar,
  	"cover_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_entries_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "entries_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"categories_id" integer
  );
  
  CREATE TABLE "_entries_v_blocks_paragraph_runs" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"format" "enum__entries_v_blocks_paragraph_runs_format" DEFAULT 'plain',
  	"href" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_entries_v_blocks_paragraph" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_entries_v_blocks_heading" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"level" "enum__entries_v_blocks_heading_level" DEFAULT 'h2',
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_entries_v_blocks_list_items_runs" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"format" "enum__entries_v_blocks_list_items_runs_format" DEFAULT 'plain',
  	"href" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_entries_v_blocks_list_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_entries_v_blocks_list" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"style" "enum__entries_v_blocks_list_style" DEFAULT 'unordered',
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_entries_v_blocks_image" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"media_id" integer,
  	"alt" varchar,
  	"caption" varchar,
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_entries_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_owner_id" integer,
  	"version_slug" varchar,
  	"version_title" varchar,
  	"version_kind" "enum__entries_v_version_kind" DEFAULT 'page',
  	"version_summary" varchar,
  	"version_publication_date" timestamp(3) with time zone,
  	"version_source_date" varchar,
  	"version_source_modified" varchar,
  	"version_cover_id" integer,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__entries_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "_entries_v_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"categories_id" integer
  );
  
  CREATE TABLE "categories" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"owner_id" integer,
  	"slug" varchar,
  	"title" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_categories_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "_categories_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_owner_id" integer,
  	"version_slug" varchar,
  	"version_title" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__categories_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "laboratories" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"owner_id" integer,
  	"slug" varchar,
  	"title" varchar,
  	"code" varchar,
  	"area" varchar,
  	"description" varchar,
  	"installations" varchar,
  	"registry_url" varchar,
  	"source" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_laboratories_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "laboratories_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"services_id" integer,
  	"media_id" integer
  );
  
  CREATE TABLE "_laboratories_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_owner_id" integer,
  	"version_slug" varchar,
  	"version_title" varchar,
  	"version_code" varchar,
  	"version_area" varchar,
  	"version_description" varchar,
  	"version_installations" varchar,
  	"version_registry_url" varchar,
  	"version_source" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__laboratories_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "_laboratories_v_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"services_id" integer,
  	"media_id" integer
  );
  
  CREATE TABLE "equipment" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"owner_id" integer,
  	"slug" varchar,
  	"title" varchar,
  	"laboratory_id" integer,
  	"kind" "enum_equipment_kind" DEFAULT 'equipment',
  	"brand" varchar,
  	"model" varchar,
  	"year" numeric,
  	"description" varchar,
  	"source" varchar,
  	"photo_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_equipment_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "_equipment_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_owner_id" integer,
  	"version_slug" varchar,
  	"version_title" varchar,
  	"version_laboratory_id" integer,
  	"version_kind" "enum__equipment_v_version_kind" DEFAULT 'equipment',
  	"version_brand" varchar,
  	"version_model" varchar,
  	"version_year" numeric,
  	"version_description" varchar,
  	"version_source" varchar,
  	"version_photo_id" integer,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__equipment_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "people" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"owner_id" integer,
  	"slug" varchar,
  	"title" varchar,
  	"position" varchar,
  	"membership" "enum_people_membership" DEFAULT 'unverified',
  	"biography" varchar,
  	"profile_url" varchar,
  	"lattes_url" varchar,
  	"linkedin_url" varchar,
  	"public_email" varchar,
  	"training_group" varchar,
  	"source" varchar,
  	"portrait_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_people_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "_people_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_owner_id" integer,
  	"version_slug" varchar,
  	"version_title" varchar,
  	"version_position" varchar,
  	"version_membership" "enum__people_v_version_membership" DEFAULT 'unverified',
  	"version_biography" varchar,
  	"version_profile_url" varchar,
  	"version_lattes_url" varchar,
  	"version_linkedin_url" varchar,
  	"version_public_email" varchar,
  	"version_training_group" varchar,
  	"version_source" varchar,
  	"version_portrait_id" integer,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__people_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "publications" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"owner_id" integer,
  	"slug" varchar,
  	"title" varchar,
  	"citation" varchar,
  	"year" numeric,
  	"publication_url" varchar,
  	"doi" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_publications_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "publications_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"people_id" integer
  );
  
  CREATE TABLE "_publications_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_owner_id" integer,
  	"version_slug" varchar,
  	"version_title" varchar,
  	"version_citation" varchar,
  	"version_year" numeric,
  	"version_publication_url" varchar,
  	"version_doi" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__publications_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "_publications_v_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"people_id" integer
  );
  
  CREATE TABLE "partners" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"owner_id" integer,
  	"slug" varchar,
  	"title" varchar,
  	"description" varchar,
  	"website" varchar,
  	"logo_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_partners_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "_partners_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_owner_id" integer,
  	"version_slug" varchar,
  	"version_title" varchar,
  	"version_description" varchar,
  	"version_website" varchar,
  	"version_logo_id" integer,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__partners_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "projects" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"owner_id" integer,
  	"slug" varchar,
  	"title" varchar,
  	"description" varchar,
  	"source" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_projects_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "projects_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"people_id" integer,
  	"partners_id" integer,
  	"laboratories_id" integer
  );
  
  CREATE TABLE "_projects_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_owner_id" integer,
  	"version_slug" varchar,
  	"version_title" varchar,
  	"version_description" varchar,
  	"version_source" varchar,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__projects_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "_projects_v_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"people_id" integer,
  	"partners_id" integer,
  	"laboratories_id" integer
  );
  
  CREATE TABLE "services_blocks_paragraph_runs" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"format" "enum_services_blocks_paragraph_runs_format" DEFAULT 'plain',
  	"href" varchar
  );
  
  CREATE TABLE "services_blocks_paragraph" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"block_name" varchar
  );
  
  CREATE TABLE "services_blocks_heading" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"level" "enum_services_blocks_heading_level" DEFAULT 'h2',
  	"block_name" varchar
  );
  
  CREATE TABLE "services_blocks_list_items_runs" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"format" "enum_services_blocks_list_items_runs_format" DEFAULT 'plain',
  	"href" varchar
  );
  
  CREATE TABLE "services_blocks_list_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL
  );
  
  CREATE TABLE "services_blocks_list" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"style" "enum_services_blocks_list_style" DEFAULT 'unordered',
  	"block_name" varchar
  );
  
  CREATE TABLE "services_blocks_image" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"media_id" integer,
  	"alt" varchar,
  	"caption" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "services" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"owner_id" integer,
  	"slug" varchar,
  	"title" varchar,
  	"description" varchar,
  	"page_id" integer,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_services_status" DEFAULT 'draft'
  );
  
  CREATE TABLE "_services_v_blocks_paragraph_runs" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"format" "enum__services_v_blocks_paragraph_runs_format" DEFAULT 'plain',
  	"href" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_services_v_blocks_paragraph" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_services_v_blocks_heading" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"level" "enum__services_v_blocks_heading_level" DEFAULT 'h2',
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_services_v_blocks_list_items_runs" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"format" "enum__services_v_blocks_list_items_runs_format" DEFAULT 'plain',
  	"href" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_services_v_blocks_list_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_services_v_blocks_list" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"style" "enum__services_v_blocks_list_style" DEFAULT 'unordered',
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_services_v_blocks_image" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"media_id" integer,
  	"alt" varchar,
  	"caption" varchar,
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_services_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_owner_id" integer,
  	"version_slug" varchar,
  	"version_title" varchar,
  	"version_description" varchar,
  	"version_page_id" integer,
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__services_v_version_status" DEFAULT 'draft',
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "media" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"owner_id" integer,
  	"title" varchar,
  	"alt" varchar,
  	"credit" varchar,
  	"source" varchar,
  	"source_path" varchar,
  	"source_digest" varchar,
  	"rights" "enum_media_rights" DEFAULT 'unverified',
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"_status" "enum_media_status" DEFAULT 'draft',
  	"url" varchar,
  	"thumbnail_u_r_l" varchar,
  	"filename" varchar,
  	"mime_type" varchar,
  	"filesize" numeric,
  	"width" numeric,
  	"height" numeric,
  	"focal_x" numeric,
  	"focal_y" numeric
  );
  
  CREATE TABLE "_media_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"parent_id" integer,
  	"version_owner_id" integer,
  	"version_title" varchar,
  	"version_alt" varchar,
  	"version_credit" varchar,
  	"version_source" varchar,
  	"version_source_path" varchar,
  	"version_source_digest" varchar,
  	"version_rights" "enum__media_v_version_rights" DEFAULT 'unverified',
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"version__status" "enum__media_v_version_status" DEFAULT 'draft',
  	"version_url" varchar,
  	"version_thumbnail_u_r_l" varchar,
  	"version_filename" varchar,
  	"version_mime_type" varchar,
  	"version_filesize" numeric,
  	"version_width" numeric,
  	"version_height" numeric,
  	"version_focal_x" numeric,
  	"version_focal_y" numeric,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean
  );
  
  CREATE TABLE "payload_kv" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar NOT NULL,
  	"data" jsonb NOT NULL
  );
  
  CREATE TABLE "payload_locked_documents" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"global_slug" varchar,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_locked_documents_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer,
  	"entries_id" integer,
  	"categories_id" integer,
  	"laboratories_id" integer,
  	"equipment_id" integer,
  	"people_id" integer,
  	"publications_id" integer,
  	"partners_id" integer,
  	"projects_id" integer,
  	"services_id" integer,
  	"media_id" integer
  );
  
  CREATE TABLE "payload_preferences" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"key" varchar,
  	"value" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "payload_preferences_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"users_id" integer
  );
  
  CREATE TABLE "payload_migrations" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar,
  	"batch" numeric,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "users_sessions" ADD CONSTRAINT "users_sessions_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entries_blocks_paragraph_runs" ADD CONSTRAINT "entries_blocks_paragraph_runs_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."entries_blocks_paragraph"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entries_blocks_paragraph" ADD CONSTRAINT "entries_blocks_paragraph_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entries_blocks_heading" ADD CONSTRAINT "entries_blocks_heading_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entries_blocks_list_items_runs" ADD CONSTRAINT "entries_blocks_list_items_runs_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."entries_blocks_list_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entries_blocks_list_items" ADD CONSTRAINT "entries_blocks_list_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."entries_blocks_list"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entries_blocks_list" ADD CONSTRAINT "entries_blocks_list_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entries_blocks_image" ADD CONSTRAINT "entries_blocks_image_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "entries_blocks_image" ADD CONSTRAINT "entries_blocks_image_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entries" ADD CONSTRAINT "entries_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "entries" ADD CONSTRAINT "entries_cover_id_media_id_fk" FOREIGN KEY ("cover_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "entries_rels" ADD CONSTRAINT "entries_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "entries_rels" ADD CONSTRAINT "entries_rels_categories_fk" FOREIGN KEY ("categories_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entries_v_blocks_paragraph_runs" ADD CONSTRAINT "_entries_v_blocks_paragraph_runs_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_entries_v_blocks_paragraph"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entries_v_blocks_paragraph" ADD CONSTRAINT "_entries_v_blocks_paragraph_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_entries_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entries_v_blocks_heading" ADD CONSTRAINT "_entries_v_blocks_heading_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_entries_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entries_v_blocks_list_items_runs" ADD CONSTRAINT "_entries_v_blocks_list_items_runs_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_entries_v_blocks_list_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entries_v_blocks_list_items" ADD CONSTRAINT "_entries_v_blocks_list_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_entries_v_blocks_list"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entries_v_blocks_list" ADD CONSTRAINT "_entries_v_blocks_list_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_entries_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entries_v_blocks_image" ADD CONSTRAINT "_entries_v_blocks_image_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_entries_v_blocks_image" ADD CONSTRAINT "_entries_v_blocks_image_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_entries_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entries_v" ADD CONSTRAINT "_entries_v_parent_id_entries_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."entries"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_entries_v" ADD CONSTRAINT "_entries_v_version_owner_id_users_id_fk" FOREIGN KEY ("version_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_entries_v" ADD CONSTRAINT "_entries_v_version_cover_id_media_id_fk" FOREIGN KEY ("version_cover_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_entries_v_rels" ADD CONSTRAINT "_entries_v_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_entries_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_entries_v_rels" ADD CONSTRAINT "_entries_v_rels_categories_fk" FOREIGN KEY ("categories_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "categories" ADD CONSTRAINT "categories_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_categories_v" ADD CONSTRAINT "_categories_v_parent_id_categories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."categories"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_categories_v" ADD CONSTRAINT "_categories_v_version_owner_id_users_id_fk" FOREIGN KEY ("version_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "laboratories" ADD CONSTRAINT "laboratories_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "laboratories_rels" ADD CONSTRAINT "laboratories_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."laboratories"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "laboratories_rels" ADD CONSTRAINT "laboratories_rels_services_fk" FOREIGN KEY ("services_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "laboratories_rels" ADD CONSTRAINT "laboratories_rels_media_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_laboratories_v" ADD CONSTRAINT "_laboratories_v_parent_id_laboratories_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."laboratories"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_laboratories_v" ADD CONSTRAINT "_laboratories_v_version_owner_id_users_id_fk" FOREIGN KEY ("version_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_laboratories_v_rels" ADD CONSTRAINT "_laboratories_v_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_laboratories_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_laboratories_v_rels" ADD CONSTRAINT "_laboratories_v_rels_services_fk" FOREIGN KEY ("services_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_laboratories_v_rels" ADD CONSTRAINT "_laboratories_v_rels_media_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "equipment" ADD CONSTRAINT "equipment_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "equipment" ADD CONSTRAINT "equipment_laboratory_id_laboratories_id_fk" FOREIGN KEY ("laboratory_id") REFERENCES "public"."laboratories"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "equipment" ADD CONSTRAINT "equipment_photo_id_media_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_equipment_v" ADD CONSTRAINT "_equipment_v_parent_id_equipment_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."equipment"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_equipment_v" ADD CONSTRAINT "_equipment_v_version_owner_id_users_id_fk" FOREIGN KEY ("version_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_equipment_v" ADD CONSTRAINT "_equipment_v_version_laboratory_id_laboratories_id_fk" FOREIGN KEY ("version_laboratory_id") REFERENCES "public"."laboratories"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_equipment_v" ADD CONSTRAINT "_equipment_v_version_photo_id_media_id_fk" FOREIGN KEY ("version_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "people" ADD CONSTRAINT "people_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "people" ADD CONSTRAINT "people_portrait_id_media_id_fk" FOREIGN KEY ("portrait_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_people_v" ADD CONSTRAINT "_people_v_parent_id_people_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_people_v" ADD CONSTRAINT "_people_v_version_owner_id_users_id_fk" FOREIGN KEY ("version_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_people_v" ADD CONSTRAINT "_people_v_version_portrait_id_media_id_fk" FOREIGN KEY ("version_portrait_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "publications" ADD CONSTRAINT "publications_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "publications_rels" ADD CONSTRAINT "publications_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."publications"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "publications_rels" ADD CONSTRAINT "publications_rels_people_fk" FOREIGN KEY ("people_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_publications_v" ADD CONSTRAINT "_publications_v_parent_id_publications_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."publications"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_publications_v" ADD CONSTRAINT "_publications_v_version_owner_id_users_id_fk" FOREIGN KEY ("version_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_publications_v_rels" ADD CONSTRAINT "_publications_v_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_publications_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_publications_v_rels" ADD CONSTRAINT "_publications_v_rels_people_fk" FOREIGN KEY ("people_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "partners" ADD CONSTRAINT "partners_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "partners" ADD CONSTRAINT "partners_logo_id_media_id_fk" FOREIGN KEY ("logo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_partners_v" ADD CONSTRAINT "_partners_v_parent_id_partners_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."partners"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_partners_v" ADD CONSTRAINT "_partners_v_version_owner_id_users_id_fk" FOREIGN KEY ("version_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_partners_v" ADD CONSTRAINT "_partners_v_version_logo_id_media_id_fk" FOREIGN KEY ("version_logo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "projects" ADD CONSTRAINT "projects_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "projects_rels" ADD CONSTRAINT "projects_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "projects_rels" ADD CONSTRAINT "projects_rels_people_fk" FOREIGN KEY ("people_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "projects_rels" ADD CONSTRAINT "projects_rels_partners_fk" FOREIGN KEY ("partners_id") REFERENCES "public"."partners"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "projects_rels" ADD CONSTRAINT "projects_rels_laboratories_fk" FOREIGN KEY ("laboratories_id") REFERENCES "public"."laboratories"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_projects_v" ADD CONSTRAINT "_projects_v_parent_id_projects_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."projects"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_projects_v" ADD CONSTRAINT "_projects_v_version_owner_id_users_id_fk" FOREIGN KEY ("version_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_projects_v_rels" ADD CONSTRAINT "_projects_v_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_projects_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_projects_v_rels" ADD CONSTRAINT "_projects_v_rels_people_fk" FOREIGN KEY ("people_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_projects_v_rels" ADD CONSTRAINT "_projects_v_rels_partners_fk" FOREIGN KEY ("partners_id") REFERENCES "public"."partners"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_projects_v_rels" ADD CONSTRAINT "_projects_v_rels_laboratories_fk" FOREIGN KEY ("laboratories_id") REFERENCES "public"."laboratories"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "services_blocks_paragraph_runs" ADD CONSTRAINT "services_blocks_paragraph_runs_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."services_blocks_paragraph"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "services_blocks_paragraph" ADD CONSTRAINT "services_blocks_paragraph_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "services_blocks_heading" ADD CONSTRAINT "services_blocks_heading_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "services_blocks_list_items_runs" ADD CONSTRAINT "services_blocks_list_items_runs_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."services_blocks_list_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "services_blocks_list_items" ADD CONSTRAINT "services_blocks_list_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."services_blocks_list"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "services_blocks_list" ADD CONSTRAINT "services_blocks_list_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "services_blocks_image" ADD CONSTRAINT "services_blocks_image_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "services_blocks_image" ADD CONSTRAINT "services_blocks_image_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "services" ADD CONSTRAINT "services_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "services" ADD CONSTRAINT "services_page_id_entries_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."entries"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_services_v_blocks_paragraph_runs" ADD CONSTRAINT "_services_v_blocks_paragraph_runs_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_services_v_blocks_paragraph"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_services_v_blocks_paragraph" ADD CONSTRAINT "_services_v_blocks_paragraph_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_services_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_services_v_blocks_heading" ADD CONSTRAINT "_services_v_blocks_heading_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_services_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_services_v_blocks_list_items_runs" ADD CONSTRAINT "_services_v_blocks_list_items_runs_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_services_v_blocks_list_items"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_services_v_blocks_list_items" ADD CONSTRAINT "_services_v_blocks_list_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_services_v_blocks_list"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_services_v_blocks_list" ADD CONSTRAINT "_services_v_blocks_list_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_services_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_services_v_blocks_image" ADD CONSTRAINT "_services_v_blocks_image_media_id_media_id_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_services_v_blocks_image" ADD CONSTRAINT "_services_v_blocks_image_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_services_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_services_v" ADD CONSTRAINT "_services_v_parent_id_services_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."services"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_services_v" ADD CONSTRAINT "_services_v_version_owner_id_users_id_fk" FOREIGN KEY ("version_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_services_v" ADD CONSTRAINT "_services_v_version_page_id_entries_id_fk" FOREIGN KEY ("version_page_id") REFERENCES "public"."entries"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "media" ADD CONSTRAINT "media_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_media_v" ADD CONSTRAINT "_media_v_parent_id_media_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_media_v" ADD CONSTRAINT "_media_v_version_owner_id_users_id_fk" FOREIGN KEY ("version_owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."payload_locked_documents"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_entries_fk" FOREIGN KEY ("entries_id") REFERENCES "public"."entries"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_categories_fk" FOREIGN KEY ("categories_id") REFERENCES "public"."categories"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_laboratories_fk" FOREIGN KEY ("laboratories_id") REFERENCES "public"."laboratories"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_equipment_fk" FOREIGN KEY ("equipment_id") REFERENCES "public"."equipment"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_people_fk" FOREIGN KEY ("people_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_publications_fk" FOREIGN KEY ("publications_id") REFERENCES "public"."publications"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_partners_fk" FOREIGN KEY ("partners_id") REFERENCES "public"."partners"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_projects_fk" FOREIGN KEY ("projects_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_services_fk" FOREIGN KEY ("services_id") REFERENCES "public"."services"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_media_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."payload_preferences"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "payload_preferences_rels" ADD CONSTRAINT "payload_preferences_rels_users_fk" FOREIGN KEY ("users_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "users_sessions_order_idx" ON "users_sessions" USING btree ("_order");
  CREATE INDEX "users_sessions_parent_id_idx" ON "users_sessions" USING btree ("_parent_id");
  CREATE INDEX "users_updated_at_idx" ON "users" USING btree ("updated_at");
  CREATE INDEX "users_created_at_idx" ON "users" USING btree ("created_at");
  CREATE UNIQUE INDEX "users_email_idx" ON "users" USING btree ("email");
  CREATE INDEX "entries_blocks_paragraph_runs_order_idx" ON "entries_blocks_paragraph_runs" USING btree ("_order");
  CREATE INDEX "entries_blocks_paragraph_runs_parent_id_idx" ON "entries_blocks_paragraph_runs" USING btree ("_parent_id");
  CREATE INDEX "entries_blocks_paragraph_order_idx" ON "entries_blocks_paragraph" USING btree ("_order");
  CREATE INDEX "entries_blocks_paragraph_parent_id_idx" ON "entries_blocks_paragraph" USING btree ("_parent_id");
  CREATE INDEX "entries_blocks_paragraph_path_idx" ON "entries_blocks_paragraph" USING btree ("_path");
  CREATE INDEX "entries_blocks_heading_order_idx" ON "entries_blocks_heading" USING btree ("_order");
  CREATE INDEX "entries_blocks_heading_parent_id_idx" ON "entries_blocks_heading" USING btree ("_parent_id");
  CREATE INDEX "entries_blocks_heading_path_idx" ON "entries_blocks_heading" USING btree ("_path");
  CREATE INDEX "entries_blocks_list_items_runs_order_idx" ON "entries_blocks_list_items_runs" USING btree ("_order");
  CREATE INDEX "entries_blocks_list_items_runs_parent_id_idx" ON "entries_blocks_list_items_runs" USING btree ("_parent_id");
  CREATE INDEX "entries_blocks_list_items_order_idx" ON "entries_blocks_list_items" USING btree ("_order");
  CREATE INDEX "entries_blocks_list_items_parent_id_idx" ON "entries_blocks_list_items" USING btree ("_parent_id");
  CREATE INDEX "entries_blocks_list_order_idx" ON "entries_blocks_list" USING btree ("_order");
  CREATE INDEX "entries_blocks_list_parent_id_idx" ON "entries_blocks_list" USING btree ("_parent_id");
  CREATE INDEX "entries_blocks_list_path_idx" ON "entries_blocks_list" USING btree ("_path");
  CREATE INDEX "entries_blocks_image_order_idx" ON "entries_blocks_image" USING btree ("_order");
  CREATE INDEX "entries_blocks_image_parent_id_idx" ON "entries_blocks_image" USING btree ("_parent_id");
  CREATE INDEX "entries_blocks_image_path_idx" ON "entries_blocks_image" USING btree ("_path");
  CREATE INDEX "entries_blocks_image_media_idx" ON "entries_blocks_image" USING btree ("media_id");
  CREATE INDEX "entries_owner_idx" ON "entries" USING btree ("owner_id");
  CREATE UNIQUE INDEX "entries_slug_idx" ON "entries" USING btree ("slug");
  CREATE INDEX "entries_cover_idx" ON "entries" USING btree ("cover_id");
  CREATE INDEX "entries_updated_at_idx" ON "entries" USING btree ("updated_at");
  CREATE INDEX "entries_created_at_idx" ON "entries" USING btree ("created_at");
  CREATE INDEX "entries__status_idx" ON "entries" USING btree ("_status");
  CREATE INDEX "entries_rels_order_idx" ON "entries_rels" USING btree ("order");
  CREATE INDEX "entries_rels_parent_idx" ON "entries_rels" USING btree ("parent_id");
  CREATE INDEX "entries_rels_path_idx" ON "entries_rels" USING btree ("path");
  CREATE INDEX "entries_rels_categories_id_idx" ON "entries_rels" USING btree ("categories_id");
  CREATE INDEX "_entries_v_blocks_paragraph_runs_order_idx" ON "_entries_v_blocks_paragraph_runs" USING btree ("_order");
  CREATE INDEX "_entries_v_blocks_paragraph_runs_parent_id_idx" ON "_entries_v_blocks_paragraph_runs" USING btree ("_parent_id");
  CREATE INDEX "_entries_v_blocks_paragraph_order_idx" ON "_entries_v_blocks_paragraph" USING btree ("_order");
  CREATE INDEX "_entries_v_blocks_paragraph_parent_id_idx" ON "_entries_v_blocks_paragraph" USING btree ("_parent_id");
  CREATE INDEX "_entries_v_blocks_paragraph_path_idx" ON "_entries_v_blocks_paragraph" USING btree ("_path");
  CREATE INDEX "_entries_v_blocks_heading_order_idx" ON "_entries_v_blocks_heading" USING btree ("_order");
  CREATE INDEX "_entries_v_blocks_heading_parent_id_idx" ON "_entries_v_blocks_heading" USING btree ("_parent_id");
  CREATE INDEX "_entries_v_blocks_heading_path_idx" ON "_entries_v_blocks_heading" USING btree ("_path");
  CREATE INDEX "_entries_v_blocks_list_items_runs_order_idx" ON "_entries_v_blocks_list_items_runs" USING btree ("_order");
  CREATE INDEX "_entries_v_blocks_list_items_runs_parent_id_idx" ON "_entries_v_blocks_list_items_runs" USING btree ("_parent_id");
  CREATE INDEX "_entries_v_blocks_list_items_order_idx" ON "_entries_v_blocks_list_items" USING btree ("_order");
  CREATE INDEX "_entries_v_blocks_list_items_parent_id_idx" ON "_entries_v_blocks_list_items" USING btree ("_parent_id");
  CREATE INDEX "_entries_v_blocks_list_order_idx" ON "_entries_v_blocks_list" USING btree ("_order");
  CREATE INDEX "_entries_v_blocks_list_parent_id_idx" ON "_entries_v_blocks_list" USING btree ("_parent_id");
  CREATE INDEX "_entries_v_blocks_list_path_idx" ON "_entries_v_blocks_list" USING btree ("_path");
  CREATE INDEX "_entries_v_blocks_image_order_idx" ON "_entries_v_blocks_image" USING btree ("_order");
  CREATE INDEX "_entries_v_blocks_image_parent_id_idx" ON "_entries_v_blocks_image" USING btree ("_parent_id");
  CREATE INDEX "_entries_v_blocks_image_path_idx" ON "_entries_v_blocks_image" USING btree ("_path");
  CREATE INDEX "_entries_v_blocks_image_media_idx" ON "_entries_v_blocks_image" USING btree ("media_id");
  CREATE INDEX "_entries_v_parent_idx" ON "_entries_v" USING btree ("parent_id");
  CREATE INDEX "_entries_v_version_version_owner_idx" ON "_entries_v" USING btree ("version_owner_id");
  CREATE INDEX "_entries_v_version_version_slug_idx" ON "_entries_v" USING btree ("version_slug");
  CREATE INDEX "_entries_v_version_version_cover_idx" ON "_entries_v" USING btree ("version_cover_id");
  CREATE INDEX "_entries_v_version_version_updated_at_idx" ON "_entries_v" USING btree ("version_updated_at");
  CREATE INDEX "_entries_v_version_version_created_at_idx" ON "_entries_v" USING btree ("version_created_at");
  CREATE INDEX "_entries_v_version_version__status_idx" ON "_entries_v" USING btree ("version__status");
  CREATE INDEX "_entries_v_created_at_idx" ON "_entries_v" USING btree ("created_at");
  CREATE INDEX "_entries_v_updated_at_idx" ON "_entries_v" USING btree ("updated_at");
  CREATE INDEX "_entries_v_latest_idx" ON "_entries_v" USING btree ("latest");
  CREATE INDEX "_entries_v_rels_order_idx" ON "_entries_v_rels" USING btree ("order");
  CREATE INDEX "_entries_v_rels_parent_idx" ON "_entries_v_rels" USING btree ("parent_id");
  CREATE INDEX "_entries_v_rels_path_idx" ON "_entries_v_rels" USING btree ("path");
  CREATE INDEX "_entries_v_rels_categories_id_idx" ON "_entries_v_rels" USING btree ("categories_id");
  CREATE INDEX "categories_owner_idx" ON "categories" USING btree ("owner_id");
  CREATE UNIQUE INDEX "categories_slug_idx" ON "categories" USING btree ("slug");
  CREATE INDEX "categories_updated_at_idx" ON "categories" USING btree ("updated_at");
  CREATE INDEX "categories_created_at_idx" ON "categories" USING btree ("created_at");
  CREATE INDEX "categories__status_idx" ON "categories" USING btree ("_status");
  CREATE INDEX "_categories_v_parent_idx" ON "_categories_v" USING btree ("parent_id");
  CREATE INDEX "_categories_v_version_version_owner_idx" ON "_categories_v" USING btree ("version_owner_id");
  CREATE INDEX "_categories_v_version_version_slug_idx" ON "_categories_v" USING btree ("version_slug");
  CREATE INDEX "_categories_v_version_version_updated_at_idx" ON "_categories_v" USING btree ("version_updated_at");
  CREATE INDEX "_categories_v_version_version_created_at_idx" ON "_categories_v" USING btree ("version_created_at");
  CREATE INDEX "_categories_v_version_version__status_idx" ON "_categories_v" USING btree ("version__status");
  CREATE INDEX "_categories_v_created_at_idx" ON "_categories_v" USING btree ("created_at");
  CREATE INDEX "_categories_v_updated_at_idx" ON "_categories_v" USING btree ("updated_at");
  CREATE INDEX "_categories_v_latest_idx" ON "_categories_v" USING btree ("latest");
  CREATE INDEX "laboratories_owner_idx" ON "laboratories" USING btree ("owner_id");
  CREATE UNIQUE INDEX "laboratories_slug_idx" ON "laboratories" USING btree ("slug");
  CREATE INDEX "laboratories_updated_at_idx" ON "laboratories" USING btree ("updated_at");
  CREATE INDEX "laboratories_created_at_idx" ON "laboratories" USING btree ("created_at");
  CREATE INDEX "laboratories__status_idx" ON "laboratories" USING btree ("_status");
  CREATE INDEX "laboratories_rels_order_idx" ON "laboratories_rels" USING btree ("order");
  CREATE INDEX "laboratories_rels_parent_idx" ON "laboratories_rels" USING btree ("parent_id");
  CREATE INDEX "laboratories_rels_path_idx" ON "laboratories_rels" USING btree ("path");
  CREATE INDEX "laboratories_rels_services_id_idx" ON "laboratories_rels" USING btree ("services_id");
  CREATE INDEX "laboratories_rels_media_id_idx" ON "laboratories_rels" USING btree ("media_id");
  CREATE INDEX "_laboratories_v_parent_idx" ON "_laboratories_v" USING btree ("parent_id");
  CREATE INDEX "_laboratories_v_version_version_owner_idx" ON "_laboratories_v" USING btree ("version_owner_id");
  CREATE INDEX "_laboratories_v_version_version_slug_idx" ON "_laboratories_v" USING btree ("version_slug");
  CREATE INDEX "_laboratories_v_version_version_updated_at_idx" ON "_laboratories_v" USING btree ("version_updated_at");
  CREATE INDEX "_laboratories_v_version_version_created_at_idx" ON "_laboratories_v" USING btree ("version_created_at");
  CREATE INDEX "_laboratories_v_version_version__status_idx" ON "_laboratories_v" USING btree ("version__status");
  CREATE INDEX "_laboratories_v_created_at_idx" ON "_laboratories_v" USING btree ("created_at");
  CREATE INDEX "_laboratories_v_updated_at_idx" ON "_laboratories_v" USING btree ("updated_at");
  CREATE INDEX "_laboratories_v_latest_idx" ON "_laboratories_v" USING btree ("latest");
  CREATE INDEX "_laboratories_v_rels_order_idx" ON "_laboratories_v_rels" USING btree ("order");
  CREATE INDEX "_laboratories_v_rels_parent_idx" ON "_laboratories_v_rels" USING btree ("parent_id");
  CREATE INDEX "_laboratories_v_rels_path_idx" ON "_laboratories_v_rels" USING btree ("path");
  CREATE INDEX "_laboratories_v_rels_services_id_idx" ON "_laboratories_v_rels" USING btree ("services_id");
  CREATE INDEX "_laboratories_v_rels_media_id_idx" ON "_laboratories_v_rels" USING btree ("media_id");
  CREATE INDEX "equipment_owner_idx" ON "equipment" USING btree ("owner_id");
  CREATE UNIQUE INDEX "equipment_slug_idx" ON "equipment" USING btree ("slug");
  CREATE INDEX "equipment_laboratory_idx" ON "equipment" USING btree ("laboratory_id");
  CREATE INDEX "equipment_photo_idx" ON "equipment" USING btree ("photo_id");
  CREATE INDEX "equipment_updated_at_idx" ON "equipment" USING btree ("updated_at");
  CREATE INDEX "equipment_created_at_idx" ON "equipment" USING btree ("created_at");
  CREATE INDEX "equipment__status_idx" ON "equipment" USING btree ("_status");
  CREATE INDEX "_equipment_v_parent_idx" ON "_equipment_v" USING btree ("parent_id");
  CREATE INDEX "_equipment_v_version_version_owner_idx" ON "_equipment_v" USING btree ("version_owner_id");
  CREATE INDEX "_equipment_v_version_version_slug_idx" ON "_equipment_v" USING btree ("version_slug");
  CREATE INDEX "_equipment_v_version_version_laboratory_idx" ON "_equipment_v" USING btree ("version_laboratory_id");
  CREATE INDEX "_equipment_v_version_version_photo_idx" ON "_equipment_v" USING btree ("version_photo_id");
  CREATE INDEX "_equipment_v_version_version_updated_at_idx" ON "_equipment_v" USING btree ("version_updated_at");
  CREATE INDEX "_equipment_v_version_version_created_at_idx" ON "_equipment_v" USING btree ("version_created_at");
  CREATE INDEX "_equipment_v_version_version__status_idx" ON "_equipment_v" USING btree ("version__status");
  CREATE INDEX "_equipment_v_created_at_idx" ON "_equipment_v" USING btree ("created_at");
  CREATE INDEX "_equipment_v_updated_at_idx" ON "_equipment_v" USING btree ("updated_at");
  CREATE INDEX "_equipment_v_latest_idx" ON "_equipment_v" USING btree ("latest");
  CREATE INDEX "people_owner_idx" ON "people" USING btree ("owner_id");
  CREATE UNIQUE INDEX "people_slug_idx" ON "people" USING btree ("slug");
  CREATE INDEX "people_portrait_idx" ON "people" USING btree ("portrait_id");
  CREATE INDEX "people_updated_at_idx" ON "people" USING btree ("updated_at");
  CREATE INDEX "people_created_at_idx" ON "people" USING btree ("created_at");
  CREATE INDEX "people__status_idx" ON "people" USING btree ("_status");
  CREATE INDEX "_people_v_parent_idx" ON "_people_v" USING btree ("parent_id");
  CREATE INDEX "_people_v_version_version_owner_idx" ON "_people_v" USING btree ("version_owner_id");
  CREATE INDEX "_people_v_version_version_slug_idx" ON "_people_v" USING btree ("version_slug");
  CREATE INDEX "_people_v_version_version_portrait_idx" ON "_people_v" USING btree ("version_portrait_id");
  CREATE INDEX "_people_v_version_version_updated_at_idx" ON "_people_v" USING btree ("version_updated_at");
  CREATE INDEX "_people_v_version_version_created_at_idx" ON "_people_v" USING btree ("version_created_at");
  CREATE INDEX "_people_v_version_version__status_idx" ON "_people_v" USING btree ("version__status");
  CREATE INDEX "_people_v_created_at_idx" ON "_people_v" USING btree ("created_at");
  CREATE INDEX "_people_v_updated_at_idx" ON "_people_v" USING btree ("updated_at");
  CREATE INDEX "_people_v_latest_idx" ON "_people_v" USING btree ("latest");
  CREATE INDEX "publications_owner_idx" ON "publications" USING btree ("owner_id");
  CREATE UNIQUE INDEX "publications_slug_idx" ON "publications" USING btree ("slug");
  CREATE INDEX "publications_updated_at_idx" ON "publications" USING btree ("updated_at");
  CREATE INDEX "publications_created_at_idx" ON "publications" USING btree ("created_at");
  CREATE INDEX "publications__status_idx" ON "publications" USING btree ("_status");
  CREATE INDEX "publications_rels_order_idx" ON "publications_rels" USING btree ("order");
  CREATE INDEX "publications_rels_parent_idx" ON "publications_rels" USING btree ("parent_id");
  CREATE INDEX "publications_rels_path_idx" ON "publications_rels" USING btree ("path");
  CREATE INDEX "publications_rels_people_id_idx" ON "publications_rels" USING btree ("people_id");
  CREATE INDEX "_publications_v_parent_idx" ON "_publications_v" USING btree ("parent_id");
  CREATE INDEX "_publications_v_version_version_owner_idx" ON "_publications_v" USING btree ("version_owner_id");
  CREATE INDEX "_publications_v_version_version_slug_idx" ON "_publications_v" USING btree ("version_slug");
  CREATE INDEX "_publications_v_version_version_updated_at_idx" ON "_publications_v" USING btree ("version_updated_at");
  CREATE INDEX "_publications_v_version_version_created_at_idx" ON "_publications_v" USING btree ("version_created_at");
  CREATE INDEX "_publications_v_version_version__status_idx" ON "_publications_v" USING btree ("version__status");
  CREATE INDEX "_publications_v_created_at_idx" ON "_publications_v" USING btree ("created_at");
  CREATE INDEX "_publications_v_updated_at_idx" ON "_publications_v" USING btree ("updated_at");
  CREATE INDEX "_publications_v_latest_idx" ON "_publications_v" USING btree ("latest");
  CREATE INDEX "_publications_v_rels_order_idx" ON "_publications_v_rels" USING btree ("order");
  CREATE INDEX "_publications_v_rels_parent_idx" ON "_publications_v_rels" USING btree ("parent_id");
  CREATE INDEX "_publications_v_rels_path_idx" ON "_publications_v_rels" USING btree ("path");
  CREATE INDEX "_publications_v_rels_people_id_idx" ON "_publications_v_rels" USING btree ("people_id");
  CREATE INDEX "partners_owner_idx" ON "partners" USING btree ("owner_id");
  CREATE UNIQUE INDEX "partners_slug_idx" ON "partners" USING btree ("slug");
  CREATE INDEX "partners_logo_idx" ON "partners" USING btree ("logo_id");
  CREATE INDEX "partners_updated_at_idx" ON "partners" USING btree ("updated_at");
  CREATE INDEX "partners_created_at_idx" ON "partners" USING btree ("created_at");
  CREATE INDEX "partners__status_idx" ON "partners" USING btree ("_status");
  CREATE INDEX "_partners_v_parent_idx" ON "_partners_v" USING btree ("parent_id");
  CREATE INDEX "_partners_v_version_version_owner_idx" ON "_partners_v" USING btree ("version_owner_id");
  CREATE INDEX "_partners_v_version_version_slug_idx" ON "_partners_v" USING btree ("version_slug");
  CREATE INDEX "_partners_v_version_version_logo_idx" ON "_partners_v" USING btree ("version_logo_id");
  CREATE INDEX "_partners_v_version_version_updated_at_idx" ON "_partners_v" USING btree ("version_updated_at");
  CREATE INDEX "_partners_v_version_version_created_at_idx" ON "_partners_v" USING btree ("version_created_at");
  CREATE INDEX "_partners_v_version_version__status_idx" ON "_partners_v" USING btree ("version__status");
  CREATE INDEX "_partners_v_created_at_idx" ON "_partners_v" USING btree ("created_at");
  CREATE INDEX "_partners_v_updated_at_idx" ON "_partners_v" USING btree ("updated_at");
  CREATE INDEX "_partners_v_latest_idx" ON "_partners_v" USING btree ("latest");
  CREATE INDEX "projects_owner_idx" ON "projects" USING btree ("owner_id");
  CREATE UNIQUE INDEX "projects_slug_idx" ON "projects" USING btree ("slug");
  CREATE INDEX "projects_updated_at_idx" ON "projects" USING btree ("updated_at");
  CREATE INDEX "projects_created_at_idx" ON "projects" USING btree ("created_at");
  CREATE INDEX "projects__status_idx" ON "projects" USING btree ("_status");
  CREATE INDEX "projects_rels_order_idx" ON "projects_rels" USING btree ("order");
  CREATE INDEX "projects_rels_parent_idx" ON "projects_rels" USING btree ("parent_id");
  CREATE INDEX "projects_rels_path_idx" ON "projects_rels" USING btree ("path");
  CREATE INDEX "projects_rels_people_id_idx" ON "projects_rels" USING btree ("people_id");
  CREATE INDEX "projects_rels_partners_id_idx" ON "projects_rels" USING btree ("partners_id");
  CREATE INDEX "projects_rels_laboratories_id_idx" ON "projects_rels" USING btree ("laboratories_id");
  CREATE INDEX "_projects_v_parent_idx" ON "_projects_v" USING btree ("parent_id");
  CREATE INDEX "_projects_v_version_version_owner_idx" ON "_projects_v" USING btree ("version_owner_id");
  CREATE INDEX "_projects_v_version_version_slug_idx" ON "_projects_v" USING btree ("version_slug");
  CREATE INDEX "_projects_v_version_version_updated_at_idx" ON "_projects_v" USING btree ("version_updated_at");
  CREATE INDEX "_projects_v_version_version_created_at_idx" ON "_projects_v" USING btree ("version_created_at");
  CREATE INDEX "_projects_v_version_version__status_idx" ON "_projects_v" USING btree ("version__status");
  CREATE INDEX "_projects_v_created_at_idx" ON "_projects_v" USING btree ("created_at");
  CREATE INDEX "_projects_v_updated_at_idx" ON "_projects_v" USING btree ("updated_at");
  CREATE INDEX "_projects_v_latest_idx" ON "_projects_v" USING btree ("latest");
  CREATE INDEX "_projects_v_rels_order_idx" ON "_projects_v_rels" USING btree ("order");
  CREATE INDEX "_projects_v_rels_parent_idx" ON "_projects_v_rels" USING btree ("parent_id");
  CREATE INDEX "_projects_v_rels_path_idx" ON "_projects_v_rels" USING btree ("path");
  CREATE INDEX "_projects_v_rels_people_id_idx" ON "_projects_v_rels" USING btree ("people_id");
  CREATE INDEX "_projects_v_rels_partners_id_idx" ON "_projects_v_rels" USING btree ("partners_id");
  CREATE INDEX "_projects_v_rels_laboratories_id_idx" ON "_projects_v_rels" USING btree ("laboratories_id");
  CREATE INDEX "services_blocks_paragraph_runs_order_idx" ON "services_blocks_paragraph_runs" USING btree ("_order");
  CREATE INDEX "services_blocks_paragraph_runs_parent_id_idx" ON "services_blocks_paragraph_runs" USING btree ("_parent_id");
  CREATE INDEX "services_blocks_paragraph_order_idx" ON "services_blocks_paragraph" USING btree ("_order");
  CREATE INDEX "services_blocks_paragraph_parent_id_idx" ON "services_blocks_paragraph" USING btree ("_parent_id");
  CREATE INDEX "services_blocks_paragraph_path_idx" ON "services_blocks_paragraph" USING btree ("_path");
  CREATE INDEX "services_blocks_heading_order_idx" ON "services_blocks_heading" USING btree ("_order");
  CREATE INDEX "services_blocks_heading_parent_id_idx" ON "services_blocks_heading" USING btree ("_parent_id");
  CREATE INDEX "services_blocks_heading_path_idx" ON "services_blocks_heading" USING btree ("_path");
  CREATE INDEX "services_blocks_list_items_runs_order_idx" ON "services_blocks_list_items_runs" USING btree ("_order");
  CREATE INDEX "services_blocks_list_items_runs_parent_id_idx" ON "services_blocks_list_items_runs" USING btree ("_parent_id");
  CREATE INDEX "services_blocks_list_items_order_idx" ON "services_blocks_list_items" USING btree ("_order");
  CREATE INDEX "services_blocks_list_items_parent_id_idx" ON "services_blocks_list_items" USING btree ("_parent_id");
  CREATE INDEX "services_blocks_list_order_idx" ON "services_blocks_list" USING btree ("_order");
  CREATE INDEX "services_blocks_list_parent_id_idx" ON "services_blocks_list" USING btree ("_parent_id");
  CREATE INDEX "services_blocks_list_path_idx" ON "services_blocks_list" USING btree ("_path");
  CREATE INDEX "services_blocks_image_order_idx" ON "services_blocks_image" USING btree ("_order");
  CREATE INDEX "services_blocks_image_parent_id_idx" ON "services_blocks_image" USING btree ("_parent_id");
  CREATE INDEX "services_blocks_image_path_idx" ON "services_blocks_image" USING btree ("_path");
  CREATE INDEX "services_blocks_image_media_idx" ON "services_blocks_image" USING btree ("media_id");
  CREATE INDEX "services_owner_idx" ON "services" USING btree ("owner_id");
  CREATE UNIQUE INDEX "services_slug_idx" ON "services" USING btree ("slug");
  CREATE INDEX "services_page_idx" ON "services" USING btree ("page_id");
  CREATE INDEX "services_updated_at_idx" ON "services" USING btree ("updated_at");
  CREATE INDEX "services_created_at_idx" ON "services" USING btree ("created_at");
  CREATE INDEX "services__status_idx" ON "services" USING btree ("_status");
  CREATE INDEX "_services_v_blocks_paragraph_runs_order_idx" ON "_services_v_blocks_paragraph_runs" USING btree ("_order");
  CREATE INDEX "_services_v_blocks_paragraph_runs_parent_id_idx" ON "_services_v_blocks_paragraph_runs" USING btree ("_parent_id");
  CREATE INDEX "_services_v_blocks_paragraph_order_idx" ON "_services_v_blocks_paragraph" USING btree ("_order");
  CREATE INDEX "_services_v_blocks_paragraph_parent_id_idx" ON "_services_v_blocks_paragraph" USING btree ("_parent_id");
  CREATE INDEX "_services_v_blocks_paragraph_path_idx" ON "_services_v_blocks_paragraph" USING btree ("_path");
  CREATE INDEX "_services_v_blocks_heading_order_idx" ON "_services_v_blocks_heading" USING btree ("_order");
  CREATE INDEX "_services_v_blocks_heading_parent_id_idx" ON "_services_v_blocks_heading" USING btree ("_parent_id");
  CREATE INDEX "_services_v_blocks_heading_path_idx" ON "_services_v_blocks_heading" USING btree ("_path");
  CREATE INDEX "_services_v_blocks_list_items_runs_order_idx" ON "_services_v_blocks_list_items_runs" USING btree ("_order");
  CREATE INDEX "_services_v_blocks_list_items_runs_parent_id_idx" ON "_services_v_blocks_list_items_runs" USING btree ("_parent_id");
  CREATE INDEX "_services_v_blocks_list_items_order_idx" ON "_services_v_blocks_list_items" USING btree ("_order");
  CREATE INDEX "_services_v_blocks_list_items_parent_id_idx" ON "_services_v_blocks_list_items" USING btree ("_parent_id");
  CREATE INDEX "_services_v_blocks_list_order_idx" ON "_services_v_blocks_list" USING btree ("_order");
  CREATE INDEX "_services_v_blocks_list_parent_id_idx" ON "_services_v_blocks_list" USING btree ("_parent_id");
  CREATE INDEX "_services_v_blocks_list_path_idx" ON "_services_v_blocks_list" USING btree ("_path");
  CREATE INDEX "_services_v_blocks_image_order_idx" ON "_services_v_blocks_image" USING btree ("_order");
  CREATE INDEX "_services_v_blocks_image_parent_id_idx" ON "_services_v_blocks_image" USING btree ("_parent_id");
  CREATE INDEX "_services_v_blocks_image_path_idx" ON "_services_v_blocks_image" USING btree ("_path");
  CREATE INDEX "_services_v_blocks_image_media_idx" ON "_services_v_blocks_image" USING btree ("media_id");
  CREATE INDEX "_services_v_parent_idx" ON "_services_v" USING btree ("parent_id");
  CREATE INDEX "_services_v_version_version_owner_idx" ON "_services_v" USING btree ("version_owner_id");
  CREATE INDEX "_services_v_version_version_slug_idx" ON "_services_v" USING btree ("version_slug");
  CREATE INDEX "_services_v_version_version_page_idx" ON "_services_v" USING btree ("version_page_id");
  CREATE INDEX "_services_v_version_version_updated_at_idx" ON "_services_v" USING btree ("version_updated_at");
  CREATE INDEX "_services_v_version_version_created_at_idx" ON "_services_v" USING btree ("version_created_at");
  CREATE INDEX "_services_v_version_version__status_idx" ON "_services_v" USING btree ("version__status");
  CREATE INDEX "_services_v_created_at_idx" ON "_services_v" USING btree ("created_at");
  CREATE INDEX "_services_v_updated_at_idx" ON "_services_v" USING btree ("updated_at");
  CREATE INDEX "_services_v_latest_idx" ON "_services_v" USING btree ("latest");
  CREATE INDEX "media_owner_idx" ON "media" USING btree ("owner_id");
  CREATE INDEX "media_updated_at_idx" ON "media" USING btree ("updated_at");
  CREATE INDEX "media_created_at_idx" ON "media" USING btree ("created_at");
  CREATE INDEX "media__status_idx" ON "media" USING btree ("_status");
  CREATE UNIQUE INDEX "media_filename_idx" ON "media" USING btree ("filename");
  CREATE INDEX "_media_v_parent_idx" ON "_media_v" USING btree ("parent_id");
  CREATE INDEX "_media_v_version_version_owner_idx" ON "_media_v" USING btree ("version_owner_id");
  CREATE INDEX "_media_v_version_version_updated_at_idx" ON "_media_v" USING btree ("version_updated_at");
  CREATE INDEX "_media_v_version_version_created_at_idx" ON "_media_v" USING btree ("version_created_at");
  CREATE INDEX "_media_v_version_version__status_idx" ON "_media_v" USING btree ("version__status");
  CREATE INDEX "_media_v_version_version_filename_idx" ON "_media_v" USING btree ("version_filename");
  CREATE INDEX "_media_v_created_at_idx" ON "_media_v" USING btree ("created_at");
  CREATE INDEX "_media_v_updated_at_idx" ON "_media_v" USING btree ("updated_at");
  CREATE INDEX "_media_v_latest_idx" ON "_media_v" USING btree ("latest");
  CREATE UNIQUE INDEX "payload_kv_key_idx" ON "payload_kv" USING btree ("key");
  CREATE INDEX "payload_locked_documents_global_slug_idx" ON "payload_locked_documents" USING btree ("global_slug");
  CREATE INDEX "payload_locked_documents_updated_at_idx" ON "payload_locked_documents" USING btree ("updated_at");
  CREATE INDEX "payload_locked_documents_created_at_idx" ON "payload_locked_documents" USING btree ("created_at");
  CREATE INDEX "payload_locked_documents_rels_order_idx" ON "payload_locked_documents_rels" USING btree ("order");
  CREATE INDEX "payload_locked_documents_rels_parent_idx" ON "payload_locked_documents_rels" USING btree ("parent_id");
  CREATE INDEX "payload_locked_documents_rels_path_idx" ON "payload_locked_documents_rels" USING btree ("path");
  CREATE INDEX "payload_locked_documents_rels_users_id_idx" ON "payload_locked_documents_rels" USING btree ("users_id");
  CREATE INDEX "payload_locked_documents_rels_entries_id_idx" ON "payload_locked_documents_rels" USING btree ("entries_id");
  CREATE INDEX "payload_locked_documents_rels_categories_id_idx" ON "payload_locked_documents_rels" USING btree ("categories_id");
  CREATE INDEX "payload_locked_documents_rels_laboratories_id_idx" ON "payload_locked_documents_rels" USING btree ("laboratories_id");
  CREATE INDEX "payload_locked_documents_rels_equipment_id_idx" ON "payload_locked_documents_rels" USING btree ("equipment_id");
  CREATE INDEX "payload_locked_documents_rels_people_id_idx" ON "payload_locked_documents_rels" USING btree ("people_id");
  CREATE INDEX "payload_locked_documents_rels_publications_id_idx" ON "payload_locked_documents_rels" USING btree ("publications_id");
  CREATE INDEX "payload_locked_documents_rels_partners_id_idx" ON "payload_locked_documents_rels" USING btree ("partners_id");
  CREATE INDEX "payload_locked_documents_rels_projects_id_idx" ON "payload_locked_documents_rels" USING btree ("projects_id");
  CREATE INDEX "payload_locked_documents_rels_services_id_idx" ON "payload_locked_documents_rels" USING btree ("services_id");
  CREATE INDEX "payload_locked_documents_rels_media_id_idx" ON "payload_locked_documents_rels" USING btree ("media_id");
  CREATE INDEX "payload_preferences_key_idx" ON "payload_preferences" USING btree ("key");
  CREATE INDEX "payload_preferences_updated_at_idx" ON "payload_preferences" USING btree ("updated_at");
  CREATE INDEX "payload_preferences_created_at_idx" ON "payload_preferences" USING btree ("created_at");
  CREATE INDEX "payload_preferences_rels_order_idx" ON "payload_preferences_rels" USING btree ("order");
  CREATE INDEX "payload_preferences_rels_parent_idx" ON "payload_preferences_rels" USING btree ("parent_id");
  CREATE INDEX "payload_preferences_rels_path_idx" ON "payload_preferences_rels" USING btree ("path");
  CREATE INDEX "payload_preferences_rels_users_id_idx" ON "payload_preferences_rels" USING btree ("users_id");
  CREATE INDEX "payload_migrations_updated_at_idx" ON "payload_migrations" USING btree ("updated_at");
  CREATE INDEX "payload_migrations_created_at_idx" ON "payload_migrations" USING btree ("created_at");`);
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "users_sessions" CASCADE;
  DROP TABLE "users" CASCADE;
  DROP TABLE "entries_blocks_paragraph_runs" CASCADE;
  DROP TABLE "entries_blocks_paragraph" CASCADE;
  DROP TABLE "entries_blocks_heading" CASCADE;
  DROP TABLE "entries_blocks_list_items_runs" CASCADE;
  DROP TABLE "entries_blocks_list_items" CASCADE;
  DROP TABLE "entries_blocks_list" CASCADE;
  DROP TABLE "entries_blocks_image" CASCADE;
  DROP TABLE "entries" CASCADE;
  DROP TABLE "entries_rels" CASCADE;
  DROP TABLE "_entries_v_blocks_paragraph_runs" CASCADE;
  DROP TABLE "_entries_v_blocks_paragraph" CASCADE;
  DROP TABLE "_entries_v_blocks_heading" CASCADE;
  DROP TABLE "_entries_v_blocks_list_items_runs" CASCADE;
  DROP TABLE "_entries_v_blocks_list_items" CASCADE;
  DROP TABLE "_entries_v_blocks_list" CASCADE;
  DROP TABLE "_entries_v_blocks_image" CASCADE;
  DROP TABLE "_entries_v" CASCADE;
  DROP TABLE "_entries_v_rels" CASCADE;
  DROP TABLE "categories" CASCADE;
  DROP TABLE "_categories_v" CASCADE;
  DROP TABLE "laboratories" CASCADE;
  DROP TABLE "laboratories_rels" CASCADE;
  DROP TABLE "_laboratories_v" CASCADE;
  DROP TABLE "_laboratories_v_rels" CASCADE;
  DROP TABLE "equipment" CASCADE;
  DROP TABLE "_equipment_v" CASCADE;
  DROP TABLE "people" CASCADE;
  DROP TABLE "_people_v" CASCADE;
  DROP TABLE "publications" CASCADE;
  DROP TABLE "publications_rels" CASCADE;
  DROP TABLE "_publications_v" CASCADE;
  DROP TABLE "_publications_v_rels" CASCADE;
  DROP TABLE "partners" CASCADE;
  DROP TABLE "_partners_v" CASCADE;
  DROP TABLE "projects" CASCADE;
  DROP TABLE "projects_rels" CASCADE;
  DROP TABLE "_projects_v" CASCADE;
  DROP TABLE "_projects_v_rels" CASCADE;
  DROP TABLE "services_blocks_paragraph_runs" CASCADE;
  DROP TABLE "services_blocks_paragraph" CASCADE;
  DROP TABLE "services_blocks_heading" CASCADE;
  DROP TABLE "services_blocks_list_items_runs" CASCADE;
  DROP TABLE "services_blocks_list_items" CASCADE;
  DROP TABLE "services_blocks_list" CASCADE;
  DROP TABLE "services_blocks_image" CASCADE;
  DROP TABLE "services" CASCADE;
  DROP TABLE "_services_v_blocks_paragraph_runs" CASCADE;
  DROP TABLE "_services_v_blocks_paragraph" CASCADE;
  DROP TABLE "_services_v_blocks_heading" CASCADE;
  DROP TABLE "_services_v_blocks_list_items_runs" CASCADE;
  DROP TABLE "_services_v_blocks_list_items" CASCADE;
  DROP TABLE "_services_v_blocks_list" CASCADE;
  DROP TABLE "_services_v_blocks_image" CASCADE;
  DROP TABLE "_services_v" CASCADE;
  DROP TABLE "media" CASCADE;
  DROP TABLE "_media_v" CASCADE;
  DROP TABLE "payload_kv" CASCADE;
  DROP TABLE "payload_locked_documents" CASCADE;
  DROP TABLE "payload_locked_documents_rels" CASCADE;
  DROP TABLE "payload_preferences" CASCADE;
  DROP TABLE "payload_preferences_rels" CASCADE;
  DROP TABLE "payload_migrations" CASCADE;
  DROP TYPE "public"."enum_users_role";
  DROP TYPE "public"."enum_users_status";
  DROP TYPE "public"."enum_entries_blocks_paragraph_runs_format";
  DROP TYPE "public"."enum_entries_blocks_heading_level";
  DROP TYPE "public"."enum_entries_blocks_list_items_runs_format";
  DROP TYPE "public"."enum_entries_blocks_list_style";
  DROP TYPE "public"."enum_entries_kind";
  DROP TYPE "public"."enum_entries_status";
  DROP TYPE "public"."enum__entries_v_blocks_paragraph_runs_format";
  DROP TYPE "public"."enum__entries_v_blocks_heading_level";
  DROP TYPE "public"."enum__entries_v_blocks_list_items_runs_format";
  DROP TYPE "public"."enum__entries_v_blocks_list_style";
  DROP TYPE "public"."enum__entries_v_version_kind";
  DROP TYPE "public"."enum__entries_v_version_status";
  DROP TYPE "public"."enum_categories_status";
  DROP TYPE "public"."enum__categories_v_version_status";
  DROP TYPE "public"."enum_laboratories_status";
  DROP TYPE "public"."enum__laboratories_v_version_status";
  DROP TYPE "public"."enum_equipment_kind";
  DROP TYPE "public"."enum_equipment_status";
  DROP TYPE "public"."enum__equipment_v_version_kind";
  DROP TYPE "public"."enum__equipment_v_version_status";
  DROP TYPE "public"."enum_people_membership";
  DROP TYPE "public"."enum_people_status";
  DROP TYPE "public"."enum__people_v_version_membership";
  DROP TYPE "public"."enum__people_v_version_status";
  DROP TYPE "public"."enum_publications_status";
  DROP TYPE "public"."enum__publications_v_version_status";
  DROP TYPE "public"."enum_partners_status";
  DROP TYPE "public"."enum__partners_v_version_status";
  DROP TYPE "public"."enum_projects_status";
  DROP TYPE "public"."enum__projects_v_version_status";
  DROP TYPE "public"."enum_services_blocks_paragraph_runs_format";
  DROP TYPE "public"."enum_services_blocks_heading_level";
  DROP TYPE "public"."enum_services_blocks_list_items_runs_format";
  DROP TYPE "public"."enum_services_blocks_list_style";
  DROP TYPE "public"."enum_services_status";
  DROP TYPE "public"."enum__services_v_blocks_paragraph_runs_format";
  DROP TYPE "public"."enum__services_v_blocks_heading_level";
  DROP TYPE "public"."enum__services_v_blocks_list_items_runs_format";
  DROP TYPE "public"."enum__services_v_blocks_list_style";
  DROP TYPE "public"."enum__services_v_version_status";
  DROP TYPE "public"."enum_media_rights";
  DROP TYPE "public"."enum_media_status";
  DROP TYPE "public"."enum__media_v_version_rights";
  DROP TYPE "public"."enum__media_v_version_status";`);
}
