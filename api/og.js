let BASE = '';

const plain = doc => Object.fromEntries(Object.entries(doc?.fields || {}).map(([key, value]) => [key, Object.values(value)[0]]));
const get = async (folder, id) => {
  const response = await fetch(`${BASE}/${folder}/${encodeURIComponent(id)}`);
  return response.ok ? plain(await response.json()) : null;
};
const findUser = async name => {
  const response = await fetch(`${BASE}:runQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'users' }], where: { fieldFilter: { field: { fieldPath: 'usernameLower' }, op: 'EQUAL', value: { stringValue: name.toLowerCase() } } }, limit: 1 } })
  });
  const rows = response.ok ? await response.json() : [];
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
    return { title: post.title, description: (post.body || (post.sub ? 'posted in k/' + post.sub : 'a post on kinetto')).slice(0, 200), image: post.isVideo ? null : post.media };
  }
  if (type === 'k') {
    const sub = await get('subkinettos', id.toLowerCase());
    if (!sub || sub.type === 'private') return null;
    return { title: 'k/' + sub.name, description: sub.description || sub.title, image: sub.banner };
  }
  const user = await findUser(id);
  if (!user || await hidden(user.uid)) return null;
  return { title: 'u/' + user.username, description: user.isPrivate ? 'a private profile on kinetto' : user.bio || 'a kinettor', image: user.isPrivate ? null : user.avatar };
}

module.exports = async (req, res) => {
  const { type, id } = req.query;
  const config = await (await fetch(`https://${req.headers.host}/js/firebase-config.js`)).text();
  const project = config.match(/"projectId": "([^"]+)"/)?.[1];
  BASE = `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents/artifacts/kinettonet/public/data`;
  const page = await fetch(`https://${req.headers.host}/`);
  let html = await page.text();
  try {
    const info = id ? await describe(type, id) : null;
    if (info) {
      const set = (property, value) => {
        if (value) html = html.replace(new RegExp(`(<meta property="og:${property}" content=")[^"]*(")`), (all, a, b) => a + escape(value) + b);
      };
      set('title', info.title);
      set('description', info.description);
      set('image', info.image);
      html = html.replace(/<title>[^<]*<\/title>/, () => `<title>${escape(info.title)} | kinetto</title>`);
    }
  } catch (err) {
    console.error(err);
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.status(200).send(html);
};
