import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { CHAT_EMAIL_DELAY_MS, CHAT_MAIL_JOBS, ChatEmailError, chatEmailPlainText, createChatEmailService, createChatReplyAddress, createChatTestEmailSink, notificationJobForMessage, type ChatEmailJob, type ChatEmailMessage, type ChatEmailStore, type ChatEmailTransaction } from '../server/chat-email.ts';
import { renderChatEmail } from '../server/chat-email-content.ts';

const CONVERSATIONS = 'kraken_chat_conversations', PRIVATE = 'kraken_chat_private';
class TestStore implements ChatEmailStore {
  rows = new Map<string, any>();
  private tail = Promise.resolve();
  set(c: string, id: string, value: any) { this.rows.set(`${c}/${id}`, structuredClone(value)); }
  async get(c: string, id: string) { return structuredClone(this.rows.get(`${c}/${id}`) || null); }
  async due(now: number, limit: number) { return [...this.rows.entries()].filter(([key, row]) => key.startsWith(CHAT_MAIL_JOBS + '/') && row.status === 'queued' && row.dueAt <= now).map(([, row]) => structuredClone(row)).sort((a, b) => a.dueAt - b.dueAt).slice(0, limit); }
  async pendingOwner(limit: number) { return [...this.rows.entries()].filter(([key, row]) => key.startsWith(CHAT_MAIL_JOBS + '/') && row.status === 'queued' && row.audience === 'owner').map(([, row]) => structuredClone(row)).sort((a, b) => a.dueAt - b.dueAt).slice(0, limit); }
  async transact<T>(work: (tx: ChatEmailTransaction) => Promise<T>): Promise<T> {
    let unlock!: () => void; const previous = this.tail; this.tail = new Promise<void>(resolve => { unlock = resolve; }); await previous;
    const pending: any[] = [];
    try {
      const result = await work({ get: (c, id) => this.get(c, id), set: (c, id, value) => { pending.push([c, id, structuredClone(value)]); } });
      for (const [c, id, value] of pending) this.set(c, id, value);
      return result;
    } finally { unlock(); }
  }
}
function fixture() {
  let now = Date.parse('2026-12-03T12:00:00Z');
  const store = new TestStore(), sink = createChatTestEmailSink(['owner@example.test', 'alice@example.test', 'bob@example.test']);
  const opts = { store, sink, ownerEmail: 'owner@example.test', ownerLocale: 'es' as const, origin: 'http://127.0.0.1:3000', replyDomain: 'reply.kraken.test', replySecret: 'test-reply-secret-at-least-thirty-two-bytes', clock: () => now };
  function customer(uid = 'alice', locale = 'es') {
    store.set(CONVERSATIONS, uid, { id: uid, ownerUid: uid, name: uid, locale, lastSequence: 0, customerReadSequence: 0, adminReadSequence: 0, isTest: true, emailNotifications: true });
    store.set(PRIVATE, uid, { ownerUid: uid, email: `${uid}@example.test`, name: uid, isTest: true });
  }
  function append(author: 'admin' | 'customer' | 'system', uid = 'alice', text = 'A message', sequence?: number): ChatEmailMessage {
    const key = `${CONVERSATIONS}/${uid}`, conversation = store.rows.get(key), n = sequence ?? conversation.lastSequence + 1;
    const message: ChatEmailMessage = { id: `msg-${uid}-${n}`, conversationId: uid, ownerUid: uid, author, text, bookingId: null, createdAt: new Date(now).toISOString(), sequence: n, channel: 'Web', locale: conversation.locale };
    store.set(CONVERSATIONS, uid, { ...conversation, lastSequence: n });
    store.set(`${CONVERSATIONS}/${uid}/messages`, message.id, message);
    const job = notificationJobForMessage(message); if (job) store.set(CHAT_MAIL_JOBS, job.id, job);
    return message;
  }
  customer(); customer('bob', 'de');
  return { store, sink, opts, service: createChatEmailService(opts), append, customer, clock: () => now, advance(ms: number) { now += ms; } };
}
function signedEvent(event: any, secret: string) {
  const raw = Buffer.from(JSON.stringify(event)), timestamp = String(Math.floor(Date.now() / 1000)), id = `msg_${crypto.randomUUID()}`;
  const signature = crypto.createHmac('sha256', Buffer.from(secret.slice(6), 'base64')).update(`${id}.${timestamp}.${raw.toString('utf8')}`).digest('base64');
  return { raw, headers: { 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': `v1,${signature}` } };
}
const webhookSecret = 'whsec_' + Buffer.from('isolated-test-webhook-secret').toString('base64');
async function inboundFixture() {
  const f = fixture(); f.append('admin', 'alice', 'Can you confirm the date?'); f.advance(CHAT_EMAIL_DELAY_MS); await f.service.runDue();
  const recipient = f.sink.messages[0].replyTo!, emailId = '8cf9395b-36ac-40b3-b48d-f336aee57917', calls: any[] = [], seen = new Map<string, any>();
  let authenticated = true, verified = true;
  const fetched: any = { id: emailId, from: 'Alice <alice@example.test>', to: [recipient], text: 'Sí, gracias.\n\n> Previous email', headers: { 'auto-submitted': 'no' } };
  const service = createChatEmailService({ ...f.opts, webhookSecret,
    fetchReceived: async id => { assert.equal(id, emailId); return fetched; },
    identity: async uid => ({ uid, email: `${uid}@example.test`, emailVerified: verified, disabled: false }),
    verifyInboundSender: async () => authenticated,
    appendInbound: async (actor, key, input, internal) => { if (seen.has(key)) return seen.get(key); const result = { id: `received-${seen.size + 1}` }; calls.push({ actor, key, input, internal }); seen.set(key, result); return result; },
  });
  const event = { type: 'email.received', data: { email_id: emailId, from: 'alice@example.test', to: [recipient] } };
  return { ...f, service, recipient, emailId, event, fetched, calls, setAuthenticated(value: boolean) { authenticated = value; }, setVerified(value: boolean) { verified = value; }, async receive(value = event) { const signed = signedEvent(value, webhookSecret); return service.receive(signed.raw, signed.headers); } };
}

test('chat email TEST transport cannot accept real recipients, production origins or a substituted provider', () => {
  assert.throws(() => createChatTestEmailSink(['real@gmail.com']), { code: 'CHAT_MAIL_TEST_RECIPIENT_REQUIRED' });
  const f = fixture();
  assert.throws(() => createChatEmailService({ ...f.opts, origin: 'https://krakenpfm.ch' }), { code: 'CHAT_MAIL_TEST_CONFIGURATION_REQUIRED' });
  assert.throws(() => createChatEmailService({ ...f.opts, sink: { kind: 'isolated-test-sink', send: async () => ({ id: 'external' }) } as any }), { code: 'CHAT_MAIL_TEST_CONFIGURATION_REQUIRED' });
});
test('unread customer message mails exactly after ten minutes, once, with a private reply route', async () => {
  const f = fixture(); f.append('admin', 'alice', 'Ihr Termin ist bestätigt.');
  f.advance(CHAT_EMAIL_DELAY_MS - 1); assert.equal((await f.service.runDue()).sent, 0);
  f.advance(1); assert.equal((await f.service.runDue()).sent, 1); assert.equal(f.sink.messages.length, 1);
  assert.equal(f.sink.messages[0].to, 'alice@example.test'); assert.match(f.sink.messages[0].subject, /Nuevo mensaje/);
  assert.match(f.sink.messages[0].text, /Ihr Termin ist bestätigt/); assert.match(f.sink.messages[0].text, /09:00–19:00/);
  assert.ok(f.sink.messages[0].replyTo!.split('@')[0].length <= 64);
  assert.equal((await f.service.runDue()).sent, 0);
});
test('read receipt or disabled notification cancels pending mail before dispatch', async () => {
  const f = fixture(); const a = f.append('admin', 'alice'), b = f.append('admin', 'bob');
  f.store.set(CONVERSATIONS, 'alice', { ...await f.store.get(CONVERSATIONS, 'alice'), customerReadSequence: a.sequence });
  f.store.set(CONVERSATIONS, 'bob', { ...await f.store.get(CONVERSATIONS, 'bob'), emailNotifications: false });
  f.advance(CHAT_EMAIL_DELAY_MS); await f.service.runDue(); assert.equal(f.sink.messages.length, 0);
  for (const m of [a, b]) assert.equal((await f.store.get(CHAT_MAIL_JOBS, notificationJobForMessage(m)!.id)).status, 'cancelled');
});
test('owner digest groups pending conversations and never sends more than once per ten minutes', async () => {
  const f = fixture(); f.append('customer', 'alice', 'First'); f.advance(60_000); f.append('customer', 'bob', 'Second');
  f.advance(CHAT_EMAIL_DELAY_MS - 60_000); await f.service.runDue(); assert.equal(f.sink.messages.length, 1);
  assert.equal(f.sink.messages[0].to, 'owner@example.test'); assert.match(f.sink.messages[0].text, /First/); assert.match(f.sink.messages[0].text, /Second/);
  f.append('customer', 'alice', 'Third'); f.advance(CHAT_EMAIL_DELAY_MS - 1); await f.service.runDue(); assert.equal(f.sink.messages.length, 1);
  f.advance(1); await f.service.runDue(); assert.equal(f.sink.messages.length, 2); assert.match(f.sink.messages[1].text, /Third/);
});
test('read owner messages do not appear in the grouped notification', async () => {
  const f = fixture(); const a = f.append('customer', 'alice', 'Read'), b = f.append('customer', 'bob', 'Unread');
  f.store.set(CONVERSATIONS, 'alice', { ...await f.store.get(CONVERSATIONS, 'alice'), adminReadSequence: a.sequence });
  f.advance(CHAT_EMAIL_DELAY_MS); await f.service.runDue(); assert.equal(f.sink.messages.length, 1);
  assert.doesNotMatch(f.sink.messages[0].text, /\nRead\n/); assert.match(f.sink.messages[0].text, /Unread/);
});
test('concurrent workers claim a job once', async () => {
  const f = fixture(); f.append('admin'); f.advance(CHAT_EMAIL_DELAY_MS);
  await Promise.all([f.service.runDue(), f.service.runDue(), f.service.runDue()]); assert.equal(f.sink.messages.length, 1);
});
test('definitely-unsent mail retries with the same durable idempotency key; uncertain outcome never resends', async () => {
  const f = fixture(), a = f.append('admin'); f.advance(CHAT_EMAIL_DELAY_MS); f.sink.failNext('definite'); await f.service.runDue();
  const id = notificationJobForMessage(a)!.id; assert.equal((await f.store.get(CHAT_MAIL_JOBS, id)).status, 'queued');
  f.advance(CHAT_EMAIL_DELAY_MS); await f.service.runDue(); assert.equal(f.sink.messages.length, 1);
  const g = fixture(), b = g.append('admin'); g.advance(CHAT_EMAIL_DELAY_MS); g.sink.failNext('unknown'); assert.equal((await g.service.runDue()).unknown, 1);
  g.advance(CHAT_EMAIL_DELAY_MS * 10); await g.service.runDue(); assert.equal(g.sink.messages.length, 0); assert.equal((await g.store.get(CHAT_MAIL_JOBS, notificationJobForMessage(b)!.id)).status, 'unknown');
});
test('live-scope conversation or contact is cancelled instead of sending', async () => {
  const f = fixture(); const m = f.append('admin'); f.store.set(PRIVATE, 'alice', { ...await f.store.get(PRIVATE, 'alice'), isTest: false });
  f.advance(CHAT_EMAIL_DELAY_MS); await f.service.runDue(); assert.equal(f.sink.messages.length, 0);
  assert.equal((await f.store.get(CHAT_MAIL_JOBS, notificationJobForMessage(m)!.id)).reason, 'invalid_test_scope');
});
test('signed inbound reply enters the same client conversation as E-Mail and replay is deduplicated', async () => {
  const f = await inboundFixture(); assert.deepEqual(await f.receive(), { received: true, messageId: 'received-1' });
  await f.receive(); assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].actor.uid, 'alice'); assert.equal(f.calls[0].actor.admin, false); assert.equal(f.calls[0].input.conversationId, 'alice');
  assert.equal(f.calls[0].input.text, 'Sí, gracias.'); assert.equal(f.calls[0].input.locale, 'es'); assert.deepEqual(f.calls[0].internal, { channel: 'E-Mail' });
});
test('inbound rejects forged Svix signatures before fetching any email', async () => {
  const f = await inboundFixture(); const signed = signedEvent(f.event, webhookSecret); signed.headers['svix-signature'] = 'v1,wrong';
  await assert.rejects(f.service.receive(signed.raw, signed.headers), { code: 'INVALID_SIGNATURE' }); assert.equal(f.calls.length, 0);
});
test('inbound rejects wrong owner, unverified account, missing provider sender authentication and altered reply token', async () => {
  const f = await inboundFixture();
  await assert.rejects(f.receive({ ...f.event, data: { ...f.event.data, from: 'bob@example.test' } }), { code: 'CHAT_REPLY_NOT_AUTHORIZED' });
  f.setVerified(false); await assert.rejects(f.receive(), { code: 'CHAT_REPLY_NOT_AUTHORIZED' }); f.setVerified(true);
  f.setAuthenticated(false); await assert.rejects(f.receive(), { code: 'CHAT_REPLY_NOT_AUTHORIZED' }); f.setAuthenticated(true);
  const token = f.recipient.replace(/.$/, 'x'); await assert.rejects(f.receive({ ...f.event, data: { ...f.event.data, to: [token] } }), { code: 'CHAT_REPLY_NOT_AUTHORIZED' });
  assert.equal(f.calls.length, 0);
});
test('expired reply token and content over 2000 characters are rejected', async () => {
  const f = await inboundFixture(); f.fetched.text = 'x'.repeat(2001); await assert.rejects(f.receive(), { code: 'CHAT_EMAIL_INVALID_TEXT' });
  f.fetched.text = 'OK'; f.advance(31 * 86_400_000); await assert.rejects(f.receive(), { code: 'CHAT_REPLY_NOT_AUTHORIZED' });
});
test('auto replies, mailing lists and Kraken notification loops never append messages', async () => {
  const f = await inboundFixture(); f.fetched.headers = { 'Auto-Submitted': 'auto-replied' }; assert.equal((await f.receive()).ignored, true);
  f.fetched.headers = { Precedence: 'bulk' }; assert.equal((await f.receive()).ignored, true);
  f.fetched.headers = { 'X-Kraken-Chat-Notification': '1' }; assert.equal((await f.receive()).ignored, true); assert.equal(f.calls.length, 0);
});
test('HTML-only incoming mail becomes plain text; scripts and quoted content do not persist', () => {
  assert.equal(chatEmailPlainText({ id: 'test', from: '', to: [], html: '<p>Hello &amp; thanks</p><script>alert(1)</script><p>OK</p>' }), 'Hello & thanks\nOK');
  assert.throws(() => chatEmailPlainText({ id: 'test', from: '', to: [], text: '<script>bad</script>' }), { code: 'CHAT_EMAIL_INVALID_TEXT' });
});
test('all six email languages use shared hours, safe markup and locale-preserving chat links', () => {
  for (const locale of ['de', 'en', 'es', 'pt', 'it', 'fr']) {
    const mail = renderChatEmail({ audience: 'customer', locale, origin: 'http://127.0.0.1:3000', messages: [{ text: '<img src=x onerror=bad>' }] });
    assert.match(mail.html, /09:00–19:00/); assert.doesNotMatch(mail.html, /<img src=x/); assert.match(mail.html, /&lt;img/);
    assert.match(mail.url, new RegExp(locale === 'de' ? '/dashboard\\?tab=bookings&chat=1$' : `/${locale}/dashboard\\?tab=bookings&chat=1$`));
  }
});
test('reply addresses respect RFC localpart length and unconfigured receiver is fail closed', async () => {
  const f = fixture(), route = createChatReplyAddress({ conversationId: 'a'.repeat(128), domain: 'reply.kraken.test', secret: f.opts.replySecret, now: f.clock() });
  assert.ok(route.address.split('@')[0].length <= 64); await assert.rejects(f.service.receive(Buffer.from('{}'), {}), { code: 'CHAT_RECEIVING_NOT_CONFIGURED' });
});
