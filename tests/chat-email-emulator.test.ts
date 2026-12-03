import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { Firestore } from 'firebase-admin/firestore';
import { createChatStore } from '../server/chat-store.ts';
import { createChatService } from '../server/chat-service.ts';
import { createChatEmailStore } from '../server/chat-email-store.ts';
import { createChatEmailService, createChatTestEmailSink, CHAT_EMAIL_DELAY_MS } from '../server/chat-email.ts';
import type { DashboardActor } from '../server/dashboard-service.ts';

const enabled = /^(?:127\.0\.0\.1|localhost):\d+$/.test(process.env.FIRESTORE_EMULATOR_HOST || '');
const webhookSecret = 'whsec_' + Buffer.from('local-emulator-mail-signing-secret').toString('base64');
const signed = (event: any) => {
  const raw = Buffer.from(JSON.stringify(event)), id = 'event-' + crypto.randomUUID(), timestamp = String(Math.floor(Date.now() / 1000));
  const signature = crypto.createHmac('sha256', Buffer.from(webhookSecret.slice(6), 'base64')).update(`${id}.${timestamp}.${raw}`).digest('base64');
  return { raw, headers: { 'svix-id': id, 'svix-timestamp': timestamp, 'svix-signature': `v1,${signature}` } };
};

test('isolated Firestore: atomic outbox, exact ten-minute delay, concurrent workers, signed reply, shared rate limit and grouped owner digest', { skip: !enabled, timeout: 60_000 }, async () => {
  // A named emulator database keeps these synthetic accounts out of the browser fixture.
  const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12), db = new Firestore({ projectId: 'demo-kraken-chat-phase1', databaseId: `mail-e2e-${suffix}`, host: process.env.FIRESTORE_EMULATOR_HOST, ssl: false, credentials: { client_email: 'emulator@example.test', private_key: 'unused-emulator-only' } });
  let now = Date.parse('2026-12-03T10:00:00Z');
  const clock = () => now, store = createChatStore(db), chat = createChatService({ store, mode: 'test', clock });
  const a: DashboardActor = { uid: `mail-a-${suffix}`, email: `mail-a-${suffix}@example.test`, name: 'TEST A', verified: true, admin: false, locale: 'es' };
  const b: DashboardActor = { uid: `mail-b-${suffix}`, email: `mail-b-${suffix}@example.test`, name: 'TEST B', verified: true, admin: false, locale: 'de' };
  const owner: DashboardActor = { uid: `mail-owner-${suffix}`, email: `owner-${suffix}@example.test`, name: 'TEST Kraken', verified: true, admin: true, locale: 'es' };
  const sink = createChatTestEmailSink([a.email, b.email, owner.email]), received = new Map<string, any>();
  const email = createChatEmailService({ store: createChatEmailStore(db), sink, ownerEmail: owner.email, origin: 'http://127.0.0.1:4339', replyDomain: 'reply.kraken.test', replySecret: 'emulator-private-reply-secret-not-production', webhookSecret, clock,
    identity: async uid => { const person = [a, b].find(row => row.uid === uid)!; assert.ok(person); return { uid, email: person.email, emailVerified: true, name: person.name }; },
    fetchReceived: async id => { assert.ok(received.has(id)); return received.get(id); },
    verifyInboundSender: async row => row.headers?.['x-test-sender-auth'] === 'fixture-verified', appendInbound: chat.send,
  });
  try {
    await chat.load(a); await chat.load(b);
    const sent = await chat.send(owner, `admin-initial-${suffix}`, { conversationId: a.uid, text: 'Nachricht von Kraken' });
    const queue = await db.collection('kraken_chat_email_jobs').where('conversationId', '==', a.uid).get();
    assert.equal(queue.size, 1); assert.equal(queue.docs[0].data().messageId, sent.id);
    now += CHAT_EMAIL_DELAY_MS - 1; assert.equal((await email.runDue()).sent, 0);
    now++; await Promise.all([email.runDue(), email.runDue(), email.runDue()]);
    assert.equal(sink.messages.length, 1); assert.equal(sink.messages[0].to, a.email); assert.match(sink.messages[0].subject, /Nuevo mensaje/);
    const replyTo = sink.messages[0].replyTo!;
    const makeReply = (text: string) => {
      const id = crypto.randomUUID(); received.set(id, { id, from: a.email, to: [replyTo], text, headers: { 'x-test-sender-auth': 'fixture-verified' } });
      return signed({ type: 'email.received', data: { email_id: id, from: a.email, to: [replyTo] } });
    };
    const reply = makeReply('Respuesta TEST por correo.');
    await email.receive(reply.raw, reply.headers); await email.receive(reply.raw, reply.headers);
    let view = await chat.load(owner, { conversationId: a.uid });
    assert.equal(view.messages.length, 2); assert.equal(view.messages[1].channel, 'E-Mail'); assert.equal(view.messages[1].author, 'customer'); assert.equal(view.messages[1].text, 'Respuesta TEST por correo.');
    assert.equal((await chat.load(b)).messages.length, 0);
    await assert.rejects(chat.load(b, { conversationId: a.uid }), { code: 'NOT_FOUND' });
    // The same real rolling-minute counter covers web and received email.
    for (let index = 0; index < 19; index++) await chat.send(a, `web-${suffix}-${index}`, { conversationId: a.uid, text: `Web TEST ${index}`, locale: 'es' });
    const overLimit = makeReply('This twenty-first message must not persist.');
    await assert.rejects(email.receive(overLimit.raw, overLimit.headers), { code: 'CHAT_RATE_LIMIT', status: 429 });
    view = await chat.load(owner, { conversationId: a.uid }); assert.equal(view.messages.length, 21);
    await chat.send(b, `b-message-${suffix}`, { conversationId: b.uid, text: 'Second conversation TEST' });
    now += CHAT_EMAIL_DELAY_MS; await Promise.all([email.runDue(), email.runDue()]);
    assert.equal(sink.messages.length, 2); const digest = sink.messages[1]; assert.equal(digest.to, owner.email);
    assert.match(digest.text, /Respuesta TEST por correo/); assert.match(digest.text, /Second conversation TEST/);
    await email.runDue(); assert.equal(sink.messages.length, 2);
  } finally { await db.terminate(); }
});

test('email Firestore adapter refuses a production project even when an emulator variable exists', () => {
  assert.throws(() => createChatEmailStore({ projectId: 'vivid-kite-477020-h6' } as any), /CHAT_MAIL_ISOLATED_EMULATOR_REQUIRED/);
});
