# Connected TEST email: real ten-minute proof

This CLI is an explicit operator tool. Nothing runs on import. The reviewed script
is `scripts/chat-connected-email-proof.mjs`; it does not call Resend directly or
send/reply through an email connector. `--prepare` writes three synthetic chat
messages through the deployed Preview API. `--work` calls that Preview's protected
maintenance endpoint every five seconds until the real ten-minute due times pass.
Those maintenance calls can produce exactly two TEST notifications.

## Completed real run

Run `mail-proof-456fba08-b0ac-4e79-b80d-2009070184e2` completed on
2026-12-03 UTC (04 December in Europe/Zurich) against TEST Preview `464lba42n`.
The operator kept the browsers closed for this real-clock proof.

| Check | Recorded result |
| --- | --- |
| Customer notification due | `2026-12-03T23:35:20.805Z` |
| Owner group due | `2026-12-03T23:35:22.521Z` |
| Worker completed | `2026-12-03T23:35:28.004Z` |
| Synthetic messages / sent jobs / provider emails | 3 / 3 / 2 |
| Real-clock maintenance polls | 100 |
| Queued before due / no early claim | Confirmed / confirmed |
| Two owner messages grouped | Confirmed; one shared provider ID |
| Repeated maintenance sends | 0 |
| Actual inbox delivery | Both notifications present in the approved inbox's INBOX |
| Actual Gmail reply | Sent and accepted by the real webhook |
| Reply appended to TEST chat | Exactly one customer `E-Mail` message, `m_000000000010`, sequence 10, 136 characters |
| Reply visible in owner chat | One `E-Mail` reply, Spanish, 1280 px, no horizontal overflow; screenshot visually reviewed |
| Final read-job cleanup | 1 already-read queued TEST job cancelled, 0 deleted, 0 email-provider requests |
| Final outbox counts | 0 queued / 0 processing / 0 unknown / 0 failed / 3 sent / 5 cancelled |
| Temporary worker | Exited |

The customer provider email was `01a23e43-43fe-7189-867d-451f92bb0079`;
the owner group provider email was `01a23e43-4a37-77f2-bf3c-9951dd38edd6`.
The inbox message IDs were `1a23e4347d5b1eed` (customer notification) and
`1a23e434d2a8df32` (owner group). The actual reply's sent-message ID was
`1a23e45a75c55f31`. These identifiers support review without exposing mail
contents, account addresses or the signed Reply-To capability.

Sanitized evidence is saved at
`outputs/chat-connected-test-2026-12-03/email-real-proof-results.json` in the
workspace, outside the worktree. The webhook readback establishes the single
stored reply; the visually reviewed screenshot
`qa/email-reply-owner-es-1280.png` confirms one visible `E-Mail` reply in the
Spanish owner chat at 1280 px without horizontal overflow. Incoming text retains
mail wrapping: normalized whitespace matches the sent body and the quoted
notification was removed. No byte-for-byte body equality is claimed. Final
cleanup cancelled only one already-read queued TEST job without deleting records
or contacting the email provider. The temporary worker exited. The permanent
ten-minute runner remains pending for a future production release.

## Scope and prerequisites

- Firebase project: `kraken-chat-test`, database `(default)`.
- Preview: `https://kpfm-chat-test-20261203.vercel.app`.
- Only the two existing, verified owner/customer TEST identities are accepted.
  The customer remains the approved Gmail alias and has no admin claim.
- Only the private `preview.env` and `test-users.json` in
  `/Users/Projects/.codex/private/kraken-chat-test-20261203` are accepted. Both must
  be regular files with mode 0600; the directory must have no group/other access.
- Each state/report file must be a new `mail-proof-*.json` in that private
  directory. It is saved with mode 0600. Never copy private files into the repo.
- The deployed Preview must already have the separately configured TEST mail
  keys, webhook and reply settings. The CLI rejects generic production provider
  variables and project/origin mismatches through the deployment preflight.
- Close every owner/customer browser tab before cleanup/preparation and keep
  them closed until the worker finishes. `--browsers-closed` records the operator's
  assertion; the CLI cannot detect tabs on another device.
- Keep the machine awake and start `--work` immediately after `--prepare`.
  The worker refuses a first start after the earliest due time and rejects clock
  jumps. No due date or clock is changed.

## Commands

Run from the reviewed worktree. These shell variables contain paths and scope,
never credentials or tokens. Choose new report/state filenames for a new run.

```sh
proof_script="$PWD/scripts/chat-connected-email-proof.mjs"
proof_common=(
  --env-file /Users/Projects/.codex/private/kraken-chat-test-20261203/preview.env
  --credentials-file /Users/Projects/.codex/private/kraken-chat-test-20261203/test-users.json
  --web-config-file /Users/Projects/Documents/Codex/2026-11-20/files-pasted-by-the-user-abre/outputs/chat-connected-test-2026-12-03/firebase-web-config.json
  --test-project kraken-chat-test
  --origin https://kpfm-chat-test-20261203.vercel.app
  --allow-test-recipients
)
proof_state=/Users/Projects/.codex/private/kraken-chat-test-20261203/mail-proof-unread-group.json
node --import tsx "$proof_script" --check "${proof_common[@]}" --state-file "$proof_state"
```

`--check` performs offline validation only: no login, database, maintenance or
mail request. If prior browser tests left already-read queued notifications,
review and explicitly run the separate cleanup command:

```sh
node --import tsx "$proof_script" --cancel-read-test-jobs "${proof_common[@]}" \
  --state-file /Users/Projects/.codex/private/kraken-chat-test-20261203/mail-proof-cleanup-read-jobs.json \
  --browsers-closed
```

Cleanup only reads queued jobs for the exact approved customer UID. The global
outbox is checked using aggregate status counts; another conversation's queued
job, any processing/unknown job, or more than 100 candidates stops cleanup.
Every candidate must be TEST, refer to a matching TEST message and have both its
sequence and message author count covered by the appropriate recipient's read
cursor/count. One transaction validates all candidates, preserves their existing
fields, marks them `cancelled` with reason `proof_setup_already_read`, and creates
one TEST audit entry per job. It never deletes jobs, advances read cursors, calls
maintenance or contacts the email provider. Unread/invalid jobs stop the command.

Then create the proof and run its worker:

```sh
node --import tsx "$proof_script" --prepare "${proof_common[@]}" \
  --state-file "$proof_state" --browsers-closed
node --import tsx "$proof_script" --work "${proof_common[@]}" \
  --state-file "$proof_state" --browsers-closed
```

Preparation requires zero queued/processing/unknown jobs. It enables only the
approved customer's email preference, then sends one owner-to-customer message
and two customer-to-owner messages. Every message contains `[TEST]` and a unique
run ID, uses a fixed idempotency key and no booking. The CLI records the three
exact job IDs and verifies `dueAt = createdAt + 600000` while all remain queued.
It never lists customer conversations or reads booking records. Firebase Admin
reads are limited to the two approved auth identities, exact alias conversation
and exact job/message documents; outbox-wide checks return counts only.

Preparation intentionally refuses to overwrite a state file. If interrupted,
inspect its private state before any new preparation. It may contain a partial
proof, and creating another proof blindly could add extra notifications. A worker
lock prevents two copies running on the same state. A stale lock after process
termination requires operator review before removal; do not remove an active lock.

## Evidence and limits

The worker stores real timestamps, each maintenance result, exact job statuses,
before/after aggregate counts and two provider IDs. It checks that the customer
job was never claimed before its own due time and that the owner group was never
claimed before its oldest unread job's due time. Newer owner messages join that
group, as specified by the service; their individual ages can be slightly below
ten minutes. The two owner jobs must share one provider ID, the customer job must
have another, all three jobs must finish as sent, and total maintenance sends must
be two. A final repeated maintenance call must send zero.

Unknown outcomes, cancellations, failures, unrelated pending jobs, unexpected
counts and early delivery fail closed. There is no clock override, direct send
fallback or automatic resend of an unknown outcome. The worker stops two minutes
after the latest original due time if completion has not been established.

Console output and state omit passwords, API keys, bearer/capture tokens, account
email addresses and signed reply addresses. Provider IDs and sanitized job
metadata are retained for review. State still contains TEST UIDs and stays private.

The worker establishes provider API acceptance. For the completed run above,
separate Gmail, webhook and visual checks also confirmed inbox delivery and
exactly one stored and visible reply from an actual email. The local worker only supports this TEST run.
A permanent ten-minute runner remains pending for a future production release;
the Vercel Hobby schedule is not evidence of one.

## Offline safety checks

```sh
node --import tsx --test tests/chat-connected-email-proof.test.mjs
```

These tests make no provider requests and create no chat messages. They validate
scope enforcement, early-send rejection, owner grouping, read-gated cleanup and
redacted failures. They do not establish real ten-minute delivery.
