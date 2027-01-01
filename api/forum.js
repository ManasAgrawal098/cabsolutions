import { query, transaction } from '../lib/db.js';
import { handler, HttpError, getBody, clean, cleanText, maskPhones, checkAdmin } from '../lib/util.js';
import { currentMember, requireMember, sameSite, card } from '../lib/auth.js';

export const TOPICS = ['rides', 'lost', 'tips', 'feedback', 'general'];
const HIDE_AT = 3; // reports from this many different phone numbers hide something until the team looks

const own = (me, row) => Boolean(me && row.member_id === me.id);
const num = (v) => { const n = Number(v); return Number.isSafeInteger(n) && n > 0 ? n : 0; };
const n = async (sql, params) => (await query(sql, params))[0].n;

const POST_SQL = `SELECT p.*, m.name,
    (SELECT count(*)::int FROM replies r WHERE r.post_id = p.id AND NOT r.hidden AND NOT r.deleted) AS replies,
    (SELECT count(*)::int FROM votes v WHERE v.post_id = p.id) AS votes,
    EXISTS (SELECT 1 FROM votes v WHERE v.post_id = p.id AND v.member_id = $1) AS voted
  FROM posts p JOIN members m ON m.id = p.member_id`;
const view = (me, p) => ({
  id: p.id, topic: p.topic, title: p.title, body: p.body, by: card(p), at: p.created_at.getTime(), activeAt: p.active_at.getTime(),
  pinned: p.pinned, solved: p.solved, replies: p.replies, votes: p.votes, voted: p.voted, mine: own(me, p),
});

async function thread(me, id) {
  const [p] = await query(`${POST_SQL} WHERE p.id = $2 AND NOT p.hidden AND NOT p.deleted`, [me?.id ?? null, num(id)]);
  if (!p) throw new HttpError(404, 'This post was removed.');
  const rows = await query(
    `SELECT r.*, m.name FROM replies r JOIN members m ON m.id = r.member_id WHERE r.post_id = $1 AND NOT r.hidden AND NOT r.deleted ORDER BY r.id LIMIT 500`, [p.id]);
  return { post: view(me, p), replies: rows.map((r) => ({ id: r.id, body: r.body, by: card(r), at: r.created_at.getTime(), mine: own(me, r), author: r.member_id === p.member_id })) };
}

const act = {
  async post(me, b) {
    const topic = TOPICS.includes(b.topic) ? b.topic : null;
    const title = maskPhones(clean(b.title, 120)), body = maskPhones(cleanText(b.body, 3000));
    if (!topic) throw new HttpError(400, 'Please choose a topic.');
    if (title.length < 5) throw new HttpError(400, 'Please write a title of at least 5 characters.');
    if (!body) throw new HttpError(400, 'Please add a few details.');
    if (await n(`SELECT count(*)::int n FROM posts WHERE member_id = $1 AND created_at > now() - interval '1 day'`, [me.id]) >= 8) throw new HttpError(429, 'You have posted 8 times today. Please try again tomorrow.');
    const [p] = await query('INSERT INTO posts (member_id, topic, title, body) VALUES ($1,$2,$3,$4) RETURNING id', [me.id, topic, title, body]);
    return thread(me, p.id);
  },
  async reply(me, b) {
    const body = maskPhones(cleanText(b.body, 2000));
    if (!body) throw new HttpError(400, 'Please write a reply.');
    if (await n(`SELECT count(*)::int n FROM replies WHERE member_id = $1 AND created_at > now() - interval '1 hour'`, [me.id]) >= 30) throw new HttpError(429, 'That is a lot of replies. Please wait a while.');
    const [p] = await query('UPDATE posts SET active_at = now() WHERE id = $1 AND NOT hidden AND NOT deleted RETURNING id', [num(b.id)]);
    if (!p) throw new HttpError(404, 'This post was removed.');
    await query('INSERT INTO replies (post_id, member_id, body) VALUES ($1,$2,$3)', [p.id, me.id, body]);
    return thread(me, p.id);
  },
  async vote(me, b) {
    const { post } = await thread(me, b.id);
    if (post.voted) await query('DELETE FROM votes WHERE post_id = $1 AND member_id = $2', [post.id, me.id]);
    else await query('INSERT INTO votes (post_id, member_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [post.id, me.id]);
    return { votes: await n('SELECT count(*)::int n FROM votes WHERE post_id = $1', [post.id]), voted: !post.voted };
  },
  async solved(me, b) {
    const rows = await query('UPDATE posts SET solved = NOT solved WHERE id = $1 AND member_id = $2 RETURNING id', [num(b.id), me.id]);
    if (!rows.length) throw new HttpError(403, 'Only the person who posted this can mark it as sorted.');
    return thread(me, b.id);
  },
  async remove(me, b) {
    const table = b.kind === 'reply' ? 'replies' : 'posts';
    const rows = await query(`UPDATE ${table} SET deleted = true WHERE id = $1 AND member_id = $2 RETURNING id`, [num(b.id), me.id]);
    if (!rows.length) throw new HttpError(403, 'You can only remove what you wrote.');
    return {};
  },
  async report(me, b) {
    const kind = clean(b.kind, 10), id = clean(b.id, 20), reason = cleanText(b.reason, 300) || null;
    const table = { post: 'posts', reply: 'replies', message: 'carpool_messages', carpool: 'carpools' }[kind];
    if (!table) throw new HttpError(400, 'Unknown report.');
    if (kind === 'message') {
      const inCab = await query(`SELECT 1 FROM carpool_messages g JOIN carpool_riders r ON r.carpool_id = g.carpool_id WHERE g.id = $1 AND r.member_id = $2 AND r.joined_at IS NOT NULL`, [num(id), me.id]);
      if (!inCab.length) throw new HttpError(403, 'You can only report messages from your own cab.');
    }
    await transaction(async (q) => {
      const found = await q(`SELECT 1 FROM ${table} WHERE id = $1 FOR UPDATE`, [kind === 'carpool' ? id : num(id)]);
      if (!found.length) throw new HttpError(404, 'That is already gone.');
      const key = kind === 'carpool' ? id : String(num(id));
      await q('INSERT INTO reports (kind, target_id, member_id, reason) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING', [kind, key, me.id, reason]);
      const [c] = await q('SELECT count(DISTINCT m.phone)::int n FROM reports r JOIN members m ON m.id = r.member_id WHERE r.kind = $1 AND r.target_id = $2 AND NOT r.resolved', [kind, key]);
      if (c.n >= HIDE_AT && kind !== 'carpool') await q(`UPDATE ${table} SET hidden = true WHERE id = $1`, [num(id)]);
    });
    return {};
  },
};

const TEXT_SQL = {
  post: `SELECT p.title || E'\\n' || p.body AS text, p.member_id, p.hidden, p.pinned FROM posts p WHERE p.id::text = $1`,
  reply: 'SELECT r.body AS text, r.member_id, r.hidden, false AS pinned FROM replies r WHERE r.id::text = $1',
  message: 'SELECT g.body AS text, g.member_id, g.hidden, false AS pinned FROM carpool_messages g WHERE g.id::text = $1',
  carpool: `SELECT 'Carpool ' || c.id || COALESCE(': ' || c.note, '') AS text, c.host_id AS member_id, false AS hidden, false AS pinned FROM carpools c WHERE c.id = $1`,
};
const team = {
  async reports() {
    const rows = await query(`SELECT kind, target_id, count(*)::int AS n, array_remove(array_agg(reason), NULL) AS reasons, max(created_at) AS at FROM reports WHERE NOT resolved GROUP BY kind, target_id ORDER BY n DESC, at DESC LIMIT 100`);
    const out = [];
    for (const r of rows) {
      const [t] = await query(TEXT_SQL[r.kind], [r.target_id]);
      if (!t) continue;
      const [m] = await query('SELECT name, phone, banned FROM members WHERE id = $1', [t.member_id]);
      out.push({ kind: r.kind, id: r.target_id, count: r.n, reasons: r.reasons, text: t.text, hidden: t.hidden, name: m?.name, phone: m?.phone, banned: m?.banned });
    }
    return { reports: out };
  },
  // what: hide | keep | block (block also hides, and stops that person, and new devices with their number, for good)
  async decide(b) {
    const table = { post: 'posts', reply: 'replies', message: 'carpool_messages' }[b.kind];
    const id = clean(b.id, 20);
    if (!TEXT_SQL[b.kind] || !['hide', 'keep', 'block'].includes(b.what)) throw new HttpError(400, 'Unknown action.');
    if (table) await query(`UPDATE ${table} SET hidden = $2 WHERE id = $1`, [num(id), b.what !== 'keep']);
    if (b.what === 'block') {
      const [t] = await query(TEXT_SQL[b.kind], [id]);
      if (t?.member_id) await query('UPDATE members SET banned = true WHERE id = $1', [t.member_id]);
    }
    await query('UPDATE reports SET resolved = true WHERE kind = $1 AND target_id = $2', [b.kind, id]);
    return team.reports();
  },
  async pin(b) {
    await query('UPDATE posts SET pinned = NOT pinned WHERE id = $1', [num(b.id)]);
    return {};
  },
};

// Anyone can read. Writing, voting and reporting need a name and number (see session.js).
// GET  /api/forum?topic=&sort=new|top&q=   → posts
// GET  /api/forum?id=12                    → one post with replies
// POST /api/forum {action, …}  or {team, …} with the admin password
export default handler(async (req, res) => {
  if (req.method === 'GET') {
    const p = req.query || {};
    const me = await currentMember(req);
    if (p.id) return res.status(200).json(await thread(me, p.id));
    const params = [me?.id ?? null];
    const where = ['NOT p.hidden', 'NOT p.deleted'];
    if (TOPICS.includes(p.topic)) { params.push(p.topic); where.push(`p.topic = $${params.length}`); }
    if (clean(p.q)) { params.push(`%${clean(p.q, 60).replace(/[\\%_]/g, '\\$&')}%`); where.push(`(p.title ILIKE $${params.length} OR p.body ILIKE $${params.length})`); }
    const order = p.sort === 'top' ? 'votes DESC, p.active_at DESC' : 'p.active_at DESC';
    const rows = await query(`${POST_SQL} WHERE ${where.join(' AND ')} ORDER BY p.pinned DESC, ${order} LIMIT 100`, params);
    return res.status(200).json({ posts: rows.map((r) => view(me, r)) });
  }
  if (req.method !== 'POST') throw new HttpError(405, 'Method not allowed.');
  sameSite(req);
  const b = getBody(req);
  if (b.team) {
    checkAdmin(req);
    if (!Object.hasOwn(team, b.team)) throw new HttpError(400, 'Unknown action.');
    return res.status(200).json(await team[b.team](b));
  }
  if (!Object.hasOwn(act, b.action)) throw new HttpError(400, 'Unknown action.');
  const me = await requireMember(req);
  return res.status(200).json({ ok: true, ...(await act[b.action](me, b)) });
});
