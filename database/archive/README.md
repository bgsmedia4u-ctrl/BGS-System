# Archived Multi-Tenant Blueprints (v5–v8)

These four migration files were draft multi-tenant / transportation schema expansions (`v5` through `v8`) and were never activated as the application's primary runtime schema:

- `202503010000_v5_foundation_multi_tenant.sql`
- `202503020000_v6_student_management.sql`
- `202503030000_v7_academic_system.sql`
- `202503040000_v8_transportation.sql`

The active production database schema uses `database/master_schema.sql` plus the active incremental migrations under `database/migrations/`. Do not apply files from this folder onto the active database without first reconciling table/column names (specifically `v5` `students` vs active flat `students` and `student_enrollments`).
