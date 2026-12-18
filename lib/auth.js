import { timingSafeEqual } from 'node:crypto';

const same = (a, b) => {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

// The app password (APP_PASSWORD) unlocks everything. Vercel Cron sends "Bearer CRON_SECRET".
// With no APP_PASSWORD set, the app refuses all requests so it is never left open.
export function authorized(req) {
  const pw = process.env.APP_PASSWORD;
  const given = req.headers['x-app-password'];
  if (pw && given && same(given, pw)) return true;
  const cron = process.env.CRON_SECRET;
  const auth = req.headers.authorization || '';
  if (cron && auth === `Bearer ${cron}`) return true;
  return false;
}

export function deny(res) {
  const msg = process.env.APP_PASSWORD
    ? 'Wrong password / 密碼錯誤'
    : 'APP_PASSWORD is not set in Vercel → Settings → Environment Variables / 尚未設定密碼';
  res.status(401).json({ error: msg });
}
