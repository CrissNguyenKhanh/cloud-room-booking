# Gate 3 — Local final review and runtime acceptance

Status at source checkpoint: local review performed, hosted runtime acceptance pending. Owner Hiền. Review applies to Commerce internal development.

## Review

- The report derives cash from independent Payment and Refund aggregations in one PostgreSQL statement. Booking cohort, completed service fees and comparison are separate scopes.
- Pricing snapshot amounts are normalized to integer text after aggregation so valid numeric values with trailing zero scale survive BigInt serialization. Signed net and percentage calculations avoid Number.
- The controller tests reject unauthorized and invalid requests before reading. The frontend refuses malformed response amounts, retains only the latest request, and exports the visible payload.
- Backend Windows Node 24.14.1 / npm 11.11.0 syntax and tests passed (179 pass, 5 existing opt-in skips locally). Frontend production build passed. Dashboard is a lazy chunk. The Vite main-bundle size notice existed at baseline.
- No historical migration changed or new migration introduced. Namespace alignment and real MANAGER provisioning remain Platform integration items.

PostgreSQL 17, browser screenshots, 99-case regression, frontend regression totals, Git SHA verification and artifact digest will be recorded from the completed run.
