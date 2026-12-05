// server.js — tiny web-push server. Stores each phone's upcoming reminders
// and sends them at the right time. Run: npm install && npm start
import http from 'node:http';
import fs from 'node:fs';
import webpush from 'web-push';

const PORT = process.env.PORT || 3000;
const ORIGIN = process.env.ALLOW_ORIGIN || '*'; // set to your app's URL in production
const DATA = './data.json', KEYS = './vapid.json';

// VAPID keys identify your server to the browser's push service. Made once, then reused.
if (!fs.existsSync(KEYS)) fs.writeFileSync(KEYS, JSON.stringify(webpush.generateVAPIDKeys()));
const vapid = JSON.parse(fs.readFileSync(KEYS));
webpush.setVapidDetails('mailto:you@example.com', vapid.publicKey, vapid.privateKey);

// { [endpoint]: { subscription, reminders: [{ at, title, body }] } }
let db = fs.existsSync(DATA) ? JSON.parse(fs.readFileSync(DATA)) : {};
const persist = () => fs.writeFileSync(DATA, JSON.stringify(db));

function send(res, code, body) {
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': ORIGIN,
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  });
  res.end(JSON.stringify(body));
}

http.createServer((req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  if (req.method === 'GET' && req.url === '/vapid') return send(res, 200, { key: vapid.publicKey });
  if (req.method === 'POST' && req.url === '/reminders') {
    let body = '';
    req.on('data', c => { body += c; if (body.length > 1e5) req.destroy(); });
    req.on('end', () => {
      try {
        const { subscription, reminders } = JSON.parse(body);
        if (!subscription?.endpoint || !Array.isArray(reminders)) throw new Error('bad body');
        db[subscription.endpoint] = { subscription, reminders: reminders.slice(0, 14) }; // replace, not append
        persist();
        send(res, 200, { ok: true });
      } catch (e) { send(res, 400, { error: e.message }); }
    });
    return;
  }
  send(res, 404, { error: 'not found' });
}).listen(PORT, () => console.log('push server on :' + PORT));

// Every minute: send anything that is due.
setInterval(async () => {
  const now = Date.now();
  for (const [endpoint, entry] of Object.entries(db)) {
    const due = entry.reminders.filter(r => Date.parse(r.at) <= now);
    if (!due.length) continue;
    entry.reminders = entry.reminders.filter(r => Date.parse(r.at) > now);
    for (const r of due) {
      try {
        await webpush.sendNotification(entry.subscription, JSON.stringify({ title: r.title, body: r.body }));
      } catch (err) {
        if (err.statusCode === 404 || err.statusCode === 410) delete db[endpoint]; // phone unsubscribed
      }
    }
  }
  persist();
}, 60_000);