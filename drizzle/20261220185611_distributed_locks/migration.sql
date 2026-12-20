CREATE SEQUENCE "public"."lock_fencing_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "distributed_locks" (
	"key" text PRIMARY KEY,
	"owner" text NOT NULL,
	"fencing_token" bigint NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "distributed_locks" ENABLE ROW LEVEL SECURITY;