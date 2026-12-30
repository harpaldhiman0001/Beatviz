# BeatViz v2 migration and cutover

This branch replaces the live Apps Script calls in the static frontend with Supabase. It does **not** switch the production site until reviewed and merged.

## Implemented and verified

- Single Supabase Auth client; email/password, Google OAuth, verification, resend and recovery page use Auth directly.
- Tables: `bv_profiles`, `bv_entitlements`, `bv_projects`, `bv_payment_orders`, `bv_transactions`, `bv_email_events`.
- Database-generated seven-day trial begins when email is verified. Razorpay purchase extends paid time by 30 days without resetting an existing paid period.
- Project snapshots use indexed metadata with immutable original media stored in the private `beatviz-media` bucket. Save, reopen, rename, duplicate, delete and save-as-copy; autosave every 20 seconds after first explicit save, while idle and visible. Optimistic revisions protect concurrent editing. Unchanged File objects reuse their prior upload path during the session.
- Local self-contained .beatviz export/import remains available. The preview renderer, timeline and existing editing tools are preserved.
- Payment edge function verifies Supabase user JWT (or Razorpay webhook HMAC), server-owned order, callback signature, captured payment, paid order, amount and currency. Fulfillment is atomic and duplicate-safe. No live transaction was created in testing.
- Receipt/expiry/campaign queue is in Supabase. The owner authorized Resend and the mail worker is deployed. Delivery still requires Resend credentials, a verified sender and a schedule; no email has been sent by the new worker. Marketing is opt-in. Receipt emails are not tax invoices; owner must confirm GST invoice details and commercial/legal copy before cutover.
- Anonymous promo-demo use remains a local browser counter; signed-in paid status is checked through Supabase. That guest limit and client-rendered video export restrictions are UI controls, not tamper-proof server-side quotas.

## Owner configuration required before launch

1. **Configured:** Supabase [Auth URL Configuration](https://supabase.com/dashboard/project/ydzvhfyadcnzcckcweku/auth/url-configuration) now uses `https://beatviz.in` and the auth, verify and reset redirect URLs. Add exact preview URLs when testing.
2. **Configured:** Google is enabled in [Auth Providers](https://supabase.com/dashboard/project/ydzvhfyadcnzcckcweku/auth/providers). The existing BeatViz Google OAuth client retains its original callback and enabled secret; the new callback and a separate second secret were added, with the second secret stored privately in Supabase. Email signup and confirmation are enabled. Configure production SMTP; default Supabase mail limits are not suitable for a business rollout. Verify actual Google login in the staging frontend before cutover.
3. **Transferred:** Existing live Razorpay key ID and secret are stored in [Edge Function Secrets](https://supabase.com/dashboard/project/ydzvhfyadcnzcckcweku/functions/secrets). They are not in this repository. **Enabled:** a separate `RAZORPAY_WEBHOOK_SECRET` is stored in Supabase, and Razorpay has an enabled signed webhook with `payment.captured` / `order.paid` at `https://ydzvhfyadcnzcckcweku.supabase.co/functions/v1/beatviz-payments`. Use a separate staging Supabase environment and test-mode Razorpay credentials to exercise the payment flow before promoting the frontend. Never create live charges for smoke testing. No automatic renewal is configured; it is a one-time 30-day pass. The live account key ID was matched against the existing integration; no actual customer payment was initiated. The live webhook was shown as enabled in the Razorpay dashboard, but real end-to-end checkout and webhook delivery remain untested.
4. The Resend worker is deployed but not scheduled. Configure `RESEND_API_KEY`, verified sender `BEATVIZ_EMAIL_FROM`, and strong `BEATVIZ_EMAIL_WORKER_SECRET`, then schedule the worker. Complete unsubscribe/consent and sender-domain checks before promotional sends. Review tax invoice requirements with the business; the payment receipt is not represented as a GST invoice.
5. Check Storage object-size and total quota. Current standard upload flow is per-file; very large videos may need resumable uploads and/or a larger storage plan. This branch does not change plan or billing. Temporary files from uncertain network failures may remain until the project is deleted; do not delete storage objects referenced by live projects.

## Old data migration — initial snapshot staged and verified

The Google Sheets and Drive sources are preserved unchanged. The private migration archive in the new Supabase database contains 60 legacy accounts, 60 subscription histories, 3 historical paid transactions, 5 saved project JSON documents, and launch-email tracking for 56 previous recipients. The original trial and paid entitlement dates, receipt references and prices are preserved. There was one active paid account at the snapshot. No password hashes or legacy session/verification tokens were copied.

- Returning users create a Supabase login using the same email and verify it. The database automatically claims their old account, entitlements, receipts, and project records only on verified-email match. Google users may use Google with the same email after the provider is configured. Old passwords cannot be reused as credentials without setting them through new Auth.
- The old Drive files stored project metadata rather than original audio, video or images. The original JSON is retained securely. Imported projects open the reattachment flow; six media slots across the five projects need original files. After reattachment, save to cloud to store the originals and resume autosaving.
- Private archive access is denied to browser roles. The claim transaction is tested with a synthetic rolled-back fixture. Real user records appear in the public app tables only as each returning user verifies their email.
- Before production cutover, freeze old writes briefly, compare the current legacy sources against the staging snapshot, sync any changes, confirm a backup, and test live-site behavior. Keep old data read-only for rollback.

## Tests

- `node --test tests/cloud-projects.test.cjs`: mock client workflow, checks file identity/media reuse, restoration, duplication, deletion, stale revisions, legacy project reattachment and upgrading the original record.
- `tests/database.sql`: run in a development Supabase project as admin; transactional fixture rollback verifies the trial trigger, payment idempotence, isolation across two authenticated accounts and restricted billing writes.
- `tests/legacy-claim.sql`: rolled-back fixture verifies secure verified-email claim, historical receipts, trial/paid dates, project and campaign state, and private archive permissions.
- JavaScript syntax checks on scripts extracted from changed pages. A real browser smoke test remains required; the local Chromium installation was unavailable.
- Security/performance Advisor rechecked: no warning/error findings; information-only notices are expected (default-deny private tables and newly created unused indexes). Both Edge Functions show ACTIVE.
- Perform actual end-to-end user signup, email confirmation, OAuth, password recovery, media upload and download, project cross-device reopen, failure/retry, and Razorpay test checkout in staging before merging.
