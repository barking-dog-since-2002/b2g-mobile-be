CREATE TYPE "archive_reason" AS ENUM('past', 'removed', 'hidden');--> statement-breakpoint
CREATE TYPE "sync_run_status" AS ENUM('running', 'success', 'partial', 'failed');--> statement-breakpoint
CREATE TYPE "training_kind" AS ENUM('in-person', 'live-online', 'free-webinar');--> statement-breakpoint
CREATE TYPE "training_status" AS ENUM('open', 'closed', 'sold-out', 'past');--> statement-breakpoint
CREATE TABLE "sync_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone,
	"status" "sync_run_status" DEFAULT 'running'::"sync_run_status" NOT NULL,
	"calendar_complete" boolean DEFAULT false NOT NULL,
	"listed" integer DEFAULT 0 NOT NULL,
	"fetched" integer DEFAULT 0 NOT NULL,
	"updated" integer DEFAULT 0 NOT NULL,
	"unchanged" integer DEFAULT 0 NOT NULL,
	"archived" integer DEFAULT 0 NOT NULL,
	"restored" integer DEFAULT 0 NOT NULL,
	"failed" integer DEFAULT 0 NOT NULL,
	"errors" jsonb DEFAULT '[]' NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sync_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trainings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
	"wp_id" integer NOT NULL UNIQUE,
	"slug" text NOT NULL,
	"previous_slugs" text[] DEFAULT '{}'::text[] NOT NULL,
	"kind" "training_kind" NOT NULL,
	"title" text NOT NULL,
	"status" "training_status" NOT NULL,
	"status_text" text,
	"registration_open" boolean DEFAULT false NOT NULL,
	"registration_url" text,
	"public_path" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"start_time" time,
	"end_time" time,
	"timezone" text DEFAULT 'America/Los_Angeles' NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"multi_day" boolean DEFAULT false NOT NULL,
	"city" text,
	"state" text,
	"state_code" text,
	"venue" text,
	"address" text,
	"address2" text,
	"postal_code" text,
	"display_price" text,
	"tickets" jsonb DEFAULT '[]' NOT NULL,
	"course_slugs" text[] DEFAULT '{}'::text[] NOT NULL,
	"course_names" text[] DEFAULT '{}'::text[] NOT NULL,
	"summary" text,
	"description_html" text,
	"image_url" text,
	"image_alt" text,
	"announcement_url" text,
	"instructor" jsonb,
	"webinar" jsonb,
	"wp_modified_at" timestamp with time zone,
	"content_hash" text NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"synced_at" timestamp with time zone NOT NULL,
	"archived_at" timestamp with time zone,
	"archive_reason" "archive_reason",
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "trainings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "sync_runs_started_idx" ON "sync_runs" ("started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "trainings_active_slug_uq" ON "trainings" ("slug") WHERE "archived_at" is null;--> statement-breakpoint
CREATE INDEX "trainings_archived_starts_idx" ON "trainings" ("archived_at","starts_at");--> statement-breakpoint
CREATE INDEX "trainings_kind_idx" ON "trainings" ("kind");--> statement-breakpoint
CREATE INDEX "trainings_state_code_idx" ON "trainings" ("state_code");--> statement-breakpoint
CREATE INDEX "trainings_course_slugs_gin" ON "trainings" USING gin ("course_slugs");--> statement-breakpoint
CREATE INDEX "trainings_previous_slugs_gin" ON "trainings" USING gin ("previous_slugs");