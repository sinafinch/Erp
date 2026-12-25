CREATE TABLE "job_stage_history" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stage_id" uuid NOT NULL,
	"job_id" uuid NOT NULL,
	"from_status" varchar(20),
	"to_status" varchar(20),
	"summary" varchar(500) NOT NULL,
	"changed_by" uuid,
	"changed_by_name" varchar(120),
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"name" varchar(120) NOT NULL,
	"station_id" uuid NOT NULL,
	"assignee_id" uuid,
	"duration_minutes" integer DEFAULT 60 NOT NULL,
	"planned_start" timestamp with time zone,
	"planned_end" timestamp with time zone,
	"actual_start" timestamp with time zone,
	"actual_end" timestamp with time zone,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"note" varchar(500),
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "production_stations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(80) NOT NULL,
	"kind" varchar(30) DEFAULT 'other' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "production_template_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"name" varchar(120) NOT NULL,
	"station_id" uuid NOT NULL,
	"duration_minutes" integer DEFAULT 60 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "production_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"description" varchar(300),
	"created_by" uuid,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "job_stage_history" ADD CONSTRAINT "job_stage_history_stage_id_job_stages_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."job_stages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_stage_history" ADD CONSTRAINT "job_stage_history_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_stage_history" ADD CONSTRAINT "job_stage_history_changed_by_users_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_stages" ADD CONSTRAINT "job_stages_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_stages" ADD CONSTRAINT "job_stages_station_id_production_stations_id_fk" FOREIGN KEY ("station_id") REFERENCES "public"."production_stations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_stages" ADD CONSTRAINT "job_stages_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_stages" ADD CONSTRAINT "job_stages_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_stages" ADD CONSTRAINT "job_stages_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_stations" ADD CONSTRAINT "production_stations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_stations" ADD CONSTRAINT "production_stations_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_template_stages" ADD CONSTRAINT "production_template_stages_template_id_production_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."production_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_template_stages" ADD CONSTRAINT "production_template_stages_station_id_production_stations_id_fk" FOREIGN KEY ("station_id") REFERENCES "public"."production_stations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_templates" ADD CONSTRAINT "production_templates_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_templates" ADD CONSTRAINT "production_templates_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "job_stage_history_stage_idx" ON "job_stage_history" USING btree ("stage_id");--> statement-breakpoint
CREATE INDEX "job_stage_history_job_idx" ON "job_stage_history" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "job_stages_job_idx" ON "job_stages" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "job_stages_station_idx" ON "job_stages" USING btree ("station_id");--> statement-breakpoint
CREATE INDEX "job_stages_status_idx" ON "job_stages" USING btree ("status");--> statement-breakpoint
CREATE INDEX "job_stages_planned_start_idx" ON "job_stages" USING btree ("planned_start");--> statement-breakpoint
CREATE INDEX "job_stages_assignee_idx" ON "job_stages" USING btree ("assignee_id");--> statement-breakpoint
CREATE UNIQUE INDEX "production_stations_name_idx" ON "production_stations" USING btree ("name");--> statement-breakpoint
CREATE INDEX "production_template_stages_template_idx" ON "production_template_stages" USING btree ("template_id");--> statement-breakpoint
CREATE UNIQUE INDEX "production_templates_name_idx" ON "production_templates" USING btree ("name");--> statement-breakpoint
INSERT INTO "production_stations" ("name", "kind") VALUES ('چاپ دیجیتال', 'digital'), ('چاپ افست', 'offset'), ('سلفون', 'lamination'), ('برش', 'cutting'), ('صحافی', 'binding'), ('دایکات', 'diecut') ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "production_templates" ("name", "description") SELECT 'چاپ دیجیتال + سلفون + برش', 'مسیر رایج کارت ویزیت، تراکت و بروشور دیجیتال' WHERE NOT EXISTS (SELECT 1 FROM "production_templates" WHERE "name" = 'چاپ دیجیتال + سلفون + برش');
--> statement-breakpoint
INSERT INTO "production_templates" ("name", "description") SELECT 'افست + صحافی', 'مسیر رایج کتاب، جزوه و کاتالوگ افست' WHERE NOT EXISTS (SELECT 1 FROM "production_templates" WHERE "name" = 'افست + صحافی');
--> statement-breakpoint
INSERT INTO "production_template_stages" ("template_id", "position", "name", "station_id", "duration_minutes") SELECT t."id", 1, 'چاپ دیجیتال', s."id", 60 FROM "production_templates" t, "production_stations" s WHERE t."name" = 'چاپ دیجیتال + سلفون + برش' AND s."name" = 'چاپ دیجیتال' AND NOT EXISTS (SELECT 1 FROM "production_template_stages" ts WHERE ts."template_id" = t."id" AND ts."position" = 1);
--> statement-breakpoint
INSERT INTO "production_template_stages" ("template_id", "position", "name", "station_id", "duration_minutes") SELECT t."id", 2, 'سلفون', s."id", 30 FROM "production_templates" t, "production_stations" s WHERE t."name" = 'چاپ دیجیتال + سلفون + برش' AND s."name" = 'سلفون' AND NOT EXISTS (SELECT 1 FROM "production_template_stages" ts WHERE ts."template_id" = t."id" AND ts."position" = 2);
--> statement-breakpoint
INSERT INTO "production_template_stages" ("template_id", "position", "name", "station_id", "duration_minutes") SELECT t."id", 3, 'برش', s."id", 30 FROM "production_templates" t, "production_stations" s WHERE t."name" = 'چاپ دیجیتال + سلفون + برش' AND s."name" = 'برش' AND NOT EXISTS (SELECT 1 FROM "production_template_stages" ts WHERE ts."template_id" = t."id" AND ts."position" = 3);
--> statement-breakpoint
INSERT INTO "production_template_stages" ("template_id", "position", "name", "station_id", "duration_minutes") SELECT t."id", 1, 'چاپ افست', s."id", 120 FROM "production_templates" t, "production_stations" s WHERE t."name" = 'افست + صحافی' AND s."name" = 'چاپ افست' AND NOT EXISTS (SELECT 1 FROM "production_template_stages" ts WHERE ts."template_id" = t."id" AND ts."position" = 1);
--> statement-breakpoint
INSERT INTO "production_template_stages" ("template_id", "position", "name", "station_id", "duration_minutes") SELECT t."id", 2, 'صحافی', s."id", 90 FROM "production_templates" t, "production_stations" s WHERE t."name" = 'افست + صحافی' AND s."name" = 'صحافی' AND NOT EXISTS (SELECT 1 FROM "production_template_stages" ts WHERE ts."template_id" = t."id" AND ts."position" = 2);
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'production.view' FROM "roles" WHERE "key" = 'admin' ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'production.manage' FROM "roles" WHERE "key" = 'admin' ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'production.update_own_stage' FROM "roles" WHERE "key" = 'admin' ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'production.view' FROM "roles" WHERE "key" = 'manager' ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'production.manage' FROM "roles" WHERE "key" = 'manager' ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'production.update_own_stage' FROM "roles" WHERE "key" = 'manager' ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'production.view' FROM "roles" WHERE "key" = 'operator' ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'production.update_own_stage' FROM "roles" WHERE "key" = 'operator' ON CONFLICT DO NOTHING;
