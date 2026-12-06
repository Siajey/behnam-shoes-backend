ALTER TABLE "shoe_product_details" RENAME COLUMN "material" TO "upper_material";--> statement-breakpoint
ALTER TABLE "shoe_product_details" ADD COLUMN "sole_material" varchar(100);--> statement-breakpoint
ALTER TABLE "shoe_product_details" ADD COLUMN "usage" varchar(100);--> statement-breakpoint
ALTER TABLE "shoe_product_details" ADD COLUMN "country_of_origin" varchar(60);--> statement-breakpoint
ALTER TABLE "shoe_product_details" ADD COLUMN "closure_type" varchar(60);--> statement-breakpoint
ALTER TABLE "shoe_product_details" ADD COLUMN "weight_grams" integer;--> statement-breakpoint
ALTER TABLE "shoe_product_details" ADD CONSTRAINT "shoe_weight_range" CHECK ("shoe_product_details"."weight_grams" is null or "shoe_product_details"."weight_grams" between 1 and 10000);