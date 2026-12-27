ALTER TABLE "production_template_stages" ADD COLUMN "setup_minutes" integer DEFAULT 15 NOT NULL;
--> statement-breakpoint
ALTER TABLE "production_template_stages" ADD COLUMN "minutes_per_1000" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "production_template_stages" SET "setup_minutes" = "duration_minutes";
--> statement-breakpoint
ALTER TABLE "production_template_stages" DROP COLUMN "duration_minutes";
--> statement-breakpoint
UPDATE "production_template_stages" ts SET "setup_minutes" = 20, "minutes_per_1000" = 40 FROM "production_templates" t, "production_stations" s WHERE ts."template_id" = t."id" AND ts."station_id" = s."id" AND t."name" = 'چاپ دیجیتال + سلفون + برش' AND s."name" = 'چاپ دیجیتال';
--> statement-breakpoint
UPDATE "production_template_stages" ts SET "setup_minutes" = 10, "minutes_per_1000" = 20 FROM "production_templates" t, "production_stations" s WHERE ts."template_id" = t."id" AND ts."station_id" = s."id" AND t."name" = 'چاپ دیجیتال + سلفون + برش' AND s."name" = 'سلفون';
--> statement-breakpoint
UPDATE "production_template_stages" ts SET "setup_minutes" = 10, "minutes_per_1000" = 20 FROM "production_templates" t, "production_stations" s WHERE ts."template_id" = t."id" AND ts."station_id" = s."id" AND t."name" = 'چاپ دیجیتال + سلفون + برش' AND s."name" = 'برش';
--> statement-breakpoint
UPDATE "production_template_stages" ts SET "setup_minutes" = 30, "minutes_per_1000" = 90 FROM "production_templates" t, "production_stations" s WHERE ts."template_id" = t."id" AND ts."station_id" = s."id" AND t."name" = 'افست + صحافی' AND s."name" = 'چاپ افست';
--> statement-breakpoint
UPDATE "production_template_stages" ts SET "setup_minutes" = 30, "minutes_per_1000" = 60 FROM "production_templates" t, "production_stations" s WHERE ts."template_id" = t."id" AND ts."station_id" = s."id" AND t."name" = 'افست + صحافی' AND s."name" = 'صحافی';
--> statement-breakpoint
ALTER TABLE "job_stages" ADD COLUMN "setup_minutes" integer DEFAULT 15 NOT NULL;
--> statement-breakpoint
ALTER TABLE "job_stages" ADD COLUMN "minutes_per_1000" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "job_stages" SET "setup_minutes" = "duration_minutes";
--> statement-breakpoint
ALTER TABLE "job_stages" ADD COLUMN "printed_quantity" numeric(14, 3);
--> statement-breakpoint
ALTER TABLE "job_stages" ADD COLUMN "waste_quantity" numeric(14, 3);
--> statement-breakpoint
ALTER TABLE "job_stages" ADD COLUMN "paper" varchar(200);
--> statement-breakpoint
ALTER TABLE "job_stages" ADD COLUMN "ink_code" varchar(100);
