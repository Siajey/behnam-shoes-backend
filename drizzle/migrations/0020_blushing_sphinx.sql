CREATE TYPE "public"."accounting_audit_level" AS ENUM('info', 'warn', 'error');--> statement-breakpoint
CREATE TYPE "public"."accounting_change_kind" AS ENUM('created', 'updated', 'deactivated', 'rejected');--> statement-breakpoint
CREATE TYPE "public"."accounting_job_status" AS ENUM('pending', 'claimed', 'completed', 'needs_attention');--> statement-breakpoint
CREATE TYPE "public"."accounting_sync_status" AS ENUM('running', 'completed', 'failed', 'abandoned');--> statement-breakpoint
CREATE TYPE "public"."accounting_sync_trigger" AS ENUM('scheduled', 'manual');--> statement-breakpoint
CREATE TABLE "accounting_agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(60) NOT NULL,
	"provider" varchar(30) NOT NULL,
	"key_id" varchar(16) NOT NULL,
	"key_hash" varchar(64) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_seen_at" timestamp with time zone,
	"last_ip" varchar(45),
	"agent_version" varchar(30),
	"provider_reachable" boolean,
	"provider_error" varchar(300),
	"offline_since" timestamp with time zone,
	"sync_requested_at" timestamp with time zone,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "accounting_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"agent_id" uuid,
	"event" varchar(40) NOT NULL,
	"level" "accounting_audit_level" DEFAULT 'info' NOT NULL,
	"summary" varchar(300) NOT NULL,
	"data" jsonb,
	"ip" varchar(45)
);
--> statement-breakpoint
CREATE TABLE "accounting_customers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"provider" varchar(30) NOT NULL,
	"external_customer_id" varchar(30) NOT NULL,
	"address_ref" varchar(30),
	"address_fingerprint" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "accounting_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" varchar(40) NOT NULL,
	"dedupe_key" varchar(100),
	"status" "accounting_job_status" DEFAULT 'pending' NOT NULL,
	"payload" jsonb NOT NULL,
	"order_id" uuid,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 8 NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"claimed_by" uuid,
	"claimed_until" timestamp with time zone,
	"last_error" varchar(500),
	"result" jsonb,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "accounting_sync_changes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sync_id" uuid NOT NULL,
	"external_id" varchar(100) NOT NULL,
	"sku" varchar(100) NOT NULL,
	"kind" "accounting_change_kind" NOT NULL,
	"before" jsonb,
	"after" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "accounting_syncs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"agent_id" uuid NOT NULL,
	"provider" varchar(30) NOT NULL,
	"trigger" "accounting_sync_trigger" NOT NULL,
	"status" "accounting_sync_status" NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"last_batch_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"items_received" integer DEFAULT 0 NOT NULL,
	"created" integer DEFAULT 0 NOT NULL,
	"updated" integer DEFAULT 0 NOT NULL,
	"unchanged" integer DEFAULT 0 NOT NULL,
	"overridden" integer DEFAULT 0 NOT NULL,
	"rejected" integer DEFAULT 0 NOT NULL,
	"deactivated" integer DEFAULT 0 NOT NULL,
	"changes_stored" integer DEFAULT 0 NOT NULL,
	"changes_truncated" boolean DEFAULT false NOT NULL,
	"error" varchar(500)
);
--> statement-breakpoint
ALTER TABLE "accounting_sync_changes" ADD CONSTRAINT "accounting_sync_changes_sync_id_accounting_syncs_id_fk" FOREIGN KEY ("sync_id") REFERENCES "public"."accounting_syncs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "accounting_agents_key_id_uq" ON "accounting_agents" USING btree ("key_id");--> statement-breakpoint
CREATE INDEX "accounting_audit_at_idx" ON "accounting_audit" USING btree ("at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "accounting_audit_event_idx" ON "accounting_audit" USING btree ("event","at" DESC NULLS LAST);--> statement-breakpoint
CREATE UNIQUE INDEX "accounting_customers_user_provider_uq" ON "accounting_customers" USING btree ("user_id","provider");--> statement-breakpoint
CREATE UNIQUE INDEX "accounting_jobs_dedupe_uq" ON "accounting_jobs" USING btree ("dedupe_key");--> statement-breakpoint
CREATE INDEX "accounting_jobs_due_idx" ON "accounting_jobs" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "accounting_jobs_created_idx" ON "accounting_jobs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "accounting_jobs_order_idx" ON "accounting_jobs" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "accounting_sync_changes_sync_idx" ON "accounting_sync_changes" USING btree ("sync_id","at");--> statement-breakpoint
CREATE INDEX "accounting_sync_changes_at_idx" ON "accounting_sync_changes" USING btree ("at");--> statement-breakpoint
CREATE INDEX "accounting_syncs_started_idx" ON "accounting_syncs" USING btree ("started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "accounting_syncs_one_running" ON "accounting_syncs" USING btree ("status") WHERE "accounting_syncs"."status" = 'running';