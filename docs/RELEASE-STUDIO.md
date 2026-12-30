# BeatViz Release Studio

A dashboard for independent artists, with existing ₹199 / 30-day Creator pass and original video editor preserved.

## Features

- `studio.html`: responsive workspace with overview, release organizer, video templates, artwork maker, marketing kit, and brand kit. Successful sign-in now opens Studio; the original editor remains available from every relevant entry point.
- Release kits save title, artist, language, mood, date/status, optional link, credits, private notes, ten-task release checklist, artwork settings, and edited copy in Supabase. The list shows up to 100 most recently updated kits. Recent video projects have direct open links. Optimistic revisions prevent stale edits overwriting a newer save.
- Artwork maker has six original typographic styles, optional user-supplied cover images, editable type and colors, four PNG output sizes (1280×720, 1080×1080, 1080×1350, 1080×1920). Cover photographs are compressed locally to at most 1600 px on the longest side and 2 MiB before cloud save; the original-resolution image stays with the user. The private artwork bucket is scoped to each user's folder. Final PNGs download locally.
- Marketing kit builds editable titles, descriptions, hashtags, Instagram captions, story text, five short-video ideas and a promotional calendar from the supplied song details. Hindi/Punjabi captions are provided through templates. **Not** live search-volume research, AI transcription, automatic posting, guaranteed reach or SEO ranking.
- Brand kit stores artist name, social handle, tagline, preferred artwork style and colors. Reusable on new releases. Changes explicitly save to cloud.
- Eight video templates populate actual scene/motion/lyric-style/color presets in the original editor; aspect ratios obey existing Creator access. Import and export user-provided LRC/SRT timed lyrics; browser microphone transcription language now selectable for English, Hindi and Punjabi. Recognition quality and availability vary; it is not automatic transcription of uploaded music.
- PNG and marketing copy/download tools are available during the existing trial or active Creator pass; metadata editing and project recovery remain available to verified accounts after expiry. Client-side export controls are UX gating, not tamper-proof DRM. No new price or automatic renewal. No new paid AI API or external publishing service.
- Video export uses native MP4 if the paid user's browser supports it. WebM remains available where appropriate. Unsupported MP4 no longer silently opens a third-party converter; no guaranteed MP4 conversion across all devices. The original browser-based editor and hardware-dependent rendering remain unchanged.
- Public landing page highlights real features and removes unsupported customer counts/usage claims, rather than advertising a fictitious ₹10,000 savings guarantee.

## Database and rollout

Migration `20261230055119_beatviz_release_studio.sql` is additive and applied to the configured Supabase project. It creates `bv_release_kits`, `bv_brand_kits`, and private bucket `beatviz-release-art`. Existing auth, billing, video projects, prior data and Razorpay credentials/webhook are unchanged. No new subscription plan or billing settings were changed. Storage consumes the owner's existing Supabase allowance; monitor usage.

## Validation and limitations

- `node --test tests/*.test.cjs` tests original cloud projects, Unicode LRC/SRT, localized marketing drafts, safe defaults, simulated Studio UI flows, optimistic cloud revisions, and PNG dimensions. The Studio test uses optional native canvas if installed; otherwise it uses a mock canvas and asserts requested dimensions. Real browser/media testing is still required.
- `tests/release-studio.sql` verified with rolled-back synthetic authenticated users: account ownership, inaccessible foreign release/brand data, revision enforcement and invalid foreign cover path rejection.
- JavaScript syntax and static IDs checked. A local headless browser executable is unavailable; browser/device smoke test remains a deployment check. Production SMTP/Resend and real payment checkout remain separate release checks from the previous upgrade.
