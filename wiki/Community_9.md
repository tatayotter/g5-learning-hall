# Community 9

> 88 nodes

## Key Concepts

- **20260806230001_initial_schema_baseline_a_tables.sql** (80 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **public.parent_link_requests** (13 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **public.trades** (10 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **public.user_identity_map** (10 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **public.analytics_events** (9 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **public.draft_questions** (9 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **public.request_parent_link()** (8 connections) — `supabase/migrations/20260911100000_parent_link_gate_and_instrumentation.sql`
- **public.request_parent_link()** (8 connections) — `supabase/migrations/20260911110000_fix_parent_link_analytics_insert.sql`
- **public.live_battles** (7 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **public.pending_parent_reassignments** (5 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **20260911100000_parent_link_gate_and_instrumentation.sql** (5 connections) — `supabase/migrations/20260911100000_parent_link_gate_and_instrumentation.sql`
- **public.create_unclaimed_child_account()** (5 connections) — `supabase/migrations/20261002170000_raise_child_signup_ip_limit.sql`
- **public.trade_items** (4 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **children** (4 connections)
- **parents** (3 connections)
- **public.child_login_failures** (3 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **public.child_signup_rate_limit** (3 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **public.draft_summaries** (3 connections) — `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- **public.am_i_linked()** (3 connections) — `supabase/migrations/20260806230002_initial_schema_baseline_c_functions.sql`
- **public.preview_parent_link()** (3 connections) — `supabase/migrations/20260806230002_initial_schema_baseline_c_functions.sql`
- **public.enforce_pvp_requires_linked_parent()** (3 connections) — `supabase/migrations/20260911100000_parent_link_gate_and_instrumentation.sql`
- **public.my_pending_link_request()** (3 connections) — `supabase/migrations/20260911100000_parent_link_gate_and_instrumentation.sql`
- **trg_pvp_requires_linked_parent** (3 connections) — `supabase/migrations/20260911100000_parent_link_gate_and_instrumentation.sql`
- **trg_live_battles_lock_mode** (3 connections) — `supabase/migrations/20261212060000_battle_modes.sql`
- **pg_temp.login_as()** (3 connections) — `supabase/tests/database/generalize_family_accounts.test.sql`
- *... and 63 more nodes in this community*

## Relationships

- [Community 3](Community_3.md) (31 shared connections)
- [Community 69](Community_69.md) (5 shared connections)
- [Community 29](Community_29.md) (5 shared connections)
- [Community 66](Community_66.md) (4 shared connections)
- [Community 94](Community_94.md) (3 shared connections)
- [Community 115](Community_115.md) (3 shared connections)
- [Community 27](Community_27.md) (3 shared connections)
- [Community 83](Community_83.md) (2 shared connections)
- [Community 48](Community_48.md) (2 shared connections)
- [Community 86](Community_86.md) (2 shared connections)
- [Community 52](Community_52.md) (2 shared connections)
- [Community 38](Community_38.md) (1 shared connections)

## Source Files

- `supabase/migrations/20260806230001_initial_schema_baseline_a_tables.sql`
- `supabase/migrations/20260806230002_initial_schema_baseline_c_functions.sql`
- `supabase/migrations/20260813000000_fix_grade_boss_question_rls_break.sql`
- `supabase/migrations/20260905170002_verify_child_login_return_profile.sql`
- `supabase/migrations/20260911100000_parent_link_gate_and_instrumentation.sql`
- `supabase/migrations/20260911110000_fix_parent_link_analytics_insert.sql`
- `supabase/migrations/20260914060000_fix_respond_to_trade_race.sql`
- `supabase/migrations/20261002170000_raise_child_signup_ip_limit.sql`
- `supabase/migrations/20261212060000_battle_modes.sql`
- `supabase/tests/database/generalize_family_accounts.test.sql`

## Audit Trail

- EXTRACTED: 193 (100%)
- INFERRED: 0 (0%)
- AMBIGUOUS: 0 (0%)

---

*Part of the graphify knowledge wiki. See [index](index.md) to navigate.*