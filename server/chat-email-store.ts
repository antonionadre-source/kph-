import type { Firestore } from 'firebase-admin/firestore';
import {assertChatCloudTestDatabase,isChatCloudTestServerConfig,type ChatCloudTestServerConfig} from './chat-test-config.ts';
import type { ChatEmailJob, ChatEmailStore, ChatEmailTransaction } from './chat-email.ts';

/** Dedicated private outbox. No browser access, billing environment or provider is inferred. */
export function createChatEmailStore(db: Firestore,config?:ChatCloudTestServerConfig): ChatEmailStore {
  const host = process.env.FIRESTORE_EMULATOR_HOST || '';
  if(config){if(!isChatCloudTestServerConfig(config))throw new Error('CHAT_MAIL_ISOLATED_TEST_REQUIRED');assertChatCloudTestDatabase(config,db as any);}
  else if (!String((db as any).projectId || '').startsWith('demo-kraken-chat') || !/^(?:127\.0\.0\.1|localhost|\[::1\]):\d{2,5}$/.test(host) || process.env.VERCEL) throw new Error('CHAT_MAIL_ISOLATED_EMULATOR_REQUIRED');
  return {
    async get(collection, id) { return (await db.collection(collection).doc(id).get()).data() || null; },
    async due(now, limit) {
      const rows = await db.collection('kraken_chat_email_jobs').where('status', '==', 'queued').where('dueAt', '<=', now).orderBy('dueAt').limit(limit).get();
      return rows.docs.map(row => row.data() as ChatEmailJob);
    },
    async pendingOwner(limit) {
      const rows = await db.collection('kraken_chat_email_jobs').where('status', '==', 'queued').where('audience', '==', 'owner').orderBy('dueAt').limit(limit).get();
      return rows.docs.map(row => row.data() as ChatEmailJob);
    },
    async transact<T>(work: (tx: ChatEmailTransaction) => Promise<T>) {
      return db.runTransaction(async native => {
        const writes: Array<{ collection: string; id: string; value: any }> = [];
        const tx: ChatEmailTransaction = {
          get: async (collection, id) => (await native.get(db.collection(collection).doc(id))).data() || null,
          set: (collection, id, value) => writes.push({ collection, id, value: JSON.parse(JSON.stringify(value)) }),
        };
        const result = await work(tx);
        for (const row of writes) native.set(db.collection(row.collection).doc(row.id), row.value);
        return result;
      });
    },
  };
}
