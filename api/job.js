import { authorized, deny } from '../lib/auth.js';
import { getJSON } from '../lib/store.js';
import { withActive } from '../lib/job.js';

// A quick read of the running scan and the saved results, for the page to follow a scan without reloading the sheet.
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorized(req)) return deny(res);
  try {
    const [job, results] = await Promise.all([getJSON('job'), getJSON('results')]);
    res.status(200).json({ job: withActive(job), results });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}
