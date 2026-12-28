const userRef = uid => doc(db, 'artifacts', appId, 'public', 'data', 'users', uid);
const usersRef = collection(db, 'artifacts', appId, 'public', 'data', 'users');
const relRef = collection(db, 'artifacts', appId, 'public', 'data', 'relations');
const relDoc = (type, a, b) => doc(relRef, `${type}_${a}_${b}`);
const storage = getStorage(app);
const inviter = new URLSearchParams(location.search).get('ref');
const me = () => auth.currentUser;
const save = data => setDoc(userRef(me().uid), data, { merge: true });
const load = async uid => (await getDoc(userRef(uid))).data();
const byName = async name => (await getDocs(query(usersRef, where('usernameLower', '==', name.toLowerCase())))).docs[0]?.data();
const rels = async (field, uid, type) => (await getDocs(query(relRef, where(field, '==', uid)))).docs.map(d => d.data()).filter(r => r.type === type);
const relate = (type, a, b) => setDoc(relDoc(type, a, b), { type, from: a, to: b });
const unrelate = (type, a, b) => deleteDoc(relDoc(type, a, b));
const FONTS = ['Verdana', 'Arial', 'Georgia', 'Times New Roman', 'Courier New', 'Comic Sans MS', 'Trebuchet MS'];
const FIELDS = ['occupations', 'companies', 'schools', 'interests & hobbies', 'favorite movies & tv shows', 'favorite music', 'favorite books'];

function el(tag, props, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter(k => k !== null && k !== undefined && k !== false));
  return node;
}
function btn(label, action) {
  const b = el('button', { type: 'button', textContent: label });
  b.onclick = async () => {
    try { await action(); } catch (err) { alert(err.message); }
  };
  return b;
}
const input = (type, value = '', placeholder = '') => el('input', type === 'file' ? { type, accept: 'image/*' } : { type, value, placeholder });
const row = (label, sub, ...controls) => el('div', { className: 'pref-row' }, el('b', { textContent: label }), el('div', {}, ...controls, el('small', { textContent: sub })));
const field = (title, sub, control) => el('div', { className: 'regular-ass-normal-blue-box' }, el('div', {}, el('p', { className: 'register-field-title', textContent: title }), el('p', { className: 'register-field-subtext', textContent: sub })), Object.assign(control, { className: 'register-chunky-input' }));
const stack = (title, ...kids) => el('div', { className: 'field-stack' }, el('h3', { textContent: title }), ...kids);
const section = (title, open, ...kids) => el('details', { className: 'edit-section', open }, el('summary', { textContent: title }), el('div', { className: 'edit-body' }, ...kids));
function since(value) {
  const days = Math.max(0, Math.floor((Date.now() - new Date(value || Date.now())) / 86400000));
  const [n, unit] = days < 1 ? [0, 'day'] : days < 30 ? [days, 'day'] : days < 365 ? [Math.floor(days / 30), 'month'] : [Math.floor(days / 365), 'year'];
  return n ? `${n} ${unit}${n === 1 ? '' : 's'}` : 'less than a day';
}
const box = (title, ...kids) => el('div', { className: 'blue-card' }, el('p', { className: 'register-field-title', textContent: title }), ...kids);
const link = (route, label) => {
  const a = el('a', { href: route, textContent: label });
  a.dataset.route = route;
  return a;
};

async function upload(file, kind) {
  if (!file.type.startsWith('image/') || file.size > 5e6) throw new Error('images only, 5MB max');
  const target = ref(storage, `users/${me().uid}/${kind}`);
  await uploadBytes(target, file);
  await save({ [kind]: await getDownloadURL(target) });
}
const picker = kind => {
  const f = input('file');
  f.onchange = async () => {
    try { await upload(f.files[0], kind); await render(); } catch (err) { alert(err.message); }
  };
  return f;
};
const reauth = password => reauthenticateWithCredential(me(), EmailAuthProvider.credential(me().email, password));
const background = url => { document.body.style.backgroundImage = url ? `url(${JSON.stringify(url)})` : ''; document.body.classList.toggle('has-bg', Boolean(url)); };

async function userList(title, ids, label, action) {
  const people = await Promise.all(ids.map(async id => [id, await load(id)]));
  return box(title, ...(people.length ? people.map(([id, p]) => el('div', {}, p ? link('/u/' + p.username, p.username) : 'deleted user', ' ', btn(label, async () => { await action(id); await render(); }))) : ['nobody yet']));
}

async function sendRequest(uid) {
  if (uid === me().uid) throw new Error("that's you");
  if ((await rels('from', uid, 'block')).some(r => r.to === me().uid)) throw new Error('you cannot add this user');
  await relate('request', me().uid, uid);
  await notify(uid, 'sent you a friend request', '/prefs/friends');
}

async function prefs(route, data) {
  const uid = me().uid;
  const tab = route.split('/')[2] || 'account';
  if (tab === 'account') {
    const place = input('text', data.country || '');
    return [row('location', 'the country shown on your profile', place),
      btn('save', async () => { await save({ country: place.value.trim() }); alert('saved'); })];
  }
  if (tab === 'privacy') {
    const toggle = (key, label, sub, text) => {
      const c = input('checkbox');
      c.checked = data[key] ?? key === 'editLogs';
      c.onchange = () => save({ [key]: c.checked });
      return row(label, sub, el('label', {}, c, ' ' + text));
    };
    return [toggle('isPrivate', 'private profile', 'profiles are public by default', 'make my profile private'), toggle('editLogs', 'edit logs', 'on by default', 'keep edit logs on my posts')];
  }
  if (tab === 'appearance') {
    const sub = el('div', { className: 'sub-tabs' }, link('/prefs/appearance', 'general'), link('/prefs/appearance/profile', 'profile'));
    if (!route.endsWith('/profile')) {
      return [sub, row('theme', 'more coming soon', el('select', {}, el('option', { textContent: 'kinetto kin' }))),
        row('background image', 'replaces the page background', picker('bg'), btn('remove', async () => { await save({ bg: '' }); background(''); }))];
    }
    const font = el('select', {}, ...FONTS.map(f => el('option', { textContent: f })));
    font.value = data.font || 'Verdana';
    const color = input('color', data.fontColor || '#111111');
    const bio = el('textarea', { maxLength: 500, value: data.bio || '' });
    const bgColor = input('color', data.profileBgColor || '#ffffff');
    const areas = FIELDS.map(f => [f, el('textarea', { maxLength: 300, value: data.details?.[f] || '' })]);
    const linkList = el('div');
    const addLink = value => {
      if (linkList.children.length >= 10) return;
      const i = input('url', value, 'https://');
      const line = el('div', {}, i, ' ');
      line.append(btn('remove', () => line.remove()));
      linkList.append(line);
    };
    (data.links?.length ? data.links : ['']).forEach(addLink);
    const group = (title, names) => section(title, false, ...areas.filter(([f]) => names.includes(f)).map(([f, i]) => row(f, '', i)));
    return [sub,
      section('pictures', true, row('profile picture', 'images up to 5MB', picker('avatar')), row('banner', 'spans the top of your profile', picker('banner'))),
      section('background', false,
        row('background image', 'only shows on your profile page', picker('profileBg'), btn('remove image', async () => { await save({ profileBg: '' }); alert('removed'); })),
        row('background color', 'shows when there is no image', bgColor)),
      section('text style', false, row('font', '', font), row('font color', '', color)),
      section('about you', true, row('bio', 'up to 500 characters', bio), ...areas.slice(0, 4).map(([f, i]) => row(f, '', i))),
      group('favorites', FIELDS.slice(4)),
      section('links', false, linkList, btn('add link', () => addLink(''))),
      btn('save profile', async () => {
        const links = [...linkList.querySelectorAll('input')].map(i => i.value.trim()).filter(v => /^https?:\/\//.test(v));
        await save({ bio: bio.value.trim(), profileBgColor: bgColor.value, font: font.value, fontColor: color.value, details: Object.fromEntries(areas.map(([f, i]) => [f, i.value.trim()])), links });
        alert('saved');
      })];
  }
  if (tab === 'friends') {
    const name = input('text', '', 'username');
    const invite = input('text', `${location.origin}/register?ref=${uid}`);
    invite.readOnly = true;
    const [incoming, sent, a, b] = await Promise.all([rels('to', uid, 'request'), rels('from', uid, 'request'), rels('from', uid, 'friend'), rels('to', uid, 'friend')]);
    return [
      box('add a friend', name, btn('add', async () => {
        const other = await byName(name.value.trim());
        if (!other) throw new Error('user not found');
        await sendRequest(other.uid);
        await render();
      })),
      box('refer a friend', invite, btn('copy', () => navigator.clipboard.writeText(invite.value))),
      await userList('requests for you', incoming.map(r => r.from), 'accept', async id => { await relate('friend', id, uid); await unrelate('request', id, uid); }),
      await userList('sent requests', sent.map(r => r.to), 'revoke', id => unrelate('request', uid, id)),
      await userList('friends', [...a.map(r => r.to), ...b.map(r => r.from)], 'unfriend', async id => { await unrelate('friend', uid, id); await unrelate('friend', id, uid); })
    ];
  }
  if (tab === 'blocked') {
    const blocked = await rels('from', uid, 'block');
    return [await userList('blocked users', blocked.map(r => r.to), 'unblock', id => unrelate('block', uid, id))];
  }
  if (tab === 'delete') {
    const pass = input('password', '', 'current password');
    return [box('delete account', pass, btn('delete account', async () => {
      await reauth(pass.value);
      if (!confirm('are you sure? this cannot be undone.')) return;
      await deleteDoc(userRef(uid));
      await deleteUser(me());
      window.kinettoApplyCleanRoute('/hot');
    }))];
  }
  const pw1 = input('password', '', 'current password');
  const email = input('email', me().email);
  const pw2 = input('password', '', 'current password');
  const next = input('password', '', 'new password');
  const again = input('password', '', 'verify new password');
  const username = input('text', data.username || '');
  const display = input('text', data.displayName || '');
  return [
    stack('update your email',
      field('current password', 'required', pw1),
      field(`email (${me().emailVerified ? 'verified' : 'unverified'})`, 'where we contact you', email),
      btn('save', async () => { await reauth(pw1.value); await verifyBeforeUpdateEmail(me(), email.value.trim()); alert('check your new email to confirm'); }),
      ),
    stack('update your password',
      field('current password', 'required', pw2),
      field('new password', 'at least 6 characters', next),
      field('verify new password', 'type it one more time', again),
      btn('save', async () => {
        if (next.value !== again.value) throw new Error('new passwords do not match');
        await reauth(pw2.value); await updatePassword(me(), next.value); alert('password updated');
      })),
    stack('username and display name',
      field('username', 'letters, numbers, _ and -', username),
      field('display name', 'the name shown on your profile', display),
      btn('save', async () => {
      const name = username.value.trim();
      if (!/^[A-Za-z0-9_-]+$/.test(name)) throw new Error('letters, numbers, _ and - only');
      const taken = await byName(name);
      if (taken && taken.uid !== uid) throw new Error('username taken');
      await save({ username: name, usernameLower: name.toLowerCase(), displayName: display.value.trim() || name });
      await updateProfile(me(), { displayName: name });
      location.reload();
    }))
  ];
}

async function profile(route) {
  const p = await byName(decodeURIComponent(route.split('/')[2]));
  if (p) people[p.uid] = p;
  if (!p || shadowed(p.uid)) return [el('p', { className: 'empty-posts-msg', textContent: 'there seems to be nothing here' })];
  const mine = me()?.uid === p.uid;
  const [followers, a, b] = await Promise.all([rels('to', p.uid, 'follow'), rels('from', p.uid, 'friend'), rels('to', p.uid, 'friend')]);
  const friends = [...a.map(r => r.to), ...b.map(r => r.from)];
  const hidden = p.isPrivate && !mine && !friends.includes(me()?.uid);
  const following = followers.some(r => r.from === me()?.uid);
  const need = action => async () => {
    if (!me()) return window.kinettoApplyCleanRoute('/login');
    await action(); await render();
  };
  const follow = () => btn(following ? 'Unfollow user' : 'Follow user', need(() => (following ? unrelate : relate)('follow', me().uid, p.uid).then(() => following || notify(p.uid, 'followed you', '/u/' + me().displayName))));
  const posts = await docsOf(query(postsRef, where('uid', '==', p.uid)));
  const subs = await allSubs();
  const owned = subs.filter(x => x.ownerUid === p.uid).map(x => x.name);
  const tab = document.body.dataset.sort;
  const [everyPost, everyComment] = await Promise.all([docsOf(postsRef), docsOf(commentsRef)]);
  const open = visible(everyPost, subs);
  const own = open.filter(x => x.uid === p.uid);
  const said = everyComment.filter(c => c.uid === p.uid && !shadowed(c.uid) && !c.deleted && open.some(x => x.id === c.postId));
  const viewer = me() ? (await load(me().uid)) || {} : {};
  mySaved = viewer.saved || [];
  const names = await namesFor(open);
  const asPost = x => postCard(x, names[x.uid]);
  const asComment = c => el('div', { className: 'comment' },
    el('div', { className: 'meta' }, `${p.username} commented on `, link(postUrl(c.postId), open.find(x => x.id === c.postId).title), ` · ${score(c)} points · ${since(c.createdAt)} ago`),
    rich('div', c.text, 'post-body'));
  const listFor = sort => {
    if (tab === 'comments') return sortPosts([...said], 'new').map(asComment);
    if (tab === 'submitted') return sortPosts([...own], 'new').map(asPost);
    if (tab === 'upvoted' || tab === 'downvoted') return mine ? sortPosts(open.filter(x => x[tab === 'upvoted' ? 'up' : 'down']?.includes(p.uid)), 'new').map(asPost) : [el('p', { textContent: 'only they can see this' })];
    if (tab === 'saved') return mine ? sortPosts(open.filter(x => mySaved.includes(x.id)), 'new').map(asPost) : [el('p', { textContent: 'only they can see this' })];
    return sortPosts([...own, ...said], sort).map(x => x.postId ? asComment(x) : asPost(x));
  };
  const results = el('div');
  const show = sort => {
    const items = listFor(sort);
    results.replaceChildren(...(items.length ? items : [nothing()]));
  };
  const sorter = el('select', {}, ...SORTS.map(n => el('option', { textContent: n })));
  sorter.value = 'new';
  sorter.onchange = () => show(sorter.value);
  show('new');
  const modded = [...new Set([...owned, ...(p.modOf || [])])];
  const date = v => v ? new Date(v).toLocaleDateString() : 'unknown';
  const points = (value, label) => el('div', { className: 'points' }, el('b', { textContent: value }), el('span', { textContent: label }));
  const side = el('div', { className: 'profile-side' },
    el('div', { className: 'card' },
      el('div', { className: 'identity' },
        p.avatar && el('img', { src: p.avatar, className: 'avatar', alt: '' }),
        el('div', {}, el('h2', { textContent: p.displayName || p.username }), el('div', {}, 'u/', nameTag(p.uid, p.username))),
        !mine && Object.assign(follow(), { className: 'follow-btn' + (following ? ' on' : ''), textContent: following ? 'following' : 'follow' })),
      points(own.reduce((sum, x) => sum + score(x), 0), 'post points'),
      points(said.reduce((sum, x) => sum + score(x), 0), 'comment points'),
      el('small', { textContent: `kinettor for ${since(p.createdAt)} · last login ${date(p.lastLogin)} · ${Date.now() - p.lastSeen < 120000 ? 'online' : 'offline'}` }),
      el('div', { textContent: `${followers.length} followers · ${friends.length} friends` })),
    hidden && card('private', 'this profile is private'),
    !hidden && p.bio && card('bio', rich('div', p.bio, 'bio')),
    !hidden && p.country && card('country', p.country),
    ...(hidden ? [] : FIELDS.filter(f => p.details?.[f]).map(f => card(f, rich('div', p.details[f], 'post-body')))),
    !hidden && p.links?.length > 0 && card('links', ...p.links.filter(u => /^https?:\/\//.test(u)).map(u => el('div', {}, el('a', { href: u, textContent: u, target: '_blank', rel: 'noopener noreferrer nofollow' })))),
    !mine && Object.assign(box('Connect with ' + p.username,
      btn('Send a message', need(async () => window.kinettoApplyCleanRoute('/messages/' + p.username))),
      btn('Share user', async () => { await navigator.clipboard.writeText(location.origin + '/u/' + p.username); alert('link copied'); }),
      btn('Block user', need(async () => { await relate('block', me().uid, p.uid); await unrelate('friend', me().uid, p.uid); await unrelate('friend', p.uid, me().uid); })),
      follow(),
      btn('Send friend request', need(() => sendRequest(p.uid)))), { className: 'blue-card connect' }),
    card(`subkinettos ${p.username} is moderator in`, ...(modded.length ? modded.map(n => el('div', {}, link('/k/' + n, 'k/' + n))) : ['none yet'])),
    card('trophy case', ...(p.trophies?.length ? p.trophies.map(t => el('div', { textContent: '🏆 ' + t })) : ['empty for now'])));
  const main = el('div', { className: 'profile-main' }, ...(hidden ? [] : [tab === 'overview' && el('label', {}, 'sort by: ', sorter), results]));
  const page = el('div', { className: 'profile-page' }, p.banner && !hidden && el('img', { src: p.banner, className: 'banner', alt: '' }), el('div', { className: 'profile-cols' }, side, main));
  page.style.color = p.fontColor || '';
  page.style.backgroundColor = p.profileBgColor || '';
  if (p.profileBg) page.style.backgroundImage = `url(${JSON.stringify(p.profileBg)})`;
  if (FONTS.includes(p.font)) {
    page.classList.add('custom-font');
    page.style.fontFamily = p.font;
  }
  return [page];
}
