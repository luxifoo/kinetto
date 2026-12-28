const postsRef = collection(db, 'artifacts', appId, 'public', 'data', 'posts');
const subsRef = collection(db, 'artifacts', appId, 'public', 'data', 'subkinettos');
const rich = (tag, text, className = '') => {
  const node = el(tag, { className });
  linkify(node, String(text || ''));
  return node;
};
const card = (title, ...kids) => el('div', { className: 'card' }, el('b', { textContent: title }), ...kids);
const tall = (title, sub, ...controls) => el('div', { className: 'regular-ass-normal-blue-box tall' }, el('div', {}, el('p', { className: 'register-field-title', textContent: title }), el('p', { className: 'register-field-subtext', textContent: sub })), ...controls);
const chunky = control => Object.assign(control, { className: 'register-chunky-input' });
const allSubs = () => docsOf(subsRef);
const visible = (posts, subs) => posts.filter(x => !shadowed(x.uid) && !subs.some(k => k.name === x.sub && k.type === 'private' && k.ownerUid !== me()?.uid));
const nothing = () => el('p', { className: 'empty-posts-msg', textContent: 'there seems to be nothing here' });
const SORTS = ['hot', 'new', 'rising', 'controversial', 'top'];
const docsOf = async q => (await getDocs(q)).docs.map(d => ({ ...d.data(), id: d.id }));
const score = x => (x.up?.length || 0) - (x.down?.length || 0);
const hours = x => (Date.now() - x.createdAt) / 3600000;

function sortPosts(posts, sort) {
  const rank = {
    hot: x => Math.sign(score(x)) * Math.log10(Math.max(Math.abs(score(x)), 1)) + x.createdAt / 45000000,
    new: x => x.createdAt,
    rising: x => (score(x) + 1) / (hours(x) + 2),
    controversial: x => Math.min(x.up?.length || 0, x.down?.length || 0),
    top: score
  }[sort];
  return posts.filter(x => sort !== 'rising' || hours(x) < 24).sort((a, b) => rank(b) - rank(a) || b.createdAt - a.createdAt);
}

const commentsRef = collection(db, 'artifacts', appId, 'public', 'data', 'comments');
const postUrl = id => /^(?=[a-z]*\d)[a-z0-9]{7}$/.test(id) ? '/' + id : '/post/' + id;
const isMod = info => isAdmin() || Boolean(me() && info && (info.ownerUid === me().uid || info.mods?.includes(me().uid)));
let mySaved = [];
let myHidden = [];

function voter(ref_, x) {
  const count = el('span');
  const up = el('button', { type: 'button', textContent: '▲', ariaLabel: 'upvote' });
  const down = el('button', { type: 'button', textContent: '▼', ariaLabel: 'downvote' });
  const paint = () => {
    count.textContent = score(x);
    up.classList.toggle('on', Boolean(x.up?.includes(me()?.uid)));
    down.classList.toggle('on', Boolean(x.down?.includes(me()?.uid)));
  };
  const vote = (key, other) => async () => {
    if (!me()) return window.kinettoApplyCleanRoute('/login');
    const id = me().uid;
    const had = x[key]?.includes(id);
    try {
      await updateDoc(ref_, { [key]: had ? arrayRemove(id) : arrayUnion(id), [other]: arrayRemove(id) });
      x[key] = (x[key] || []).filter(v => v !== id).concat(had ? [] : [id]);
      x[other] = (x[other] || []).filter(v => v !== id);
      paint();
    } catch (err) { alert(err.message); }
  };
  up.onclick = vote('up', 'down');
  down.onclick = vote('down', 'up');
  paint();
  return el('div', { className: 'votes' }, up, count, down);
}

function toggleBtn(key, id, on, off) {
  let active = (key === 'saved' ? mySaved : myHidden).includes(id);
  const b = btn(active ? off : on, async () => {
    if (!me()) return window.kinettoApplyCleanRoute('/login');
    await save({ [key]: active ? arrayRemove(id) : arrayUnion(id) });
    active = !active;
    const list = (key === 'saved' ? mySaved : myHidden).filter(v => v !== id).concat(active ? [id] : []);
    if (key === 'saved') mySaved = list;
    else myHidden = list;
    b.textContent = active ? off : on;
  });
  return b;
}

const byline = (x, author) => el('div', { className: 'meta' }, `submitted ${since(x.createdAt)} ago by `, nameTag(x.uid, author), ' to ', x.sub ? link('/k/' + x.sub, 'k/' + x.sub) : 'self');
const reveal = (node, name) => {
  node.classList.add(name);
  node.addEventListener('click', event => {
    if (!node.classList.contains(name)) return;
    event.preventDefault();
    event.stopPropagation();
    node.classList.remove(name);
  });
  return node;
};

function postCard(x, author) {
  const title = link(postUrl(x.id), (x.spoiler ? '[spoiler] ' : '') + x.title);
  title.className = 'title';
  const thumb = x.media && !x.isVideo && el('img', { src: x.media, className: 'thumb' + (x.blur || x.spoiler ? ' blurred' : ''), alt: '' });
  return el('div', { className: 'post' }, voter(doc(postsRef, x.id), x), thumb,
    el('div', {}, title, byline(x, author),
      el('div', { className: 'actions' }, link(postUrl(x.id), `${x.commentCount || 0} comments`), toggleBtn('saved', x.id, 'save', 'unsave'))));
}

function composer(label, start, onSave) {
  const text = el('textarea', { maxLength: 10000, value: start });
  return el('div', { className: 'comment-box' }, text, btn(label, async () => {
    if (!me()) return window.kinettoApplyCleanRoute('/login');
    if (text.value.trim()) await onSave(text.value.trim());
  }));
}

function commentNode(c, all, names, post, info) {
  const slot = el('div');
  const mine = me()?.uid === c.uid;
  const fold = el('button', { type: 'button', textContent: '[–]' });
  const node = el('div', { className: 'comment' },
    el('div', { className: 'meta' }, fold, ' ', nameTag(c.uid, c.deleted ? '' : names[c.uid]), ` · ${score(c)} points · ${since(c.createdAt)} ago${c.edited ? ' · edited' : ''}`),
    el('div', { className: 'post' }, voter(doc(commentsRef, c.id), c), el('div', {},
      rich('div', c.deleted ? '[deleted]' : c.text, 'post-body'),
      el('div', { className: 'actions' },
        !c.deleted && btn('reply', () => slot.replaceChildren(composer('reply', '', text => addComment(post, c.id, text)))),
        !c.deleted && (mine || isAdmin()) && btn('edit', () => slot.replaceChildren(composer('save edit', c.text, async text => { await updateDoc(doc(commentsRef, c.id), { text, edited: true }); await render(); }))),
        !c.deleted && (mine || isMod(info)) && btn('delete', async () => {
          if (!confirm('delete this comment?')) return;
          await updateDoc(doc(commentsRef, c.id), { text: '', deleted: true });
          await render();
        })))),
    slot,
    ...sortPosts(all.filter(x => x.parent === c.id && !shadowed(x.uid)), 'top').map(x => commentNode(x, all, names, post, info)));
  fold.onclick = () => { fold.textContent = node.classList.toggle('folded') ? '[+]' : '[–]'; };
  return node;
}

async function addComment(post, parent, text) {
  await addDoc(commentsRef, { postId: post.id, parent, uid: me().uid, text, createdAt: Date.now(), up: [me().uid], down: [] });
  await updateDoc(doc(postsRef, post.id), { commentCount: increment(1) });
  const target = parent ? (await getDoc(doc(commentsRef, parent))).data()?.uid : post.uid;
  if (target) await notify(target, parent ? 'replied to your comment' : 'commented on your post', postUrl(post.id));
  await render();
}

async function namesFor(items) {
  const names = {};
  await Promise.all([...new Set(items.map(x => x.uid))].map(async id => { people[id] ??= await load(id); names[id] = people[id]?.username; }));
  return names;
}

const sideButton = (label, route) => {
  const b = el('button', { type: 'button', className: 'sidebar-action-btn', textContent: label });
  b.onclick = () => window.kinettoApplyCleanRoute(route);
  return b;
};

async function subPanel(info) {
  if (!info) return [];
  const joined = me() && (await load(me().uid))?.subs?.includes(info.name);
  const mods = [info.ownerUid, ...(info.mods || [])];
  const names = await namesFor(mods.map(uid => ({ uid })));
  const join = btn(joined ? 'leave' : 'join', async () => {
    if (!me()) return window.kinettoApplyCleanRoute('/login');
    await save({ subs: joined ? arrayRemove(info.name) : arrayUnion(info.name) });
    await renderTopbar();
    await render();
  });
  join.className = joined ? 'leave-btn' : 'follow-btn';
  const tools = el('div');
  const edit = () => {
    const text = el('textarea', { value: info.sidebar || '' });
    const mod = input('text', '', 'username to add as mod');
    tools.replaceChildren(text, btn('save sidebar', async () => { await updateDoc(doc(subsRef, info.name), { sidebar: text.value.trim() }); await render(); }),
      mod, btn('add mod', async () => {
        const other = await byName(mod.value.trim());
        if (!other) throw new Error('user not found');
        await updateDoc(doc(subsRef, info.name), { mods: arrayUnion(other.uid) });
        await render();
      }));
  };
  const bannerFile = input('file');
  bannerFile.onchange = async () => {
    try {
      await updateDoc(doc(subsRef, info.name), { banner: await storeImage(bannerFile.files[0], 'subbanners') });
      await render();
    } catch (err) { alert(err.message); }
  };
  return [sideButton('Submit a post', '/submit'),
    el('h2', {}, link('/k/' + info.name, 'k/' + info.name)),
    el('b', { textContent: info.title || info.name }),
    rich('div', info.description, 'post-body'), join,
    rich('div', info.sidebar, 'post-body'), el('hr'),
    el('div', { className: 'meta' }, 'created by ', names[info.ownerUid] ? link('/u/' + names[info.ownerUid], names[info.ownerUid]) : '[deleted]', ` · a community for ${since(info.createdAt)}`),
    isMod(info) && el('div', { className: 'actions' }, btn('mod tools', edit)), isMod(info) && el('label', { className: 'meta' }, 'banner: ', bannerFile), tools,
    sideButton('Create your own subkinetto', '/subkinettos/create'),
    el('div', { className: 'ad-box' }), el('p', { className: 'ad-label' }, link('/ads/submit', '[submit your ad here]')),
    card('moderators', ...mods.map(id => el('div', {}, names[id] ? link('/u/' + names[id], 'u/' + names[id]) : '[deleted]')))].filter(Boolean);
}

async function postPage(id, subs) {
  const snap = await getDoc(doc(postsRef, id));
  if (!snap.exists()) return { nodes: [], side: [] };
  const x = { ...snap.data(), id };
  const info = subs.find(k => k.name === x.sub);
  if (!visible([x], subs).length) return { nodes: [el('p', { textContent: 'this subkinetto is private' })], side: [] };
  lastSub = x.sub;
  const all = await docsOf(query(commentsRef, where('postId', '==', id)));
  const names = await namesFor([x, ...all]);
  const mine = me()?.uid === x.uid;
  const power = mine || isMod(info);
  const slot = el('div');
  const body = x.body && rich('div', x.body, 'post-body');
  if (body && x.spoiler) reveal(body, 'spoiler');
  const media = x.media && el(x.isVideo ? 'video' : 'img', { src: x.media, controls: true, alt: '' });
  if (media && (x.blur || x.spoiler)) reveal(media, 'blurred');
  const flag = (key, label) => btn(x[key] ? 'un' + label : label, async () => { await updateDoc(doc(postsRef, id), { [key]: !x[key] }); await render(); });
  const box_ = composer('comment', '', text => addComment(x, '', text));
  const article = el('div', { className: 'post' }, voter(doc(postsRef, id), x), el('div', {},
    rich('b', (x.spoiler ? '[spoiler] ' : '') + x.title, 'title'), byline(x, names[x.uid]), body, media,
    /^https?:\/\//.test(x.link) && rich('div', x.link),
    el('div', { className: 'actions' },
      btn('comment', () => box_.querySelector('textarea').focus()),
      (mine || isAdmin()) && btn('edit', () => slot.replaceChildren(composer('save edit', x.body || '', async text => { await updateDoc(doc(postsRef, id), { body: text }); await render(); }))),
      toggleBtn('saved', id, 'save', 'unsave'),
      toggleBtn('hidden', id, 'hide', 'unhide'),
      power && btn('delete', async () => {
        if (!confirm('delete this post?')) return;
        await deleteDoc(doc(postsRef, id));
        window.kinettoApplyCleanRoute('/home');
      }),
      power && flag('spoiler', 'spoiler'),
      power && flag('blur', 'blur')),
    slot));
  const comments = sortPosts(all.filter(c => !c.parent && !shadowed(c.uid)), 'top').map(c => commentNode(c, all, names, x, info));
  const total = (x.up?.length || 0) + (x.down?.length || 0);
  const short = location.origin + postUrl(id);
  const stats = el('div', { className: 'blue-card' },
    el('div', { textContent: `this post was submitted on ${new Date(x.createdAt).toLocaleDateString()}` }),
    el('div', {}, el('span', { className: 'big', textContent: score(x) }), ` points (${total ? Math.round((x.up?.length || 0) / total * 100) : 0}% upvoted)`),
    el('div', { className: 'short' }, 'shortlink:', el('input', { readOnly: true, value: short, ariaLabel: 'shortlink' }), btn('copy', () => navigator.clipboard.writeText(short))));
  const panel = info ? (await subPanel(info)).slice(1) : [];
  return { nodes: [article, box_, el('b', { textContent: `${all.length} comments` }), ...comments], side: [stats, sideButton('Submit a post', '/submit'), sideButton('Create your own subkinetto', '/subkinettos/create'), ...panel.filter(n => n.textContent !== 'Create your own subkinetto')] };
}

async function postList(posts, sort) {
  const names = await namesFor(posts);
  return sortPosts([...posts], sort).map(x => postCard(x, names[x.uid]));
}

async function formNodes(route) {
  if (/^\/(admin|messages|notifications|ads)(\/|$)/.test(route)) return extraPage(route);
  if (route === '/about') return [el('p', { textContent: "kinetto is a website where you can post things. that's pretty much about it." })];
  if (!me()) return [el('p', {}, link('/login', 'log in'), ' first')];
  if (route === '/subkinettos/create') {
    const name = chunky(input('text'));
    const title = chunky(input('text'));
    const about = chunky(el('textarea', { maxLength: 500 }));
    const sidebar = chunky(el('textarea', { maxLength: 5000 }));
    const rules = chunky(el('textarea', { maxLength: 1000 }));
    const type = chunky(el('select', {}, el('option', { textContent: 'public' }), el('option', { textContent: 'private' })));
    return [el('div', { className: 'register-stack' },
      tall('name', '3 to 21 letters, numbers or _ (this is your k/name and it sticks)', name),
      tall('title', 'shown at the top of your subkinetto', title),
      tall('description', 'what is it for?', about),
      tall('sidebar text', 'rules, links, whatever goes on the side', sidebar),
      tall('submission text', 'shown to people while they write a post', rules),
      tall('type', 'private means only you can see and post for now', type),
      btn('create', async () => {
        const id = name.value.trim().toLowerCase();
        if (!/^[a-z0-9_]{3,21}$/.test(id)) throw new Error('name needs 3 to 21 letters, numbers or _');
        if ((await getDoc(doc(subsRef, id))).exists()) throw new Error('that name is taken');
        await setDoc(doc(subsRef, id), { name: id, title: title.value.trim() || id, description: about.value.trim(), sidebar: sidebar.value.trim(), submitText: rules.value.trim(), type: type.value, ownerUid: me().uid, createdAt: Date.now() });
        await save({ subs: arrayUnion(id) });
        await renderTopbar();
        window.kinettoApplyCleanRoute('/k/' + id);
      }))];
  }
  const title = chunky(input('text'));
  title.maxLength = 300;
  const body = chunky(el('textarea', { maxLength: 10000 }));
  const file = chunky(el('input', { type: 'file', accept: 'image/*,video/*' }));
  const where_ = chunky(input('text', lastSub, 'leave empty to post on your profile'));
  const note = el('div');
  const showNote = async () => {
    const id = where_.value.trim().toLowerCase().replace(/^k\//, '');
    const info = /^[a-z0-9_]+$/.test(id) ? (await getDoc(doc(subsRef, id))).data() : null;
    note.replaceChildren(info?.submitText ? rich('div', info.submitText, 'post-body') : '');
  };
  where_.onchange = showNote;
  showNote();
  const submit = btn('submit post', async () => {
    if (!title.value.trim()) throw new Error('add a title');
    const id = where_.value.trim().toLowerCase().replace(/^k\//, '');
    if (id) {
      const info = /^[a-z0-9_]+$/.test(id) && (await getDoc(doc(subsRef, id))).data();
      if (!info) throw new Error('that subkinetto does not exist');
      if (info.type === 'private' && info.ownerUid !== me().uid) throw new Error('that subkinetto is private');
    }
    const chosen = file.files[0];
    if (chosen && (!/^(image|video)\//.test(chosen.type) || chosen.size > 20e6)) throw new Error('images or video only, 20MB max');
    submit.disabled = true;
    try {
      const post = { sub: id, title: title.value.trim(), body: body.value.trim(), uid: me().uid, createdAt: Date.now(), up: [me().uid], down: [] };
      if (chosen) {
        const target = ref(storage, `users/${me().uid}/posts/${Date.now()}`);
        await uploadBytes(target, chosen);
        post.media = await getDownloadURL(target);
        post.isVideo = chosen.type.startsWith('video/');
      }
      let code;
      do { code = Array.from(crypto.getRandomValues(new Uint32Array(7)), n => 'abcdefghijklmnopqrstuvwxyz0123456789'[n % 36]).join(''); }
      while (!/\d/.test(code) || (await getDoc(doc(postsRef, code))).exists());
      await setDoc(doc(postsRef, code), post);
      window.kinettoApplyCleanRoute('/' + code);
    } finally { submit.disabled = false; }
  });
  return [el('div', { className: 'register-stack' },
    tall('title', 'required', title),
    tall('text', 'u/name and k/name turn into links', body),
    tall('image or video', '20MB max', file),
    tall('where to post', 'type a subkinetto name', where_, note),
    submit)];
}

let lastSub = '';
let feedTurn = 0;
async function renderTopbar() {
  try {
    await auth.authStateReady();
    const subs = await allSubs();
    const mine = me() ? (await load(me().uid))?.subs || [] : [];
    $('mySubs').replaceChildren(...(mine.length ? mine.map(n => link('/k/' + n, 'k/' + n)) : ['none followed yet']));
    const random = subs.filter(k => k.type !== 'private').sort(() => Math.random() - 0.5).slice(0, 12);
    $('randomSubs').replaceChildren(...random.map(k => link('/k/' + k.name, k.name)));
    const here = document.body.dataset.route.split('/').slice(0, 3).join('/');
    $('randomSubs').querySelectorAll('a').forEach(a => a.classList.toggle('on', a.dataset.route === here));
  } catch (err) { console.error(err); }
}

async function searchNodes(term) {
  const needle = term.toLowerCase();
  const has = (...values) => values.some(v => String(v || '').toLowerCase().includes(needle));
  const [subs, people, posts] = await Promise.all([allSubs(), docsOf(usersRef), docsOf(postsRef)]);
  const foundSubs = subs.filter(k => k.type !== 'private' && has(k.name, k.title, k.description));
  const foundPeople = people.filter(u => u.username && has(u.username, u.displayName));
  const foundPosts = await postList(visible(posts, subs).filter(x => has(x.title, x.body)), 'top');
  return [el('h3', { textContent: `results for "${term}"` }),
    card('subkinettos', ...(foundSubs.length ? foundSubs.map(k => el('div', {}, link('/k/' + k.name, 'k/' + k.name))) : ['none'])),
    card('users', ...(foundPeople.length ? foundPeople.map(u => el('div', {}, link('/u/' + u.username, 'u/' + u.username))) : ['none'])),
    el('h3', { textContent: 'posts' }), ...(foundPosts.length ? foundPosts : [nothing()])];
}

async function feedPosts(subs) {
  const scope = document.body.dataset.scope;
  const posts = visible(await docsOf(postsRef), subs);
  if (scope === 'all') return posts;
  if (scope === 'popular') return posts.filter(x => score(x) > 1);
  if (scope === 'users') return posts.filter(x => !x.sub);
  const uid = me()?.uid;
  if (scope === 'home') {
    const followed = uid ? (await load(uid))?.subs || [] : [];
    return followed.length ? posts.filter(x => followed.includes(x.sub) || x.uid === uid) : posts;
  }
  if (!uid) return [];
  if (scope === 'mod') return posts.filter(x => subs.some(k => k.name === x.sub && k.ownerUid === uid));
  if (scope === 'following') {
    const ids = (await rels('from', uid, 'follow')).map(x => x.to);
    return posts.filter(x => ids.includes(x.uid));
  }
  const [a, b] = await Promise.all([rels('from', uid, 'friend'), rels('to', uid, 'friend')]);
  const ids = [...a.map(x => x.to), ...b.map(x => x.from)];
  return posts.filter(x => ids.includes(x.uid));
}

async function subPage(name, subs) {
  const info = subs.find(k => k.name === name);
  if (!info) return { nodes: [], side: [] };
  lastSub = name;
  if (info.type === 'private' && info.ownerUid !== me()?.uid) return { nodes: [el('p', { textContent: 'this subkinetto is private' })], side: [] };
  const cards = await postList(await docsOf(query(postsRef, where('sub', '==', name))), document.body.dataset.sort);
  return { nodes: [info.banner && el('img', { src: info.banner, className: 'sub-banner', alt: '' }), ...(cards.length ? cards : [nothing()])].filter(Boolean), side: await subPanel(info) };
}

async function renderFeed(route) {
  const head = route.split('/')[1];
  const isPost = head === 'post' || /^(?=[a-z]*\d)[a-z0-9]{7}$/.test(head);
  const mine = ++feedTurn;
  $('sideExtra').replaceChildren();
  $('sideDefault').style.display = '';
  $('kinettoInfoBanner').style.display = ['home', ...SORTS].includes(head) ? '' : 'none';
  if (!isPost && !['k', 'search', 'home', 'popular', 'all', 'mod', 'friends', 'following', 'users', ...SORTS].includes(head)) return;
  const feed = $('feed');
  const empty = $('emptyPostsMsg');
  feed.replaceChildren();
  empty.style.display = 'none';
  try {
    await auth.authStateReady();
    const data = me() ? (await load(me().uid)) || {} : {};
    mySaved = data.saved || [];
    myHidden = data.hidden || [];
    let result;
    if (head === 'search') {
      result = { nodes: await searchNodes(decodeURIComponent(route.slice(8))) };
    } else {
      const subs = await allSubs();
      if (isPost) result = await postPage(head === 'post' ? route.split('/')[2] : head, subs);
      else if (head === 'k') result = await subPage(route.split('/')[2].toLowerCase(), subs);
      else result = { nodes: await postList((await feedPosts(subs)).filter(x => !data.hidden?.includes(x.id)), document.body.dataset.sort) };
    }
    if (mine !== feedTurn) return;
    feed.replaceChildren(...result.nodes);
    empty.style.display = result.nodes.length ? 'none' : '';
    if (result.side?.length) {
      $('sideDefault').style.display = 'none';
      $('sideExtra').replaceChildren(...result.side);
    }
    $('sideExtra').classList.add('side-compact');
    showNotices();
    fillAds();
  } catch (err) {
    feed.textContent = 'could not load: ' + err.message;
  }
}

$('searchForm').addEventListener('submit', event => {
  event.preventDefault();
  const term = $('searchInput').value.trim();
  if (term) window.kinettoApplyCleanRoute('/search/' + encodeURIComponent(term));
});

let turn = 0;
async function render() {
  const route = document.body.dataset.route || '/hot';
  renderFeed(route);
  const isForm = /^\/(submit|subkinettos|about|admin|messages|notifications|ads)(\/|$)/.test(route);
  const view = isForm ? $('kinettoFormView') : route.startsWith('/u/') ? $('kinettoUserView') : route.startsWith('/prefs') ? $('kinettoPrefsView') : null;
  const mine = ++turn;
  if (!view) return;
  try {
    await auth.authStateReady();
    const nodes = isForm ? await formNodes(route) : view.id === 'kinettoUserView' ? await profile(route)
      : me() ? await prefs(route, (await load(me().uid)) || {})
      : [el('p', {}, link('/login', 'log in'), ' to see your preferences')];
    if (mine === turn) view.replaceChildren(...nodes);
  } catch (err) {
    view.textContent = 'could not load: ' + err.message;
  }
}
window.addEventListener('kroute', render);

async function afterSignup(uid) {
  try {
    const country = (await (await fetch('https://ipapi.co/country_name/')).text()).trim();
    if (country.length < 60) await setDoc(userRef(uid), { country }, { merge: true });
  } catch (err) {}
  if (inviter && await load(inviter)) {
    await setDoc(userRef(uid), { invitedBy: inviter }, { merge: true });
    await relate('friend', inviter, uid);
  }
}
if (inviter) load(inviter).then(p => p && $('inviteNote').replaceChildren(p.username + ' invited you to join!'));

onAuthStateChanged(auth, async user => {
  renderTopbar();
  if (!user) { background(''); return render(); }
    let data = await load(user.uid);
  if (!data && user.displayName && Date.now() - new Date(user.metadata.creationTime) > 60000) {
    data = { uid: user.uid, username: user.displayName, usernameLower: user.displayName.toLowerCase(), displayName: user.displayName, email: user.email, color: colorFor(user.uid), points: 0, createdAt: new Date(user.metadata.creationTime).toISOString() };
    await save(data);
  }
  if (data) {
    background(data.bg);
    await save({ lastLogin: Date.now(), lastSeen: Date.now() });
  }
  render();
});
setInterval(() => { if (me() && !document.hidden) updateDoc(userRef(me().uid), { lastSeen: Date.now() }).catch(() => {}); }, 60000);
