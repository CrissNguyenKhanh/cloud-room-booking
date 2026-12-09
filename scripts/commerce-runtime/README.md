# Historical pre-Operations verification

This directory and `.github/workflows/commerce-runtime-verification.yml` came from Hiền's source branch. The workflow is limited to `test/commerce-runtime-verification`, pins an older FE SHA, and contains pre-Operations migration indexes and synthetic legacy-role fixtures. It is not the acceptance runner for the merged `integration/hien-commerce` branch.

Do not spoof GitHub runner environment variables to run it locally. Its prior reports/specs do not certify the merged application. Keep these files as source history/reference rather than silently treating their assertions as current evidence.

Use `../commerce-integration/local-qa.mjs`, `postgres-harnesses.mjs`, `api-qa.mjs`, and `baseline-qa.mjs` for isolated local integration QA. See `../../docs/HIEN-INTEGRATION-HANDOVER.md` and `HIEN-RELEASE-RUNBOOK.md` for actual results and release gates.

Migration references in this historical runner follow the old sequence. Current mapping is 006_hotel_services→009, 007_service_orders→010, 008_service_order_management→011, 009_service_catalog_administration→012, 010_memberships→013, 011_loyalty_points→014, 012_refunds→015, 013_invoices→016, 014_vouchers_promotions→017. Booking 001–008 belong to the deployed baseline and remain unchanged.
