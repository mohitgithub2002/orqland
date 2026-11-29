ALTER TYPE "public"."order_status" ADD VALUE 'DELIVERY_RECALLED' BEFORE 'DELIVERED';--> statement-breakpoint
ALTER TYPE "public"."delivery_task_status" ADD VALUE 'RECALLED' BEFORE 'DELIVERED';--> statement-breakpoint
CREATE TABLE "listing_preparation_times" (
	"listing_id" uuid PRIMARY KEY NOT NULL,
	"orqspace_id" uuid NOT NULL,
	"preparation_minutes" smallint NOT NULL,
	"updated_by_user_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "listing_preparation_times_minutes_chk" CHECK ("listing_preparation_times"."preparation_minutes" BETWEEN 1 AND 480)
);
--> statement-breakpoint
CREATE TABLE "orqspace_admins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"orqspace_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"added_by_user_id" uuid,
	"removed_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "schedule_confirmed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "schedule_window_opened_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "expected_completion_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "fulfilment_estimate" jsonb;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "agent_assigned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "customer_arrived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "pickup_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "pickup_verification_method" varchar(16);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "delivery_recalled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "recall_reason" text;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "returned_to_workspace_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "delivery_tasks" ADD COLUMN "estimated_duration_minutes" integer;--> statement-breakpoint
ALTER TABLE "delivery_tasks" ADD COLUMN "route_source" varchar(12);--> statement-breakpoint
ALTER TABLE "delivery_tasks" ADD COLUMN "recalled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "delivery_tasks" ADD COLUMN "recall_reason" text;--> statement-breakpoint
ALTER TABLE "delivery_tasks" ADD COLUMN "returned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "orqspace_delivery_settings" ADD COLUMN "default_preparation_minutes" smallint;--> statement-breakpoint
ALTER TABLE "orqspace_delivery_settings" ADD COLUMN "assignment_buffer_minutes" smallint DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "orqspace_delivery_settings" ADD COLUMN "handover_buffer_minutes" smallint DEFAULT 5 NOT NULL;--> statement-breakpoint
ALTER TABLE "listing_preparation_times" ADD CONSTRAINT "listing_preparation_times_listing_id_orq_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."orq_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_preparation_times" ADD CONSTRAINT "listing_preparation_times_orqspace_id_orqspaces_id_fk" FOREIGN KEY ("orqspace_id") REFERENCES "public"."orqspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "listing_preparation_times" ADD CONSTRAINT "listing_preparation_times_updated_by_user_id_orq_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."orq_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orqspace_admins" ADD CONSTRAINT "orqspace_admins_orqspace_id_orqspaces_id_fk" FOREIGN KEY ("orqspace_id") REFERENCES "public"."orqspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orqspace_admins" ADD CONSTRAINT "orqspace_admins_user_id_orq_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."orq_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orqspace_admins" ADD CONSTRAINT "orqspace_admins_added_by_user_id_orq_users_id_fk" FOREIGN KEY ("added_by_user_id") REFERENCES "public"."orq_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "orqspace_admins" ADD CONSTRAINT "orqspace_admins_removed_by_user_id_orq_users_id_fk" FOREIGN KEY ("removed_by_user_id") REFERENCES "public"."orq_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "listing_preparation_times_orqspace_idx" ON "listing_preparation_times" USING btree ("orqspace_id");--> statement-breakpoint
CREATE UNIQUE INDEX "orqspace_admins_live_uq" ON "orqspace_admins" USING btree ("orqspace_id","user_id") WHERE "orqspace_admins"."removed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "orqspace_admins_user_idx" ON "orqspace_admins" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "orders_scheduled_idx" ON "orders" USING btree ("orqspace_id","scheduled_for") WHERE "orders"."scheduled_for" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD CONSTRAINT "orders_pickup_verification_chk" CHECK ("orders"."pickup_verification_method" IS NULL OR "orders"."pickup_verification_method" IN ('OTP', 'ORDER_REFERENCE'));--> statement-breakpoint
ALTER TABLE "orqspace_delivery_settings" ADD CONSTRAINT "orqspace_delivery_settings_prep_chk" CHECK ("orqspace_delivery_settings"."default_preparation_minutes" IS NULL OR "orqspace_delivery_settings"."default_preparation_minutes" BETWEEN 1 AND 480);--> statement-breakpoint
ALTER TABLE "orqspace_delivery_settings" ADD CONSTRAINT "orqspace_delivery_settings_buffers_chk" CHECK ("orqspace_delivery_settings"."assignment_buffer_minutes" BETWEEN 0 AND 120 AND "orqspace_delivery_settings"."handover_buffer_minutes" BETWEEN 0 AND 120);