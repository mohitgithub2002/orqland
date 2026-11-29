CREATE TYPE "public"."service_booking_mode" AS ENUM('SLOT', 'REQUEST', 'SESSION');--> statement-breakpoint
CREATE TYPE "public"."service_booking_status" AS ENUM('PENDING', 'TIME_PROPOSED', 'CONFIRMED', 'PREPARING', 'READY', 'TRAVELLING', 'ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED', 'CANCELLED', 'NO_SHOW', 'EXPIRED');--> statement-breakpoint
CREATE TYPE "public"."service_session_status" AS ENUM('DRAFT', 'PUBLISHED', 'PREPARING', 'LIVE', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."service_type" AS ENUM('AT_PROVIDER_LOCATION', 'AT_CUSTOMER_LOCATION', 'DINE_IN', 'CONSULTING', 'EVENT', 'WORKSHOP', 'ONLINE');--> statement-breakpoint
CREATE TYPE "public"."rental_handover_method" AS ENUM('CUSTOMER_PICKUP', 'SELLER_DELIVERY');--> statement-breakpoint
CREATE TYPE "public"."rental_mode" AS ENUM('INSTANT', 'SCHEDULED');--> statement-breakpoint
CREATE TYPE "public"."rental_rate_unit" AS ENUM('HOUR', 'DAY');--> statement-breakpoint
CREATE TYPE "public"."rental_return_method" AS ENUM('CUSTOMER_RETURN', 'SELLER_PICKUP');--> statement-breakpoint
CREATE TYPE "public"."rental_status" AS ENUM('REQUESTED', 'CONFIRMED', 'REJECTED', 'OUT_FOR_DELIVERY', 'ACTIVE', 'RETURN_PICKUP', 'RETURNED', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TABLE "service_booking_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_id" uuid NOT NULL,
	"from_status" "service_booking_status",
	"to_status" "service_booking_status" NOT NULL,
	"actor_user_id" uuid,
	"actor_role" "actor_role" NOT NULL,
	"reason" text,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"booking_number" varchar(24) NOT NULL,
	"orqspace_id" uuid NOT NULL,
	"listing_id" uuid,
	"customer_id" uuid NOT NULL,
	"slot_id" uuid,
	"session_id" uuid,
	"service_type" "service_type" NOT NULL,
	"mode" "service_booking_mode" NOT NULL,
	"status" "service_booking_status" DEFAULT 'PENDING' NOT NULL,
	"title" varchar(255) NOT NULL,
	"image_url" text,
	"duration_minutes" smallint NOT NULL,
	"guests" smallint DEFAULT 1 NOT NULL,
	"price_unit" varchar(12) NOT NULL,
	"unit_price" numeric(12, 2) NOT NULL,
	"total_amount" numeric(12, 2) NOT NULL,
	"currency" char(3) DEFAULT 'INR' NOT NULL,
	"payment_method" "order_payment_method" NOT NULL,
	"payment_status" varchar(12) DEFAULT 'PENDING' NOT NULL,
	"customer_snapshot" jsonb NOT NULL,
	"service_address" jsonb,
	"distance_km" numeric(8, 2),
	"travel_minutes" integer,
	"customer_note" text,
	"requested_start" timestamp with time zone NOT NULL,
	"requested_end" timestamp with time zone NOT NULL,
	"scheduled_start" timestamp with time zone,
	"scheduled_end" timestamp with time zone,
	"proposed_start" timestamp with time zone,
	"proposed_end" timestamp with time zone,
	"proposed_slot_id" uuid,
	"proposed_by_role" "actor_role",
	"proposal_note" text,
	"proposal_status" varchar(10),
	"proposed_at" timestamp with time zone,
	"proposal_count" smallint DEFAULT 0 NOT NULL,
	"status_before_proposal" "service_booking_status",
	"accepted_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"preparation_started_at" timestamp with time zone,
	"preparation_minutes" smallint,
	"ready_at" timestamp with time zone,
	"travel_started_at" timestamp with time zone,
	"arrived_at" timestamp with time zone,
	"customer_arrived_at" timestamp with time zone,
	"service_started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"rejected_at" timestamp with time zone,
	"rejection_reason" text,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"cancelled_by_role" "actor_role",
	"meeting_link_sent_at" timestamp with time zone,
	"reminder_sent_at" timestamp with time zone,
	"idempotency_key" varchar(64) NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_bookings_booking_number_unique" UNIQUE("booking_number"),
	CONSTRAINT "service_bookings_guests_chk" CHECK ("service_bookings"."guests" BETWEEN 1 AND 500),
	CONSTRAINT "service_bookings_amount_chk" CHECK ("service_bookings"."total_amount" >= 0 AND "service_bookings"."unit_price" >= 0),
	CONSTRAINT "service_bookings_window_chk" CHECK ("service_bookings"."requested_end" > "service_bookings"."requested_start"),
	CONSTRAINT "service_bookings_session_chk" CHECK (("service_bookings"."mode" = 'SESSION') = ("service_bookings"."session_id" IS NOT NULL)),
	CONSTRAINT "service_bookings_payment_status_chk" CHECK ("service_bookings"."payment_status" IN ('PENDING', 'PAID', 'REFUND_DUE', 'REFUNDED')),
	CONSTRAINT "service_bookings_proposal_status_chk" CHECK ("service_bookings"."proposal_status" IS NULL OR "service_bookings"."proposal_status" IN ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN'))
);
--> statement-breakpoint
CREATE TABLE "service_offerings" (
	"listing_id" uuid PRIMARY KEY NOT NULL,
	"orqspace_id" uuid NOT NULL,
	"service_type" "service_type" NOT NULL,
	"duration_minutes" smallint DEFAULT 60 NOT NULL,
	"allow_slot_booking" boolean DEFAULT true NOT NULL,
	"allow_requests" boolean DEFAULT true NOT NULL,
	"preparation_minutes" smallint DEFAULT 15 NOT NULL,
	"max_guests" smallint DEFAULT 1 NOT NULL,
	"price_unit" varchar(12) DEFAULT 'PER_PERSON' NOT NULL,
	"service_radius_km" numeric(6, 2),
	"support_window_hours" smallint DEFAULT 24 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_offerings_duration_chk" CHECK ("service_offerings"."duration_minutes" BETWEEN 5 AND 1440),
	CONSTRAINT "service_offerings_guests_chk" CHECK ("service_offerings"."max_guests" BETWEEN 1 AND 500),
	CONSTRAINT "service_offerings_prep_chk" CHECK ("service_offerings"."preparation_minutes" BETWEEN 0 AND 480),
	CONSTRAINT "service_offerings_price_unit_chk" CHECK ("service_offerings"."price_unit" IN ('PER_PERSON', 'PER_BOOKING'))
);
--> statement-breakpoint
CREATE TABLE "service_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_number" varchar(24) NOT NULL,
	"orqspace_id" uuid NOT NULL,
	"listing_id" uuid NOT NULL,
	"service_type" "service_type" NOT NULL,
	"title" varchar(255) NOT NULL,
	"description" text,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"capacity" integer NOT NULL,
	"booked" integer DEFAULT 0 NOT NULL,
	"seat_price" numeric(12, 2) NOT NULL,
	"status" "service_session_status" DEFAULT 'DRAFT' NOT NULL,
	"venue" jsonb,
	"meeting_link" text,
	"meeting_link_added_at" timestamp with time zone,
	"meeting_link_sent_at" timestamp with time zone,
	"meeting_link_alert_at" timestamp with time zone,
	"reminders_sent_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"preparation_started_at" timestamp with time zone,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"created_by_user_id" uuid,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_sessions_session_number_unique" UNIQUE("session_number"),
	CONSTRAINT "service_sessions_time_chk" CHECK ("service_sessions"."ends_at" > "service_sessions"."starts_at"),
	CONSTRAINT "service_sessions_capacity_chk" CHECK ("service_sessions"."capacity" BETWEEN 1 AND 100000 AND "service_sessions"."booked" BETWEEN 0 AND "service_sessions"."capacity"),
	CONSTRAINT "service_sessions_type_chk" CHECK ("service_sessions"."service_type" IN ('EVENT', 'WORKSHOP', 'ONLINE')),
	CONSTRAINT "service_sessions_price_chk" CHECK ("service_sessions"."seat_price" >= 0)
);
--> statement-breakpoint
CREATE TABLE "service_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"orqspace_id" uuid NOT NULL,
	"listing_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"capacity" smallint DEFAULT 1 NOT NULL,
	"booked" smallint DEFAULT 0 NOT NULL,
	"status" varchar(10) DEFAULT 'OPEN' NOT NULL,
	"created_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_slots_time_chk" CHECK ("service_slots"."ends_at" > "service_slots"."starts_at"),
	CONSTRAINT "service_slots_capacity_chk" CHECK ("service_slots"."capacity" BETWEEN 1 AND 500 AND "service_slots"."booked" BETWEEN 0 AND "service_slots"."capacity"),
	CONSTRAINT "service_slots_status_chk" CHECK ("service_slots"."status" IN ('OPEN', 'CLOSED'))
);
--> statement-breakpoint
CREATE TABLE "rental_bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rental_number" varchar(24) NOT NULL,
	"orqspace_id" uuid NOT NULL,
	"listing_id" uuid,
	"variant_id" uuid,
	"customer_id" uuid NOT NULL,
	"mode" "rental_mode" NOT NULL,
	"status" "rental_status" DEFAULT 'REQUESTED' NOT NULL,
	"title" varchar(255) NOT NULL,
	"variant_label" varchar(255),
	"image_url" text,
	"quantity" smallint DEFAULT 1 NOT NULL,
	"rate_unit" "rental_rate_unit" NOT NULL,
	"rate_amount" numeric(12, 2) NOT NULL,
	"deposit_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone NOT NULL,
	"original_end_at" timestamp with time zone NOT NULL,
	"handover_method" "rental_handover_method" NOT NULL,
	"return_method" "rental_return_method" NOT NULL,
	"customer_snapshot" jsonb NOT NULL,
	"address_snapshot" jsonb,
	"customer_note" text,
	"base_amount" numeric(12, 2) NOT NULL,
	"extension_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"late_fee_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"damage_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"adjustment_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"final_amount" numeric(12, 2),
	"payment_method" "order_payment_method" NOT NULL,
	"payment_status" varchar(16) DEFAULT 'PENDING' NOT NULL,
	"accepted_at" timestamp with time zone,
	"rejected_at" timestamp with time zone,
	"rejection_reason" text,
	"delivery_started_at" timestamp with time zone,
	"handed_over_at" timestamp with time zone,
	"return_pickup_started_at" timestamp with time zone,
	"returned_at" timestamp with time zone,
	"inspected_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"cancelled_by_role" "actor_role",
	"overdue_notified_at" timestamp with time zone,
	"item_condition" varchar(16),
	"inspection_notes" text,
	"early_closure_requested_at" timestamp with time zone,
	"early_closure_requested_by_role" "actor_role",
	"early_closure_note" text,
	"idempotency_key" varchar(64) NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rental_bookings_rental_number_unique" UNIQUE("rental_number"),
	CONSTRAINT "rental_bookings_period_chk" CHECK ("rental_bookings"."end_at" > "rental_bookings"."start_at"),
	CONSTRAINT "rental_bookings_quantity_chk" CHECK ("rental_bookings"."quantity" BETWEEN 1 AND 100),
	CONSTRAINT "rental_bookings_condition_chk" CHECK ("rental_bookings"."item_condition" IS NULL OR "rental_bookings"."item_condition" IN ('GOOD', 'DAMAGED', 'MISSING_ITEMS')),
	CONSTRAINT "rental_bookings_payment_status_chk" CHECK ("rental_bookings"."payment_status" IN ('PENDING', 'PAID', 'PARTIALLY_PAID', 'REFUND_DUE', 'REFUNDED')),
	CONSTRAINT "rental_bookings_amounts_chk" CHECK ("rental_bookings"."base_amount" >= 0 AND "rental_bookings"."extension_amount" >= 0 AND "rental_bookings"."late_fee_amount" >= 0 AND "rental_bookings"."damage_amount" >= 0)
);
--> statement-breakpoint
CREATE TABLE "rental_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rental_id" uuid NOT NULL,
	"from_status" "rental_status",
	"to_status" "rental_status" NOT NULL,
	"actor_user_id" uuid,
	"actor_role" "actor_role" NOT NULL,
	"reason" text,
	"metadata" jsonb,
	"created_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rental_extension_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rental_id" uuid NOT NULL,
	"current_end_at" timestamp with time zone NOT NULL,
	"requested_end_at" timestamp with time zone NOT NULL,
	"additional_amount" numeric(12, 2) NOT NULL,
	"status" varchar(10) DEFAULT 'PENDING' NOT NULL,
	"note" text,
	"response_note" text,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"responded_at" timestamp with time zone,
	"responded_by_user_id" uuid,
	CONSTRAINT "rental_extension_requests_status_chk" CHECK ("rental_extension_requests"."status" IN ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN')),
	CONSTRAINT "rental_extension_requests_end_chk" CHECK ("rental_extension_requests"."requested_end_at" > "rental_extension_requests"."current_end_at")
);
--> statement-breakpoint
CREATE TABLE "rental_offerings" (
	"listing_id" uuid PRIMARY KEY NOT NULL,
	"orqspace_id" uuid NOT NULL,
	"rate_unit" "rental_rate_unit" DEFAULT 'DAY' NOT NULL,
	"deposit_amount" numeric(12, 2) DEFAULT '0' NOT NULL,
	"min_units" smallint DEFAULT 1 NOT NULL,
	"max_units" smallint DEFAULT 30 NOT NULL,
	"allow_instant" boolean DEFAULT true NOT NULL,
	"allow_scheduled" boolean DEFAULT true NOT NULL,
	"offers_delivery" boolean DEFAULT true NOT NULL,
	"offers_pickup_return" boolean DEFAULT true NOT NULL,
	"late_fee_per_unit" numeric(12, 2) DEFAULT '0' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"updated_by_user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rental_offerings_units_chk" CHECK ("rental_offerings"."min_units" >= 1 AND "rental_offerings"."max_units" >= "rental_offerings"."min_units"),
	CONSTRAINT "rental_offerings_amounts_chk" CHECK ("rental_offerings"."deposit_amount" >= 0 AND "rental_offerings"."late_fee_per_unit" >= 0)
);
--> statement-breakpoint
ALTER TABLE "service_booking_events" ADD CONSTRAINT "service_booking_events_booking_id_service_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."service_bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_booking_events" ADD CONSTRAINT "service_booking_events_actor_user_id_orq_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."orq_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_orqspace_id_orqspaces_id_fk" FOREIGN KEY ("orqspace_id") REFERENCES "public"."orqspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_listing_id_orq_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."orq_listings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_customer_id_orq_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."orq_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_slot_id_service_slots_id_fk" FOREIGN KEY ("slot_id") REFERENCES "public"."service_slots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_session_id_service_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."service_sessions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_bookings" ADD CONSTRAINT "service_bookings_proposed_slot_id_service_slots_id_fk" FOREIGN KEY ("proposed_slot_id") REFERENCES "public"."service_slots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_offerings" ADD CONSTRAINT "service_offerings_listing_id_orq_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."orq_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_offerings" ADD CONSTRAINT "service_offerings_orqspace_id_orqspaces_id_fk" FOREIGN KEY ("orqspace_id") REFERENCES "public"."orqspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_offerings" ADD CONSTRAINT "service_offerings_updated_by_user_id_orq_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."orq_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_sessions" ADD CONSTRAINT "service_sessions_orqspace_id_orqspaces_id_fk" FOREIGN KEY ("orqspace_id") REFERENCES "public"."orqspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_sessions" ADD CONSTRAINT "service_sessions_listing_id_orq_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."orq_listings"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_sessions" ADD CONSTRAINT "service_sessions_created_by_user_id_orq_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."orq_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_slots" ADD CONSTRAINT "service_slots_orqspace_id_orqspaces_id_fk" FOREIGN KEY ("orqspace_id") REFERENCES "public"."orqspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_slots" ADD CONSTRAINT "service_slots_listing_id_orq_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."orq_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_slots" ADD CONSTRAINT "service_slots_created_by_user_id_orq_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."orq_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_bookings" ADD CONSTRAINT "rental_bookings_orqspace_id_orqspaces_id_fk" FOREIGN KEY ("orqspace_id") REFERENCES "public"."orqspaces"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_bookings" ADD CONSTRAINT "rental_bookings_listing_id_orq_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."orq_listings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_bookings" ADD CONSTRAINT "rental_bookings_variant_id_orq_listing_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."orq_listing_variants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_bookings" ADD CONSTRAINT "rental_bookings_customer_id_orq_users_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."orq_users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_events" ADD CONSTRAINT "rental_events_rental_id_rental_bookings_id_fk" FOREIGN KEY ("rental_id") REFERENCES "public"."rental_bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_events" ADD CONSTRAINT "rental_events_actor_user_id_orq_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."orq_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_extension_requests" ADD CONSTRAINT "rental_extension_requests_rental_id_rental_bookings_id_fk" FOREIGN KEY ("rental_id") REFERENCES "public"."rental_bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_extension_requests" ADD CONSTRAINT "rental_extension_requests_responded_by_user_id_orq_users_id_fk" FOREIGN KEY ("responded_by_user_id") REFERENCES "public"."orq_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_offerings" ADD CONSTRAINT "rental_offerings_listing_id_orq_listings_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."orq_listings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_offerings" ADD CONSTRAINT "rental_offerings_orqspace_id_orqspaces_id_fk" FOREIGN KEY ("orqspace_id") REFERENCES "public"."orqspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rental_offerings" ADD CONSTRAINT "rental_offerings_updated_by_user_id_orq_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."orq_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "service_booking_events_booking_idx" ON "service_booking_events" USING btree ("booking_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "service_bookings_customer_idempotency_uq" ON "service_bookings" USING btree ("customer_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "service_bookings_orqspace_status_idx" ON "service_bookings" USING btree ("orqspace_id","status","requested_start");--> statement-breakpoint
CREATE INDEX "service_bookings_customer_idx" ON "service_bookings" USING btree ("customer_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "service_bookings_session_idx" ON "service_bookings" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "service_bookings_slot_idx" ON "service_bookings" USING btree ("slot_id");--> statement-breakpoint
CREATE INDEX "service_offerings_orqspace_idx" ON "service_offerings" USING btree ("orqspace_id");--> statement-breakpoint
CREATE INDEX "service_sessions_orqspace_start_idx" ON "service_sessions" USING btree ("orqspace_id","starts_at");--> statement-breakpoint
CREATE INDEX "service_sessions_status_start_idx" ON "service_sessions" USING btree ("status","starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "service_slots_listing_start_uq" ON "service_slots" USING btree ("listing_id","starts_at");--> statement-breakpoint
CREATE INDEX "service_slots_orqspace_start_idx" ON "service_slots" USING btree ("orqspace_id","starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "rental_bookings_customer_idempotency_uq" ON "rental_bookings" USING btree ("customer_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "rental_bookings_orqspace_status_idx" ON "rental_bookings" USING btree ("orqspace_id","status","start_at");--> statement-breakpoint
CREATE INDEX "rental_bookings_customer_idx" ON "rental_bookings" USING btree ("customer_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "rental_bookings_variant_period_idx" ON "rental_bookings" USING btree ("variant_id","start_at","end_at");--> statement-breakpoint
CREATE INDEX "rental_events_rental_idx" ON "rental_events" USING btree ("rental_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "rental_extension_requests_open_uq" ON "rental_extension_requests" USING btree ("rental_id") WHERE "rental_extension_requests"."status" = 'PENDING';--> statement-breakpoint
CREATE INDEX "rental_offerings_orqspace_idx" ON "rental_offerings" USING btree ("orqspace_id");