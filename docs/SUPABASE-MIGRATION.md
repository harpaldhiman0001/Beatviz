# BeatViz v2 migration and cutover

This branch replaces the live Apps Script calls in the static frontend with Supabase. It does **not** switch the production site until reviewed and merged.

## Implemented and verified

- Single Supabase Auth client; email/password, Google OAuth, verification, resend and recovery page use Auth directly.
- Tables: `bv_profiles`, `bv_entitlements`, `bv_projects`, `bv_payment_orders`, `bv_transactions`, `bv_email_events`.
- Database-generated seven-day trial begins when email is verified. Razorpay purchase extends paid time by 30 days without resetting an existing paid period.
- Project snapshots use indexed metadata with immutable original media stored in the private `beatviz-media` bucket. Save, reopen, rename, duplicate, delete and save-as-copy; autosave every 20 seconds after first explicit save, while idle and visible. Optimistic revisions protect concurrent editing. Unchanged File objects reuse their prior upload path during the session.
- Local self-contained .beatviz export/import remains available. The preview renderer, timeline and existing editing tools are preserved.
- Payment edge function verifies Supabase user JWT (or Razorpay webhook HMAC), server-owned order, callback signature, captured payment, paid order, amount and currency. Fulfillment is atomic and duplicate-safe. No live transaction was created in testing.
- Receipt/expiry/campaign queue is in Supabase. The optional mail worker needs explicit owner authorization, a configured email delivery provider and a schedule before deployment or use. Marketing is opt-in. Receipt emails are not tax invoices; owner must confirm GST invoice details and commercial/legal copy before cutover.
- Anonymous promo-demo use remains a local browser counter; signed-in paid status is checked through Supabase. That guest limit and client-rendered video export restrictions are UI controls, not tamper-proof server-side quotas.

## Owner configuration required before launch

1. In [Auth URL Configuration](https://supabase.com/dashboard/project/ydzvhfyadcnzcckcweku/auth/url-configuration), set Site URL to `https://beatviz.in`. Allow `https://beatviz.in/auth.html?google=1`, `https://beatviz.in/verify.html`, `https://beatviz.in/reset.html`. Add exact preview URLs when testing.
2. In [Auth Providers](https://supabase.com/dashboard/project/ydzvhfyadcnzcckcweku/auth/providers), enable Google and configure the Google OAuth client for the new Supabase project; add the callback URI supplied by Supabase to the Google Cloud OAuth client. Verify email confirmations are enabled. Configure a production SMTP sender; default Supabase email delivery is not suitable for a business rollout.
3. In [Edge Function Secrets](https://supabase.com/dashboard/project/ydzvhfyadcnzcckcweku/functions/secrets), set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`. Use test-mode keys first. Do not put them in HTML, GitHub, or chat. Configure Razorpay capture and signed `payment.captured` / `order.paid` webhooks for the new function URL `https://ydzvhfyadcnzcckcweku.supabase.co/functions/v1/beatviz-payments`. Verify test payments, retries and webhook handling before using live credentials. No automatic renewal is configured; it is a one-time 30-day pass.
4. If the business authorizes Resend to process customer email addresses and relevant receipt/account email content, configure `RESEND_API_KEY`, verified sender `BEATVIZ_EMAIL_FROM`, and a strong `BEATVIZ_EMAIL_WORKER_SECRET`. Deploy and schedule the optional worker only after approval. The queue exists even if the worker is disabled. Set up unsubscribe/consent handling before marketing sends.
5. Check the project's Storage object-size and total quota. Current standard upload flow is per-file; very large videos may need resumable uploads and/or a larger storage plan. This branch does not change plan or billing. Temporary files from uncertain network failures may remain until the project is deleted; do not delete storage objects referenced by live projects.

## One-time old data migration (not yet performed)

The previously configured Supabase project reference differs from this new project. Preserve the old project and Google sources until the cutover has been verified. Obtain read-only exports of Users (ID, Name, Email, CreatedAt, EmailVerified, AuthProvider, SupabaseUserID; **exclude PasswordHash, Token, TokenExpiry, VerifyToken and reset credentials**), Subscriptions (UserID, dates, paid status, Razorpay reference, email campaign tracking), Transactions (invoice/payment/order IDs, amounts and timestamps), and Drive project metadata/JSON plus original media if it exists.

- Normalize verified emails and map the old user ID to a new Supabase Auth UUID. Do not copy unsalted/password hashes or old app tokens. Existing users must use a real Supabase password invitation/reset or reauthenticate with their Google account in the new project.
- Preserve original trial and active paid expiry dates; never grant an extra trial just because of migration. Reconcile transactions by unique Razorpay payment and order IDs, and preserve historic invoice references and amounts. Import historical campaign-send records to avoid sending a duplicate campaign.
- Validate actual Drive JSON format before importing. The old backend may only have stored editable state, not original media; do not invent missing media. Preserve the JSON and offer reattachment/local .beatviz import for projects without originals.
- Record counts and validate the mapping on a sample; compare paid entitlements to the source and make sure every imported project is accessible only to its owner. Freeze old writes briefly, sync the remaining changes, verify a backup, and only then merge/deploy. Keep old data read-only for rollback.

## Tests

- `node --test tests/cloud-projects.test.cjs`: mock client workflow, checks file identity/media reuse, restoration, duplication, deletion and stale revisions.
- `tests/database.sql`: run in a development Supabase project as admin; transactional fixture rollback verifies the trial trigger, payment idempotence, isolation across two authenticated accounts and restricted billing writes.
- JavaScript syntax checks on scripts extracted from changed pages. A real browser smoke test remains required; the local Chromium installation was unavailable.
- Perform actual end-to-end user signup, email confirmation, OAuth, password recovery, media upload and download, project cross-device reopen, failure/retry, and Razorpay test checkout in staging before merging.
