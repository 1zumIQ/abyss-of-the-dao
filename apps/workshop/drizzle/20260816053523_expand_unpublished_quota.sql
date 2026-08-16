CREATE TABLE "workshop_unpublished_private_image_allocations" (
	"package_record_id" uuid NOT NULL,
	"private_object_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_unpublished_private_image_allocations_pk" PRIMARY KEY("package_record_id","private_object_id"),
	CONSTRAINT "workshop_unpublished_private_image_allocations_object_unique" UNIQUE("private_object_id")
);
--> statement-breakpoint
CREATE TABLE "workshop_unpublished_quota_allocations" (
	"package_record_id" uuid PRIMARY KEY NOT NULL,
	"work_item_id" uuid NOT NULL,
	"content_owner_profile_id" uuid,
	"content_bytes" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_unpublished_quota_allocations_work_item_unique" UNIQUE("work_item_id"),
	CONSTRAINT "workshop_unpublished_quota_allocations_package_work_item_unique" UNIQUE("package_record_id","work_item_id"),
	CONSTRAINT "workshop_unpublished_quota_allocations_content_bytes_range" CHECK ("workshop_unpublished_quota_allocations"."content_bytes" between 0 and 9007199254740991),
	CONSTRAINT "workshop_unpublished_quota_allocations_content_owner_shape" CHECK (("workshop_unpublished_quota_allocations"."content_owner_profile_id" is null) = ("workshop_unpublished_quota_allocations"."content_bytes" = 0)),
	CONSTRAINT "workshop_unpublished_quota_allocations_timestamp_order" CHECK ("workshop_unpublished_quota_allocations"."updated_at" >= "workshop_unpublished_quota_allocations"."created_at")
);
--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD COLUMN "unpublished_content_bytes" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD COLUMN "unpublished_private_blob_bytes" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_private_image_allocations" ADD CONSTRAINT "workshop_unpublished_private_image_allocations_quota_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_unpublished_quota_allocations"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_private_image_allocations" ADD CONSTRAINT "workshop_unpublished_private_image_allocations_object_fk" FOREIGN KEY ("package_record_id","private_object_id") REFERENCES "public"."workshop_private_image_objects"("package_record_id","private_object_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_quota_allocations" ADD CONSTRAINT "workshop_unpublished_quota_allocations_package_fk" FOREIGN KEY ("package_record_id") REFERENCES "public"."workshop_packages"("package_record_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_quota_allocations" ADD CONSTRAINT "workshop_unpublished_quota_allocations_workflow_fk" FOREIGN KEY ("package_record_id","work_item_id") REFERENCES "public"."workshop_package_version_workflows"("package_record_id","work_item_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_unpublished_quota_allocations" ADD CONSTRAINT "workshop_unpublished_quota_allocations_content_owner_fk" FOREIGN KEY ("content_owner_profile_id") REFERENCES "public"."workshop_publisher_profiles"("profile_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_unpublished_private_image_allocations_package_idx" ON "workshop_unpublished_private_image_allocations" USING btree ("package_record_id");--> statement-breakpoint
CREATE INDEX "workshop_unpublished_quota_allocations_owner_idx" ON "workshop_unpublished_quota_allocations" USING btree ("content_owner_profile_id");--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD CONSTRAINT "workshop_profile_usage_unpublished_content_bytes_range" CHECK ("workshop_profile_usage"."unpublished_content_bytes" between 0 and 9007199254740991);--> statement-breakpoint
ALTER TABLE "workshop_profile_usage" ADD CONSTRAINT "workshop_profile_usage_unpublished_private_blob_bytes_range" CHECK ("workshop_profile_usage"."unpublished_private_blob_bytes" between 0 and 9007199254740991);