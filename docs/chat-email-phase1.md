# Chat email bridge · phase 1 · isolated TEST

This implementation intentionally has no live email transport. Production booking
emails, Outlook, DNS and Resend are unchanged. The source is disabled for live
use; local TEST requires a `demo-kraken-chat*` project and a loopback Firestore
emulator. `createChatTestEmailSink` only accepts an explicit list of `.test`
addresses and stores rendered mail in memory. It cannot call a mail provider.

## Durable delivery flow

- The chat append transaction creates one deterministic document in
  `kraken_chat_email_jobs`. System/history messages do not create notifications.
- The local worker runs `runDue()`. An admin message is eligible after ten minutes,
  only while unread and when customer email notifications are enabled. Several
  eligible admin messages in one conversation can share a notification.
- Customer messages wait in a coalescing owner digest. All pending conversations
  are grouped; an atomic owner control prevents attempts more than once per ten
  minutes. Messages already read by an admin are omitted.
- Claims, durable IDs and the same transport idempotency key prevent duplicate
  delivery by concurrent workers or safe retries. Definite non-delivery can retry
  up to three attempts. Unknown outcomes and interrupted in-flight claims are
  **never blindly resent**; they require operator reconciliation.
- A read/preferences change made after a due job has already been claimed can
  race with sending. The decisive unread/preference check occurs atomically at
  claim time. Notification scheduling is not a hard real-time guarantee.

`docs/chat-firestore-indexes.json` contains the two queue composite indexes. The
conversation `updatedAt` and message `sequence` reads use normal single-field
indexes. Private email outbox/control/routes must remain unreadable to browsers.
No index or rule was deployed to production by this change.

## Reply flow

The notification includes a signed, expiring `Reply-To` route. The local part is
at most 64 characters; only a hash appears there, never a UID or booking reference.
The server-only route document identifies the conversation.

`receive(rawBuffer, svixHeaders)` verifies the original bytes with the existing
Svix verifier before inspecting an `email.received` event. The webhook contains
metadata only; a server-injected `fetchReceived(emailId)` retrieves the content.
It checks the recipient's signature/expiry, current verified Firebase identity,
stored owner and sender match, and an explicit trusted sender-authentication
attestation. A header named `From` alone is insufficient. Without the attestation
dependency, receiving fails closed.

The body becomes plain text, is limited to 2,000 characters and enters the shared
chat send path as `E-Mail`, using the provider email ID as the idempotency key.
This reuses chat authorization and the 20-messages-per-minute limit. Auto-replies,
mailing-list responses and Kraken-notification loops are ignored. Attachments
are not imported in phase 1. The server preserves the conversation's language.

## Local verification

Run `node --import tsx --test tests/chat-email.test.ts`. The tests cover the exact
ten-minute boundary with a virtual clock, read/preference cancellation, grouping,
concurrent claims, retries and uncertain outcomes, TEST/live separation, valid
and forged Svix messages, expired/tampered reply routes, sender/identity checks,
loops, six languages and escaped markup. No email leaves the process.

The local integration server exposes an in-memory mailbox and signed synthetic
reply flow. These are fixtures, not proof of delivery to an external inbox.

## Required before a separately approved connected TEST environment

1. A distinct TEST Firebase/Auth/database and provider workspace or restricted
   test recipients; no production contacts or credentials.
2. An isolated receiving domain (Resend's test receiving domain or a dedicated
   subdomain). Preserve the primary Outlook MX records. Subscribe a TEST webhook
   to `email.received`, and store its own signing and reply secrets on the server.
3. A receiving API credential and a provider-verified sender authentication
   strategy. Do not trust arbitrary user-supplied `Authentication-Results` headers.
4. An explicitly reviewed connected transport with recipient allowlist and
   suppression handling. Replacing the local sink requires a separate change.
5. A durable scheduled runner for delayed jobs. The current daily booking cron
   cannot meet a ten-minute chat reminder. The local fixture advances the clock;
   it does not configure an external scheduler.
6. Deploy indexes/rules to the intended TEST database, then verify two real TEST
   inboxes and authenticated email reply end to end before claiming external
   delivery or publishing.

Official provider references:

- <https://resend.com/docs/receive-emails>
- <https://resend.com/docs/api-reference/emails/retrieve-received-email>
- <https://resend.com/docs/dashboard/webhooks/introduction>
