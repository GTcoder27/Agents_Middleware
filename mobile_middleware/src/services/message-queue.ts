import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SQLite from 'expo-sqlite';
import { Platform } from 'react-native';

import { INTEGRATED_APPS } from '@/constants/apps';
import { LLMMessage } from '@/services/llm-gateway';

const WEB_QUEUE_STORAGE_KEY = '@middleware_message_queues_v1';

export type QueuedMessageStatus = 'queued' | 'processing' | 'failed';

export interface QueuedMessage {
  id: string;
  appId: string;
  prompt: string;
  history: LLMMessage[];
  createdAt: number;
  status: QueuedMessageStatus;
  error?: string;
}

export type AppQueuesMap = Record<string, QueuedMessage[]>;

export function createEmptyQueues(): AppQueuesMap {
  const map: AppQueuesMap = {};
  for (const app of INTEGRATED_APPS) {
    map[app.id] = [];
  }
  return map;
}

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;

async function initQueueDb(): Promise<SQLite.SQLiteDatabase> {
  const db = await SQLite.openDatabaseAsync('middleware_queue.db');
  await db.execAsync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS message_queue (
      id TEXT PRIMARY KEY,
      app_id TEXT NOT NULL,
      prompt TEXT NOT NULL,
      history_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'queued',
      error TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_message_queue_app_created
      ON message_queue (app_id, created_at);
  `);
  return db;
}

function getQueueDb(): Promise<SQLite.SQLiteDatabase> {
  if (!dbPromise) {
    dbPromise = initQueueDb();
  }
  return dbPromise;
}

async function saveWebQueues(queues: AppQueuesMap): Promise<void> {
  try {
    await AsyncStorage.setItem(WEB_QUEUE_STORAGE_KEY, JSON.stringify(queues));
  } catch {
    // Ignore storage write failures
  }
}

export async function loadAppQueues(): Promise<AppQueuesMap> {
  const base = createEmptyQueues();

  if (Platform.OS === 'web') {
    try {
      const raw = await AsyncStorage.getItem(WEB_QUEUE_STORAGE_KEY);
      if (!raw) return base;
      const parsed = JSON.parse(raw) as AppQueuesMap;
      if (!parsed || typeof parsed !== 'object') return base;
      for (const [appId, items] of Object.entries(parsed)) {
        if (Array.isArray(items)) {
          base[appId] = items.map((item) => ({
            ...item,
            status: item.status === 'processing' ? 'queued' : item.status,
          }));
        }
      }
    } catch {
      // Return empty base on parse failure
    }
    return base;
  }

  const db = await getQueueDb();
  // Reset any stale 'processing' state from an interrupted app session back to 'queued'
  await db.runAsync(
    "UPDATE message_queue SET status = 'queued' WHERE status = 'processing'"
  );

  const rows = await db.getAllAsync<{
    id: string;
    app_id: string;
    prompt: string;
    history_json: string;
    created_at: number;
    status: string;
    error: string | null;
  }>('SELECT id, app_id, prompt, history_json, created_at, status, error FROM message_queue ORDER BY created_at ASC');

  for (const row of rows) {
    let history: LLMMessage[] = [];
    try {
      const parsed = JSON.parse(row.history_json);
      if (Array.isArray(parsed)) {
        history = parsed as LLMMessage[];
      }
    } catch {
      history = [];
    }

    const item: QueuedMessage = {
      id: row.id,
      appId: row.app_id,
      prompt: row.prompt,
      history,
      createdAt: row.created_at,
      status:
        row.status === 'failed'
          ? 'failed'
          : 'queued',
      error: row.error ?? undefined,
    };

    if (!base[row.app_id]) {
      base[row.app_id] = [];
    }
    base[row.app_id].push(item);
  }

  return base;
}

export async function insertQueuedMessage(
  item: QueuedMessage,
  nextQueuesSnapshot?: AppQueuesMap
): Promise<void> {
  if (Platform.OS === 'web') {
    if (nextQueuesSnapshot) await saveWebQueues(nextQueuesSnapshot);
    return;
  }

  const db = await getQueueDb();
  await db.runAsync(
    `INSERT INTO message_queue (id, app_id, prompt, history_json, created_at, status, error)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      item.id,
      item.appId,
      item.prompt,
      JSON.stringify(item.history),
      item.createdAt,
      item.status,
      item.error ?? null,
    ]
  );
}

export async function updateQueuedMessageStatus(
  id: string,
  status: QueuedMessageStatus,
  error?: string,
  nextQueuesSnapshot?: AppQueuesMap
): Promise<void> {
  if (Platform.OS === 'web') {
    if (nextQueuesSnapshot) await saveWebQueues(nextQueuesSnapshot);
    return;
  }

  const db = await getQueueDb();
  await db.runAsync(
    'UPDATE message_queue SET status = ?, error = ? WHERE id = ?',
    [status, error ?? null, id]
  );
}

export async function deleteQueuedMessage(
  id: string,
  nextQueuesSnapshot?: AppQueuesMap
): Promise<void> {
  if (Platform.OS === 'web') {
    if (nextQueuesSnapshot) await saveWebQueues(nextQueuesSnapshot);
    return;
  }

  const db = await getQueueDb();
  await db.runAsync('DELETE FROM message_queue WHERE id = ?', [id]);
}

export async function clearAppQueueDb(
  appId: string,
  nextQueuesSnapshot?: AppQueuesMap
): Promise<void> {
  if (Platform.OS === 'web') {
    if (nextQueuesSnapshot) await saveWebQueues(nextQueuesSnapshot);
    return;
  }

  const db = await getQueueDb();
  await db.runAsync('DELETE FROM message_queue WHERE app_id = ?', [appId]);
}
