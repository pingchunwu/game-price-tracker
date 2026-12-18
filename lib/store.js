// Storage: Upstash Redis (Vercel Marketplace, free tier) over its REST API.
// Vercel's integration sets KV_REST_API_URL / KV_REST_API_TOKEN; plain Upstash sets UPSTASH_REDIS_REST_*.
// For local testing, LOCAL_STORE_FILE=path keeps everything in a JSON file.
import { readFile, writeFile } from 'node:fs/promises';

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const localFile = process.env.LOCAL_STORE_FILE;
const PREFIX = 'gpt:';

export const storageReady = () => Boolean((url && token) || localFile);

async function redis(cmd) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmd),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error('Storage error: ' + (j.error || r.status));
  return j.result;
}

async function readLocal() {
  try { return JSON.parse(await readFile(localFile, 'utf8')); } catch { return {}; }
}

export async function getJSON(key) {
  if (url && token) {
    const v = await redis(['GET', PREFIX + key]);
    return v == null ? null : JSON.parse(v);
  }
  if (localFile) return (await readLocal())[key] ?? null;
  throw new Error('Storage is not set up (connect Upstash Redis in Vercel → Storage).');
}

export async function setJSON(key, value) {
  if (url && token) return redis(['SET', PREFIX + key, JSON.stringify(value)]);
  if (localFile) {
    const all = await readLocal();
    all[key] = value;
    return writeFile(localFile, JSON.stringify(all, null, 1));
  }
  throw new Error('Storage is not set up (connect Upstash Redis in Vercel → Storage).');
}
