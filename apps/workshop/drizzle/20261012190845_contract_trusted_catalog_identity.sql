CREATE TRIGGER workshop_trusted_catalog_changed
AFTER INSERT OR UPDATE OF package_record_id, type, slug, publisher_id, first_published_at, deleted_at OR DELETE OR TRUNCATE
ON public.workshop_packages
FOR EACH STATEMENT EXECUTE FUNCTION public.workshop_advance_trusted_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER workshop_trusted_catalog_changed
AFTER INSERT OR UPDATE OF release_id, package_record_id, version, artifact_object_id, published_at, yanked_at OR DELETE OR TRUNCATE
ON public.workshop_package_releases
FOR EACH STATEMENT EXECUTE FUNCTION public.workshop_advance_trusted_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER workshop_trusted_catalog_changed
AFTER INSERT OR UPDATE OF release_id, package_record_id, relation_kind, target_kind, target_id, target_package_record_id, version_range OR DELETE OR TRUNCATE
ON public.workshop_package_release_relations
FOR EACH STATEMENT EXECUTE FUNCTION public.workshop_advance_trusted_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER workshop_trusted_catalog_changed
AFTER INSERT OR UPDATE OF release_id, package_record_id, entry_id, kind, default_enabled, order_group, ordinal OR DELETE OR TRUNCATE
ON public.workshop_package_release_entries
FOR EACH STATEMENT EXECUTE FUNCTION public.workshop_advance_trusted_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER workshop_trusted_catalog_changed
AFTER INSERT OR UPDATE OF release_id, package_record_id, asset_id, object_id OR DELETE OR TRUNCATE
ON public.workshop_package_release_assets
FOR EACH STATEMENT EXECUTE FUNCTION public.workshop_advance_trusted_catalog_revision();
--> statement-breakpoint
CREATE TRIGGER workshop_trusted_catalog_changed
AFTER INSERT OR UPDATE OF object_id, sha256, blob_id OR DELETE OR TRUNCATE
ON public.workshop_release_publication_objects
FOR EACH STATEMENT EXECUTE FUNCTION public.workshop_advance_trusted_catalog_revision();
