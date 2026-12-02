ALTER TABLE "delivery_tasks" ADD COLUMN "standby_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "service_bookings" ADD COLUMN "assigned_staff_name" varchar(150);--> statement-breakpoint
ALTER TABLE "service_bookings" ADD COLUMN "assigned_staff_phone" varchar(20);--> statement-breakpoint
ALTER TABLE "service_bookings" ADD COLUMN "staff_assigned_at" timestamp with time zone;