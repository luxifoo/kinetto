const OWNER = 'ATFqf5YPzmQt5pP11KYN0E78mzy1';
const data_ = name => collection(db, 'artifacts', appId, 'public', 'data', name);
const adminsRef = data_('admins'), statusRef = data_('status'), badgesRef = data_('badges'), noticesRef = data_('notices'), adsRef = data_('ads'), msgRef = data_('messages'), notifRef = data_('notifications');
let admins = new Set(), statuses = {}, badges = {}, notices = [], stopNotifs = null, adList = null;
const people = {};
const isAdmin = () => Boolean(me() && (me().uid === OWNER || admins.has(me().uid)));
const shadowed = uid => statuses[uid]?.shadow && uid !== me()?.uid && !isAdmin();

function nameTag(uid, username) {
  if (!username) return el('span', { textContent: '[deleted]' });
  const person = people[uid] || {};
  const name = link('/u/' + username, username);
  name.style.color = person.nameColor || '';
  return el('span', {}, name, ...(person.badges || []).filter(id => badges[id]).map(id => el('img', { src: badges[id].image, title: badges[id].name, alt: badges[id].name, className: 'badge' })));
}

async function notify(to, text, route) {
  if (!me() || to === me().uid || statuses[me().uid]?.shadow) return;
  await addDoc(notifRef, { to, from: me().uid, text: `${me().displayName} ${text}`, route, createdAt: Date.now(), read: false }).catch(console.error);
}

function showStatus() {
  const s = statuses[me()?.uid];
  const why = s?.reason ? ' reason: ' + s.reason : '';
  const text = s?.banned ? 'your account is banned. you cannot post, comment, vote, chat or message.' + why
    : s?.timeoutUntil > Date.now() ? `you are timed out until ${new Date(s.timeoutUntil).toLocaleString()}.` + why : '';
  $('statusNotice').textContent = text;
  $('statusNotice').style.display = text ? 'block' : 'none';
}

function showNotices() {
  $('notices').replaceChildren(...notices.map(n => {
    const node = rich('div', n.text, 'notice');
    node.style.background = n.color;
    return node;
  }));
}

async function fillAds() {
  adList ??= await docsOf(query(adsRef, where('approved', '==', true))).catch(() => []);
  if (!adList.length) return;
  document.querySelectorAll('.ad-box').forEach(slot => {
    const ad = adList[Math.floor(Math.random() * adList.length)];
    slot.replaceChildren(el('a', { href: ad.url, target: '_blank', rel: 'noopener noreferrer sponsored' }, el('img', { src: ad.image, alt: 'advertisement' })));
  });
}

async function storeImage(file, folder) {
  if (!file?.type.startsWith('image/') || file.size > 5e6) throw new Error('choose an image under 5MB');
  const target = ref(storage, `users/${me().uid}/${folder}/${Date.now()}`);
  await uploadBytes(target, file);
  return getDownloadURL(target);
}

async function adminPage() {
  if (!isAdmin()) return [el('p', { textContent: 'admins only' })];
  const who = input('text', '', 'username');
  const panel = el('div', { className: 'field-stack' });
  const manage = async () => {
    const u = await byName(who.value.trim());
    if (!u) throw new Error('user not found');
    const s = statuses[u.uid] || {};
    const reason = input('text', s.reason || '', 'reason');
    const hours_ = input('number', '24');
    const color = input('color', u.nameColor || '#336699');
    const trophy = el('select', {}, ...['Early Supporter', 'Supporter', 'Video Star', 'Developer', 'Admin'].map(t => el('option', { textContent: t })));
    const badge = el('select', {}, ...Object.entries(badges).map(([id, b]) => el('option', { value: id, textContent: b.name })));
    const setStatus_ = async change => {
      if (u.uid === OWNER) throw new Error('the owner cannot be punished');
      await setDoc(doc(statusRef, u.uid), { reason: reason.value.trim(), ...change }, { merge: true });
      alert('done');
    };
    const edit = async change => { await setDoc(userRef(u.uid), change, { merge: true }); delete people[u.uid]; alert('done'); };
    panel.replaceChildren(
      el('h3', {}, link('/u/' + u.username, 'u/' + u.username)),
      el('div', { textContent: `banned: ${Boolean(s.banned)} · shadowbanned: ${Boolean(s.shadow)} · timeout: ${s.timeoutUntil > Date.now() ? new Date(s.timeoutUntil).toLocaleString() : 'none'}` }),
      reason,
      el('div', {}, btn('ban', () => setStatus_({ banned: true })), btn('unban', () => setStatus_({ banned: false })), btn('shadowban', () => setStatus_({ shadow: true })), btn('un-shadowban', () => setStatus_({ shadow: false }))),
      el('div', {}, 'hours: ', hours_, btn('timeout', () => setStatus_({ timeoutUntil: Date.now() + Number(hours_.value) * 3600000 })), btn('end timeout', () => setStatus_({ timeoutUntil: 0 }))),
      el('div', {}, 'name color: ', color, btn('set', () => edit({ nameColor: color.value }))),
      el('div', {}, trophy, btn('give trophy', () => edit({ trophies: arrayUnion(trophy.value) })), btn('remove trophy', () => edit({ trophies: arrayRemove(trophy.value) }))),
      el('div', {}, badge, btn('give badge', () => edit({ badges: arrayUnion(badge.value) })), btn('remove badge', () => edit({ badges: arrayRemove(badge.value) }))),
      el('div', {}, btn('make admin', async () => { await setDoc(doc(adminsRef, u.uid), { username: u.username }); alert('done'); }), btn('remove admin', async () => { await deleteDoc(doc(adminsRef, u.uid)); alert('done'); })));
  };
  const badgeName = input('text', '', 'badge name');
  const badgeFile = input('file');
  const text = input('text', '', 'notice text');
  const color = input('color', '#fff9c4');
  const pending = await docsOf(query(adsRef, where('approved', '==', false)));
  const live = await docsOf(query(adsRef, where('approved', '==', true)));
  const adRow = a => el('div', {}, el('img', { src: a.image, className: 'ad-preview', alt: '' }), el('div', { textContent: a.url }),
    !a.approved && btn('approve', async () => { await updateDoc(doc(adsRef, a.id), { approved: true }); adList = null; await render(); }),
    btn('delete', async () => { await deleteDoc(doc(adsRef, a.id)); adList = null; await render(); }));
  return [
    box('manage a user', who, btn('open', manage), panel),
    box('new badge', badgeName, badgeFile, btn('create', async () => {
      if (!badgeName.value.trim()) throw new Error('name the badge');
      await addDoc(badgesRef, { name: badgeName.value.trim(), image: await storeImage(badgeFile.files[0], 'badges') });
      alert('created');
    })),
    box('site notices', text, color, btn('post notice', async () => { if (text.value.trim()) await addDoc(noticesRef, { text: text.value.trim(), color: color.value, createdAt: Date.now() }); text.value = ''; await render(); }),
      ...notices.map(n => el('div', {}, n.text + ' ', btn('remove', async () => { await deleteDoc(doc(noticesRef, n.id)); await render(); })))),
    box('ads waiting for approval', ...(pending.length ? pending.map(adRow) : ['none'])),
    box('live ads', ...(live.length ? live.map(adRow) : ['none']))
  ];
}

async function extraPage(route) {
  const [, head, arg] = route.split('/');
  if (!me()) return [el('p', {}, link('/login', 'log in'), ' first')];
  const uid = me().uid;
  if (head === 'admin') return adminPage();
  if (head === 'ads') {
    const file = input('file');
    const url = input('url', '', 'https://');
    const current = await docsOf(query(adsRef, where('approved', '==', true)));
    const gallery = el('div', { className: 'ad-gallery' }, ...current.map(a => el('a', { href: a.url, target: '_blank', rel: 'noopener noreferrer sponsored', title: a.url }, el('img', { src: a.image, alt: 'advertisement' }))));
    return [el('h3', { textContent: 'ads on kinetto' }), current.length ? gallery : nothing(), box('submit an ad (300x250 image)', file, url, btn('send for approval', async () => {
      if (!/^https?:\/\//.test(url.value.trim())) throw new Error('add a link starting with https://');
      await addDoc(adsRef, { uid, url: url.value.trim(), image: await storeImage(file.files[0], 'ads'), approved: false });
      alert('sent! an admin will review it');
      window.kinettoApplyCleanRoute('/home');
    }))];
  }
  if (head === 'notifications') {
    const list = (await docsOf(query(notifRef, where('to', '==', uid)))).sort((a, b) => b.createdAt - a.createdAt);
    list.filter(n => !n.read).forEach(n => updateDoc(doc(notifRef, n.id), { read: true }).catch(console.error));
    return [el('h3', { textContent: 'notifications' }), ...(list.length ? list.map(n => el('div', { className: n.read ? 'comment' : 'comment unread' }, link(n.route, n.text), el('div', { className: 'meta', textContent: since(n.createdAt) + ' ago' }))) : [nothing()])];
  }
  const all = [...await docsOf(query(msgRef, where('from', '==', uid))), ...await docsOf(query(msgRef, where('to', '==', uid)))].sort((a, b) => a.createdAt - b.createdAt);
  const other = arg ? await byName(decodeURIComponent(arg)) : null;
  const to = input('text', '', 'username');
  const ids = [...new Set(all.map(m => m.from === uid ? m.to : m.from))].filter(id => !shadowed(id));
  await namesFor(ids.map(id => ({ uid: id })));
  const side = box('messages', to, btn('open chat', () => window.kinettoApplyCleanRoute('/messages/' + encodeURIComponent(to.value.trim()))),
    ...ids.filter(id => people[id]).map(id => link('/messages/' + people[id].username, people[id].username)));
  if (!other) return [side, arg ? el('p', { textContent: 'user not found' }) : ''];
  const thread = all.filter(m => [m.from, m.to].includes(other.uid) && !shadowed(m.from));
  const text = input('text', '', 'say something');
  return [side, el('h3', { textContent: 'chat with ' + other.username }),
    ...thread.map(m => el('div', { className: 'comment' }, el('b', { textContent: (m.from === uid ? 'you' : other.username) + ': ' }), rich('span', m.text))),
    el('div', {}, text, btn('send', async () => {
      if (!text.value.trim() || other.uid === uid) return;
      if ((await rels('from', other.uid, 'block')).some(r => r.to === uid)) throw new Error('you cannot message this user');
      await addDoc(msgRef, { from: uid, to: other.uid, text: text.value.trim(), createdAt: Date.now() });
      await notify(other.uid, 'sent you a message', '/messages/' + me().displayName);
      await render();
    }))];
}

const listen = (target, use) => onSnapshot(target, snap => { use(snap.docs.map(d => ({ ...d.data(), id: d.id }))); }, console.error);
listen(adminsRef, list => { admins = new Set(list.map(a => a.id)); adminLink(); });
listen(statusRef, list => { statuses = Object.fromEntries(list.map(x => [x.id, x])); showStatus(); });
listen(badgesRef, list => { badges = Object.fromEntries(list.map(b => [b.id, b])); });
listen(noticesRef, list => { notices = list.sort((a, b) => b.createdAt - a.createdAt); showNotices(); });

function adminLink() {
  $('adminLink').style.display = isAdmin() ? '' : 'none';
}

onAuthStateChanged(auth, user => {
  if (stopNotifs) stopNotifs();
  stopNotifs = null;
  adminLink();
  showStatus();
  if (user) stopNotifs = listen(query(notifRef, where('to', '==', user.uid)), list => {
    const unread = list.filter(n => !n.read).length;
    const count = $('notifCount');
    if (count) count.textContent = unread ? ` ${unread}` : '';
    document.title = (unread ? `(${unread}) ` : '') + 'kinetto: the back page of the internet';
    notifUnread = unread;
  });
});
