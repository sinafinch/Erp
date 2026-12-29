CREATE TABLE "proof_review_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token" varchar(64) NOT NULL,
	"job_id" uuid NOT NULL,
	"created_by" uuid,
	"created_by_name" varchar(120),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "proof_review_links_token_unique" UNIQUE("token")
);
--> statement-breakpoint
ALTER TABLE "proof_review_links" ADD CONSTRAINT "proof_review_links_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "proof_review_links" ADD CONSTRAINT "proof_review_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "proof_review_links_job_idx" ON "proof_review_links" USING btree ("job_id");
--> statement-breakpoint
ALTER TABLE "job_stages" ADD COLUMN "paper_item_id" uuid;
--> statement-breakpoint
ALTER TABLE "job_stages" ADD CONSTRAINT "job_stages_paper_item_id_catalog_items_id_fk" FOREIGN KEY ("paper_item_id") REFERENCES "public"."catalog_items"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "inventory_transactions" ADD COLUMN "job_stage_id" uuid;
--> statement-breakpoint
CREATE INDEX "inventory_transactions_job_stage_idx" ON "inventory_transactions" USING btree ("job_stage_id");
