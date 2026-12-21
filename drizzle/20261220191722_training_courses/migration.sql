ALTER TABLE "trainings" ADD COLUMN "courses" jsonb DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE "trainings" DROP COLUMN "course_names";