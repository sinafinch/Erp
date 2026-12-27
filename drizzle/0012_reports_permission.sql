INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'reports.view' FROM "roles" WHERE "key" = 'admin' ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'reports.view' FROM "roles" WHERE "key" = 'manager' ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "role_permissions" ("role_id", "permission") SELECT "id", 'reports.view' FROM "roles" WHERE "key" = 'operator' ON CONFLICT DO NOTHING;
