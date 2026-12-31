const fs = require('fs');
const path = require('path');

const PROJECT = 'kinettonet';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/artifacts/kinettonet/public/data`;

const plain = doc => Object.fromEntries(Object.entries(doc.fields || {}).map(([key, value]) => [key, Object.values(value)[0]]));
const get = async (folder, id) => {
  const response = await fetch(`${BASE}/${folder}/${encodeURIComponent(id)}`);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`${folder} read failed: ${response.status}`);
  return plain(await response.json());
};
const findUser = async name => {
  const response = await fetch(`${BASE}:runQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'users' }], where: { fieldFilter: { field: { fieldPath: 'usernameLower' }, op: 'EQUAL', value: { stringValue: name.toLowerCase() } } }, limit: 1 } })
  });
  if (!response.ok) throw new Error(`user query failed: ${response.status}`);
  const rows = await response.json();
  return rows[0]?.document ? plain(rows[0].document) : null;
};
const escape = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hidden = async uid => (await get('status', uid))?.shadow === true;

async function describe(type, id) {
  if (type === 'post') {
    const post = await get('posts', id);
    if (!post || await hidden(post.uid)) return null;
    const sub = post.sub ? await get('subkinettos', post.sub) : null;
    if (sub?.type === 'private') return null;
    const author = await get('users', post.uid);
    if (post.nsfw || post.blur || sub?.nsfw || author?.nsfw) return { title: 'NSFW post on kinetto', description: 'this post is marked NSFW (18+)' };
    const where = post.sub ? `k/${post.sub}` : 'their profile';
    const points = (post.up?.values?.length || 0) - (post.down?.values?.length || 0);
    const comments = Number(post.commentCount || 0);
    const about = `${post.sub ? 'k/' + post.sub : 'self'} · u/${author?.username || 'deleted'} · ${points} point${points === 1 ? '' : 's'} · ${comments} comment${comments === 1 ? '' : 's'}`;
    let extra = '';
    if (!post.spoiler && post.body) extra = post.body.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/[*_~`#>]/g, '').replace(/\s+/g, ' ').trim();
    else if (!post.spoiler && post.link) extra = 'link to ' + post.link.replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
    const short = extra.length > 140 ? extra.slice(0, 137).trimEnd() + '...' : extra;
    return { title: post.title, description: short ? `${about}\n${short}` : about, image: post.isVideo || post.mediaType === 'audio' || post.blur || post.spoiler ? null : post.media };
  }
  if (type === 'k') {
    const sub = await get('subkinettos', id.toLowerCase());
    if (!sub || sub.type === 'private') return null;
    if (sub.nsfw) return { title: `k/${sub.name} (NSFW)`, description: 'an 18+ subkinetto' };
    return { title: `k/${sub.name}: ${sub.title || sub.name}`, description: sub.description || `the k/${sub.name} subkinetto`, image: sub.banner };
  }
  const user = await findUser(id);
  if (!user || await hidden(user.uid)) return null;
  const name = `${user.displayName || user.username} (u/${user.username})`;
  if (user.nsfw) return { title: `u/${user.username} (NSFW)`, description: 'an 18+ profile' };
  if (user.isPrivate) return { title: name, description: 'a private profile on kinetto' };
  return { title: name, description: user.bio || `u/${user.username} is a kinettor`, image: user.avatar };
}

module.exports = async (req, res) => {
  const { type, id } = req.query;
  let html = fs.readFileSync(path.join(process.cwd(), 'index.html'), 'utf8');
  const set = (property, value) => {
    html = html.replace(new RegExp(`(<meta property="og:${property}" content=")[^"]*(")`), (all, a, b) => a + escape(value) + b);
  };
  set('url', `https://${req.headers.host}${type === 'post' ? '/post/' : '/' + type + '/'}${encodeURIComponent(id || '')}`);
  try {
    const info = id ? await describe(type, id) : null;
    if (info) {
      set('title', info.title);
      set('description', info.description);
      if (info.image) set('image', info.image);
      if (info.image && type !== 'u') html = html.replace('content="summary"', 'content="summary_large_image"');
      html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escape(info.title)} | kinetto</title>`);
    }
  } catch (err) {
    console.error(err);
    res.setHeader('X-Kinetto-Preview-Error', String(err.message).slice(0, 100));
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(html);
};
