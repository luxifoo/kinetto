import { firebaseConfig, OWNER } from "/js/firebase-config.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updateProfile,
  setPersistence,
  browserLocalPersistence,
  browserSessionPersistence,
  sendPasswordResetEmail,
  verifyBeforeUpdateEmail,
  updatePassword,
  deleteUser,
  reauthenticateWithCredential,
  EmailAuthProvider
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  addDoc,
  deleteDoc,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  onSnapshot,
  getCountFromServer,
  limit,
  startAfter,
  arrayUnion,
  arrayRemove,
  increment,
  updateDoc
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

import { getStorage, ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-storage.js";

const appId = typeof __app_id !== 'undefined' ? __app_id : 'kinettonet';

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const $ = id => document.getElementById(id);
const authBox = $('kinettoAuthBox');
const regStatusMsg = $('regStatusMsg');
const loginStatusMsg = $('loginStatusMsg');
const registerSubmitBtn = $('registerSubmitBtn');
const loginSubmitBtn = $('loginSubmitBtn');
const chatBox = $('chatBox');
const chatInput = $('chatInput');
const chatSend = $('chatSend');
const chatRef = collection(db, 'artifacts', appId, 'public', 'data', 'chat');
const RESET_MS = 12 * 60 * 60 * 1000;
const NAME_COLORS = ['#c62828', '#ad1457', '#6a1b9a', '#4527a0', '#1565c0', '#00695c', '#2e7d32', '#b84a00', '#5d4037', '#37474f'];
let stopChat = null;
let notifUnread = 0;
let resetTimer = null;

function colorFor(uid) {
  let hash = 0;
  for (const ch of uid) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return NAME_COLORS[hash % NAME_COLORS.length];
}

function userLink(name, label) {
  const a = document.createElement('a');
  a.href = '/u/' + encodeURIComponent(name);
  a.dataset.route = a.getAttribute('href');
  a.textContent = label;
  return a;
}

function linkify(parent, text) {
  const pattern = /(https?:\/\/[^\s]+|www\.[^\s]+|(?<![\w\/])[uk]\/[A-Za-z0-9_.-]*[A-Za-z0-9_-])/g;
  text.split(pattern).forEach((part, i) => {
    if (i % 2 === 0) {
      parent.append(part);
    } else if (/^[uk]\//.test(part)) {
      const a = userLink(part.slice(2), part);
      a.href = '/' + part;
      a.dataset.route = '/' + part;
      parent.append(a);
    } else {
      const clean = part.replace(/[.,!?;:)\]]+$/, '');
      const a = document.createElement('a');
      a.href = clean.startsWith('www.') ? 'https://' + clean : clean;
      a.target = '_blank';
      a.rel = 'noopener noreferrer nofollow';
      a.textContent = clean;
      parent.append(a, part.slice(clean.length));
    }
  });
}

function renderMessage(data) {
  const line = document.createElement('div');
  line.className = 'chat-line';
  const name = userLink(String(data.name), String(data.name));
  name.className = 'chat-name';
  name.style.color = NAME_COLORS.includes(data.color) ? data.color : '#37474f';
  line.append(name, ': ');
  line.append(markdown(String(data.text), 'md chat-md'));
  if (data.uid !== me()?.uid) {
    const flag = report('chat', data.id, '/global-chat', { quote: String(data.text).slice(0, 500), quoteBy: String(data.name) });
    flag.className = 'line-report';
    line.append(' ', flag);
  }
  return line;
}

async function clearOldMessages(start) {
  const old = await getDocs(query(chatRef, where('createdAt', '<', start)));
  await Promise.all(old.docs.map(d => deleteDoc(d.ref)));
}

function startChat() {
  if (stopChat) stopChat();
  clearTimeout(resetTimer);
  const start = Math.floor(Date.now() / RESET_MS) * RESET_MS;
  chatBox.replaceChildren();
  stopChat = onSnapshot(
    query(chatRef, where('createdAt', '>=', start), orderBy('createdAt')),
    snap => {
      const nearBottom = chatBox.scrollHeight - chatBox.scrollTop - chatBox.clientHeight < 60;
      chatBox.replaceChildren(...snap.docs.map(d => ({ ...d.data(), id: d.id })).filter(m => !shadowed(m.uid)).map(renderMessage));
      if (nearBottom) chatBox.scrollTop = chatBox.scrollHeight;
    },
    err => { chatBox.textContent = 'chat could not load: ' + err.message; }
  );
  if (auth.currentUser) clearOldMessages(start).catch(console.error);
  resetTimer = setTimeout(startChat, start + RESET_MS - Date.now() + 1000);
}

$('chatForm').addEventListener('submit', async event => {
  event.preventDefault();
  const user = auth.currentUser;
  const text = chatInput.value.trim();
  if (!user || !text) return;
  chatInput.value = '';
  try {
    await addDoc(chatRef, {
      uid: user.uid,
      name: user.displayName || 'user',
      color: colorFor(user.uid),
      text,
      createdAt: Date.now()
    });
  } catch (err) {
    chatInput.value = text;
    alert('message not sent: ' + err.message);
  }
});

function setStatus(el, msg, isSuccess) {
  el.textContent = msg;
  el.classList.toggle('is-success', Boolean(isSuccess));
}

function renderLoggedOutHeader() {
  authBox.innerHTML = 'want to join? <a href="https://kinetto.net/register" data-route="/register" class="register-link">register</a> in seconds | or <a href="https://kinetto.net/login" data-route="/login" class="login-link">login</a>';
  window.kinettoUpdateHeaderPadding();
}

function headerLink(className, href, label, iconSrc, iconClass) {
  const a = document.createElement('a');
  a.href = href;
  if (href.startsWith('/')) a.dataset.route = href;
  a.className = className;
  if (iconSrc) {
    const img = document.createElement('img');
    img.src = iconSrc;
    img.alt = label;
    img.className = iconClass;
    a.setAttribute('aria-label', label);
    a.append(img);
  } else {
    a.textContent = label;
  }
  return a;
}

function renderLoggedInHeader(username, points) {
  const logout = headerLink('login-link', '#logout', 'logout');
  logout.addEventListener('click', async event => {
    event.preventDefault();
    try {
      await signOut(auth);
      window.kinettoApplyCleanRoute('/hot');
    } catch (err) {}
  });
  const preferences = headerLink('preferences-link', '/prefs', 'preferences');
  preferences.dataset.route = '/prefs';
  authBox.replaceChildren(
    userLink(username, username),
    ' (', Object.assign(document.createElement('span'), { id: 'karmaCount', textContent: karmaTotal, title: 'total karma' }), ') | ',
    headerLink('auth-icon-link', '/notifications', 'notifications', 'https://assets.scu.edu/images/icon/bell.png', 'auth-icon'),
    Object.assign(document.createElement('b'), { id: 'notifCount', textContent: notifUnread ? ' ' + notifUnread : '' }),
    ' | ',
    headerLink('auth-icon-link', '/messages', 'messages', 'https://assets.scu.edu/images/icon/email.png', 'auth-icon'),
    ' | ',
    preferences,
    ' | ',
    logout
  );
  window.kinettoUpdateHeaderPadding();
  setTimeout(() => updateKarma(true).catch(console.error), 0);
}

$('forgotPasswordLink').addEventListener('click', async event => {
  event.preventDefault();
  const id = $('loginIdentifier').value.trim();
  if (!id.includes('@')) {
    setStatus(loginStatusMsg, 'enter your email above first, then click forgot password.');
    return;
  }
  try {
    await sendPasswordResetEmail(auth, id);
    setStatus(loginStatusMsg, 'password reset email sent!', true);
  } catch (err) {
    setStatus(loginStatusMsg, err?.message || 'could not send reset email.');
  }
});

$('forgotUsernameLink').addEventListener('click', event => {
  event.preventDefault();
  setStatus(loginStatusMsg, 'you can log in with your email address instead!', true);
});

onAuthStateChanged(auth, async user => {
  chatInput.disabled = chatSend.disabled = !user;
  chatInput.placeholder = user ? 'say something' : 'log in to chat';
  startChat();
  if (!user) {
    renderLoggedOutHeader();
    return;
  }
  let username = user.displayName || (user.email ? user.email.split('@')[0] : 'user');
  let points = 0;
  try {
    const snap = await getDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', user.uid));
    if (snap.exists()) {
      username = snap.data().username || username;
      points = snap.data().points || 0;
    }
  } catch (err) {}
  renderLoggedInHeader(username, points);
});

registerSubmitBtn.addEventListener('click', async () => {
  const username = $('regUsername').value.trim();
  const displayName = $('regDisplayName').value.trim() || username;
  const email = $('regEmail').value.trim();
  const password = $('regPassword').value;
  const dob = $('regDob').value;

  if (!username || !email || !password) {
    setStatus(regStatusMsg, 'please fill in username, email, and password.');
    return;
  }
  if (await byName(username).catch(() => null)) {
    setStatus(regStatusMsg, 'username taken');
    return;
  }
  if (!nameRule.test(username)) {
    setStatus(regStatusMsg, 'usernames are 3 to 20 characters: letters, numbers, _ . - and no spaces');
    return;
  }

  registerSubmitBtn.disabled = true;
  setStatus(regStatusMsg, 'creating account...', true);

  try {
    const cred = await createUserWithEmailAndPassword(auth, email, password);
    await updateProfile(cred.user, { displayName: username });
    try {
      await setDoc(doc(db, 'artifacts', appId, 'public', 'data', 'users', cred.user.uid), {
        uid: cred.user.uid,
        username,
        usernameLower: username.toLowerCase(),
        displayName,
        email,
        dob,
        color: colorFor(cred.user.uid),
        points: 0,
        createdAt: new Date().toISOString()
      });
    } catch (err) {}
    await afterSignup(cred.user.uid).catch(console.error);
    renderLoggedInHeader(username, 0);
    setStatus(regStatusMsg, 'registered! redirecting...', true);
    afterAuth();
  } catch (err) {
    setStatus(regStatusMsg, err?.message || 'could not register.');
  } finally {
    registerSubmitBtn.disabled = false;
  }
});

loginSubmitBtn.addEventListener('click', async () => {
  const identifier = $('loginIdentifier').value.trim();
  const password = $('loginPassword').value;

  if (!identifier || !password) {
    setStatus(loginStatusMsg, 'please enter your username/email and password.');
    return;
  }

  loginSubmitBtn.disabled = true;
  setStatus(loginStatusMsg, 'logging in...', true);

  try {
    await setPersistence(auth, $('rememberMeCheckbox').checked ? browserLocalPersistence : browserSessionPersistence);

    let emailToUse = identifier;
    if (!identifier.includes('@')) {
      const usersSnap = await getDocs(collection(db, 'artifacts', appId, 'public', 'data', 'users'));
      const target = identifier.toLowerCase();
      const match = usersSnap.docs
        .map(d => d.data())
        .find(data => (data.usernameLower || (data.username || '').toLowerCase()) === target && data.email);
      if (!match) throw new Error('username not found.');
      emailToUse = match.email;
    }

    await signInWithEmailAndPassword(auth, emailToUse, password);
    setStatus(loginStatusMsg, 'logged in!', true);
    afterAuth();
  } catch (err) {
    setStatus(loginStatusMsg, err?.message || 'could not log in.');
  } finally {
    loginSubmitBtn.disabled = false;
  }
});

const userRef = uid => doc(db, 'artifacts', appId, 'public', 'data', 'users', uid);
const usersRef = collection(db, 'artifacts', appId, 'public', 'data', 'users');
const relRef = collection(db, 'artifacts', appId, 'public', 'data', 'relations');
const relDoc = (type, a, b) => doc(relRef, `${type}_${a}_${b}`);
const storage = getStorage(app);
const inviter = new URLSearchParams(location.search).get('ref');
const me = () => auth.currentUser;
const save = async data => {
  await setDoc(userRef(me().uid), data, { merge: true });
  userCache.delete(me().uid);
};
const userCache = new Map();
const load = uid => {
  const hit = userCache.get(uid);
  if (hit && Date.now() - hit.at < 30000) return hit.value;
  const value = getDoc(userRef(uid)).then(snap => snap.data());
  value.catch(() => userCache.delete(uid));
  userCache.set(uid, { at: Date.now(), value });
  return value;
};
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
  const passed = Math.max(0, Date.now() - new Date(value || Date.now()));
  const minutes = Math.floor(passed / 60000);
  if (minutes < 1) return 'moments';
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'}`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} hour${minutes < 120 ? '' : 's'}`;
  const days = Math.floor(passed / 86400000);
  const [n, unit] = days < 30 ? [days, 'day'] : days < 365 ? [Math.floor(days / 30), 'month'] : [Math.floor(days / 365), 'year'];
  return `${n} ${unit}${n === 1 ? '' : 's'}`;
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
  await uploadBytes(target, file, { cacheControl: 'public, max-age=31536000' });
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
  const people = await Promise.all(ids.filter(id => !shadowed(id)).map(async id => [id, await load(id)]));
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
    const perPage = el('select', {}, ...[10, 25, 50, 100].map(n => el('option', { textContent: n })));
    perPage.value = data.perPage || 25;
    perPage.onchange = async () => { await save({ perPage: Number(perPage.value) }); pageMemory.clear(); };
    return [row('location', '', input('text')), row('posts per page', 'on the main pages and subkinettos', perPage)];
  }
  if (tab === 'privacy') {
    const toggle = (key, label, sub, text) => {
      const c = input('checkbox');
      c.checked = data[key] ?? key === 'editLogs';
      c.onchange = () => save({ [key]: c.checked });
      return row(label, sub, el('label', {}, c, ' ' + text));
    };
    return [toggle('isPrivate', 'private profile', 'profiles are public by default', 'make my profile private'), toggle('editLogs', 'edit logs', 'on by default', 'keep edit logs on my posts'), toggle('nsfw', 'NSFW profile', 'visitors are asked if they are sure', 'mark my profile NSFW'), toggle('showNsfw', 'NSFW posts', 'off by default', 'do not blur NSFW pictures')];
  }
  if (tab === 'appearance') {
    const sub = el('div', { className: 'sub-tabs' }, link('/prefs/appearance', 'general'), link('/prefs/appearance/profile', 'profile'), link('/prefs/appearance/signature', 'signature'));
    if (route.endsWith('/signature')) return [sub, ...signatureEditor(data)];
    if (!route.endsWith('/profile')) {
      const theme = el('select', {}, el('option', { value: 'kin', textContent: 'kinetto kin' }), el('option', { value: 'ancient', textContent: 'ancient 💀' }));
      theme.value = data.theme || 'kin';
      theme.onchange = async () => { await save({ theme: theme.value }); setTheme(theme.value); };
      return [sub, row('theme', 'more coming soon', theme),
        row('background image', 'replaces the page background', picker('bg'), btn('remove', async () => { await save({ bg: '' }); background(''); }))];
    }
    const font = el('select', {}, ...FONTS.map(f => el('option', { textContent: f })));
    font.value = data.font || 'Verdana';
    const color = input('color', data.fontColor || '#111111');
    const bio = el('textarea', { maxLength: 500, value: data.bio || '' });
    const bgColor = input('color', data.profileBgColor || '#ffffff');
    const panel = input('color', data.panelColor || data.profileBgColor || '#ffffff');
    const panelText = input('color', data.panelText || data.fontColor || '#111111');
    const linkColor = input('color', data.linkColor || '#336699');
    const panelCustom = Object.assign(input('checkbox'), { checked: data.panelCustom === true });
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
      section('pictures', true, row('profile picture', 'square, 400 x 400 px, up to 5MB', picker('avatar')), row('banner', '1500 x 180 px, wide and short, up to 5MB', picker('banner'))),
      section('background', false,
        row('background image', 'only shows on your profile page', picker('profileBg'), btn('remove image', async () => { await save({ profileBg: '' }); alert('removed'); })),
        row('background color', 'shows when there is no image', bgColor),
        row('custom box colors', 'off: your boxes follow the background color', panelCustom),
        row('panel color', 'the boxes on your profile', panel),
        row('panel text color', '', panelText),
        row('link color', '', linkColor)),
      section('text style', false, row('font', '', font), row('font color', '', color)),
      section('about you', true, row('bio', 'up to 500 characters, markdown and links work', withBar(bio)), ...areas.slice(0, 4).map(([f, i]) => row(f, '', i))),
      group('favorites', FIELDS.slice(4)),
      section('links', false, linkList, btn('add link', () => addLink(''))),
      btn('save profile', async () => {
        const links = [...linkList.querySelectorAll('input')].map(i => i.value.trim()).filter(v => /^https?:\/\//.test(v));
        await save({ bio: bio.value.trim(), panelCustom: panelCustom.checked, panelColor: panel.value, panelText: panelText.value, linkColor: linkColor.value, profileBgColor: bgColor.value, font: font.value, fontColor: color.value, details: Object.fromEntries(areas.map(([f, i]) => [f, i.value.trim()])), links });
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
      field('username', '3 to 20: letters, numbers, _ . -', username),
      field('display name', 'the name shown on your profile', display),
      btn('save', async () => {
      const name = username.value.trim();
      if (!nameRule.test(name)) throw new Error('3 to 20 characters: letters, numbers, _ . - and no spaces');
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
  if (p.nsfw && !mine) {
    myData = me() ? (await load(me().uid)) || {} : {};
    const gate = nsfwGate('u_' + p.uid);
    if (gate) return [gate];
  }
  const [followers, a, b] = await Promise.all([rels('to', p.uid, 'follow'), rels('from', p.uid, 'friend'), rels('to', p.uid, 'friend')]);
  const friends = [...a.map(r => r.to), ...b.map(r => r.from)].filter(id => !shadowed(id));
  const hidden = p.isPrivate && !mine && !friends.includes(me()?.uid);
  const following = followers.some(r => r.from === me()?.uid);
  const need = action => async () => {
    if (!me()) return window.kinettoApplyCleanRoute('/login');
    await action(); await render();
  };
  const follow = () => btn(following ? 'Unfollow user' : 'Follow user', need(() => (following ? unrelate : relate)('follow', me().uid, p.uid).then(() => following || notify(p.uid, 'followed you', '/u/' + me().displayName))));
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
  const asComment = c => {
    const points = el('span');
    const paint = () => { points.textContent = ` · ${score(c)} point${score(c) === 1 ? '' : 's'} · ${since(c.createdAt)} ago`; };
    const arrows = voter(doc(commentsRef, c.id), c, paint);
    return el('div', { className: 'post profile-comment' }, arrows, el('div', {},
      el('div', { className: 'meta' }, `${p.username} commented on `, link(postUrl(c.postId), open.find(x => x.id === c.postId).title), points),
      markdown(c.text, 'post-body'),
      c.media ? mediaNode(c, 'comment-media') : null,
      el('div', { className: 'actions' }, link(postUrl(c.postId), 'view thread'))));
  };
  const listFor = sort => {
    if (tab === 'comments') return sortPosts([...said], 'new').map(asComment);
    const pinFirst = items => items.sort((a, b) => Boolean(b.profilePinned) - Boolean(a.profilePinned));
    if (tab === 'submitted') return pinFirst(sortPosts([...own], 'new')).map(asPost);
    if (tab === 'upvoted' || tab === 'downvoted') return mine ? sortPosts(open.filter(x => x[tab === 'upvoted' ? 'up' : 'down']?.includes(p.uid)), 'new').map(asPost) : [el('p', { textContent: 'only they can see this' })];
    if (tab === 'saved') return mine ? sortPosts(open.filter(x => mySaved.includes(x.id)), 'new').map(asPost) : [el('p', { textContent: 'only they can see this' })];
    return pinFirst(sortPosts([...own, ...said], sort)).map(x => x.postId ? asComment(x) : asPost(x));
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
    statuses[p.uid]?.banned && el('div', { className: 'banned-box', textContent: 'this account has been banned' }),
    el('div', { className: 'card' },
      el('div', { className: 'identity' },
        p.avatar && el('img', { src: p.avatar, className: 'avatar', alt: '' }),
        el('div', {}, el('h2', { textContent: p.displayName || p.username }), el('div', {}, 'u/', nameTag(p.uid, p.username))),
        !mine && Object.assign(follow(), { className: 'follow-btn' + (following ? ' on' : ''), textContent: following ? 'following' : 'follow' })),
      points(own.reduce((sum, x) => sum + karma(x), 0), 'post points'),
      points(said.reduce((sum, x) => sum + karma(x), 0), 'comment points'),
      el('small', { textContent: `kinettor for ${since(p.createdAt)} · last login ${date(p.lastLogin)} · ${Date.now() - p.lastSeen < 120000 ? 'online' : 'offline'}` }),
      el('div', { textContent: `${followers.filter(r => !shadowed(r.from)).length} followers · ${friends.length} friends` })),
    hidden && card('private', 'this profile is private'),
    !hidden && p.bio && card('bio', markdown(p.bio)),
    ...(hidden ? [] : FIELDS.filter(f => p.details?.[f]).map(f => card(f, rich('div', p.details[f], 'post-body')))),
    !hidden && p.links?.length > 0 && card('links', ...p.links.filter(u => /^https?:\/\//.test(u)).map(u => el('div', {}, el('a', { href: u, textContent: u, target: '_blank', rel: 'noopener noreferrer nofollow' })))),
    !mine && Object.assign(box('Connect with ' + p.username,
      btn('Send a message', need(async () => window.kinettoApplyCleanRoute('/messages/' + p.username))),
      btn('Share user', async () => { await navigator.clipboard.writeText(location.origin + '/u/' + p.username); alert('link copied'); }),
      btn('Block user', need(async () => { await relate('block', me().uid, p.uid); await unrelate('friend', me().uid, p.uid); await unrelate('friend', p.uid, me().uid); })),
      follow(),
      report('user', p.uid, '/u/' + p.username),
      btn('Send friend request', need(() => sendRequest(p.uid)))), { className: 'blue-card connect' }),
    card(`subkinettos ${p.username} is moderator in`, ...(modded.length ? modded.map(n => el('div', {}, link('/k/' + n, 'k/' + n))) : ['none yet'])),
    card('trophy case', ...(p.trophies?.length ? p.trophies.map(t => el('div', { textContent: '🏆 ' + t })) : ['empty for now'])));
  const main = el('div', { className: 'profile-main' }, ...(hidden ? [] : [tab === 'overview' && el('label', {}, 'sort by: ', sorter), results]));
  const page = el('div', { className: 'profile-page' }, p.banner && !hidden && el('img', { src: p.banner, className: 'banner', alt: '' }), el('div', { className: 'profile-cols' }, side, main));
  page.style.color = p.fontColor || '';
  page.style.backgroundColor = p.profileBgColor || '';
  paintProfile(page, p);
  if (p.profileBg) page.style.backgroundImage = `url(${JSON.stringify(p.profileBg)})`;
  if (FONTS.includes(p.font)) {
    page.classList.add('custom-font');
    page.style.fontFamily = p.font;
  }
  return [page];
}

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
const allSubs = async () => {
  const list = await docsOf(subsRef);
  list.forEach(k => { subCache[k.name] = k; });
  return list;
};
const visible = (posts, subs) => posts.filter(x => !shadowed(x.uid) && !subs.some(k => k.name === x.sub && k.type === 'private' && k.ownerUid !== me()?.uid));
const nothing = () => el('p', { className: 'empty-posts-msg', textContent: 'there seems to be nothing here' });
const SORTS = ['hot', 'new', 'rising', 'controversial', 'top'];
const docsOf = async q => (await getDocs(q)).docs.map(d => ({ ...d.data(), id: d.id }));
const counted = ids => (ids || []).filter(id => !shadowed(id));
const score = x => counted(x.up).length - counted(x.down).length;
const karma = x => score({ up: (x.up || []).filter(id => id !== x.uid), down: (x.down || []).filter(id => id !== x.uid) });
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
let myData = {};
let myHidden = [];

function voter(ref_, x, after = () => {}) {
  const count = el('span');
  const up = el('button', { type: 'button', textContent: '▲', ariaLabel: 'upvote' });
  const down = el('button', { type: 'button', textContent: '▼', ariaLabel: 'downvote' });
  const paint = () => {
    count.textContent = score(x);
    after();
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

const byline = (x, author) => el('div', { className: 'meta' }, `submitted ${since(x.createdAt)} ago by `, nameTag(x.uid, author, x.sub), ' to ', x.sub ? link('/k/' + x.sub, 'k/' + x.sub) : 'self', x.crosspost && ' · ', x.crosspost && link(postUrl(x.crosspost), 'crossposted'), editedTag(x, 'post'));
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

const webUrl = value => {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url : null;
  } catch (err) { return null; }
};
const outside = (url, props, ...kids) => el('a', { href: url.href, target: '_blank', rel: 'noopener noreferrer nofollow', ...props }, ...kids);
const domainTag = x => {
  const url = webUrl(x.link);
  return url && el('span', { className: 'domain', textContent: `(${url.hostname.replace(/^www\./, '')})` });
};

const ARROW = 'https://assets.scu.edu/images/icon/application_cascade.png';
const previews = new Map();
function linkPreview(url) {
  const video = url.href.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/|youtube\.com\/shorts\/)([A-Za-z0-9_-]{11})/)?.[1];
  const picture = /\.(png|jpe?g|gif|webp)$/i.test(url.pathname);
  const domain = url.hostname.replace(/^www\./, '');
  const heading = el('b', {}, el('span', { textContent: domain }), ' ', el('img', { src: ARROW, alt: 'opens in a new tab', className: 'arrow-icon' }));
  const about = el('span', { className: 'link-about' });
  const thumb = el('img', { alt: '', hidden: !picture });
  if (picture) thumb.src = url.href;
  const card_ = outside(url, { className: 'link-card' }, heading, about, el('small', { textContent: url.href }), thumb);
  if (!picture && !video) {
    if (!previews.has(url.href)) previews.set(url.href, fetch('/api/preview?url=' + encodeURIComponent(url.href)).then(r => r.json()).catch(() => ({})));
    previews.get(url.href).then(data => {
      if (data.title) heading.firstChild.textContent = data.title;
      if (data.description) about.textContent = data.description;
      if (data.image) {
        thumb.onerror = () => { thumb.hidden = true; };
        thumb.src = data.image;
        thumb.hidden = false;
      }
    });
  }
  return el('div', {}, card_, video && el('iframe', { className: 'link-frame', src: 'https://www.youtube-nocookie.com/embed/' + video, allowFullscreen: true, title: 'video' }));
}

function shareMenu(x) {
  const url = location.origin + postUrl(x.id);
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(x.title);
  const both = encodeURIComponent(`${x.title} ${url}`);
  const sites = [
    ['owler', 'https://owler.lol/home?status=' + encodeURIComponent(`${x.title} ${url} via @kinetto`)],
    ['x', `https://x.com/intent/post?text=${t}&url=${u}`],
    ['bluesky', `https://bsky.app/intent/compose?text=${both}`],
    ['reddit', `https://www.reddit.com/submit?url=${u}&title=${t}`],
    ['facebook', `https://www.facebook.com/sharer/sharer.php?u=${u}`],
    ['tumblr', `https://www.tumblr.com/widgets/share/tool?canonicalUrl=${u}&title=${t}`],
    ['whatsapp', `https://wa.me/?text=${both}`],
    ['telegram', `https://t.me/share/url?url=${u}&text=${t}`],
    ['email', `mailto:?subject=${t}&body=${u}`]
  ];
  return el('details', { className: 'share' }, el('summary', { textContent: 'share' }),
    el('div', { className: 'share-list' },
      ...sites.map(([name, href]) => el('a', { textContent: name, href, target: '_blank', rel: 'noopener' })),
      btn('copy link', async () => { await navigator.clipboard.writeText(url); alert('link copied'); })));
}

const luminance = colour => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(colour.slice(i, i + 2), 16) / 255).map(v => v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => (Math.max(luminance(a), luminance(b)) + 0.05) / (Math.min(luminance(a), luminance(b)) + 0.05);
function paintProfile(page, p) {
  const bg = hexColor(p.profileBgColor, '#ffffff');
  const font = hexColor(p.fontColor, '#111111');
  const custom = p.panelCustom === true;
  if (!custom && bg === '#ffffff' && font === '#111111') return;
  const panel = custom ? hexColor(p.panelColor, '#ffffff') : bg !== '#ffffff' ? bg : contrast(font, '#ffffff') < 3 ? '#1b1b1b' : '#ffffff';
  const readable = colour => contrast(colour, panel) >= 3 ? colour : contrast('#ffffff', panel) > contrast('#111111', panel) ? '#ffffff' : '#111111';
  const text = readable(custom ? hexColor(p.panelText, font) : font);
  const wantedLink = hexColor(p.linkColor, '#336699');
  page.classList.add('custom-panel');
  page.style.setProperty('--panel', panel);
  page.style.setProperty('--panel-text', text);
  page.style.setProperty('--panel-link', contrast(wantedLink, panel) >= 3 ? wantedLink : luminance(panel) < 0.3 ? '#8ab4f8' : '#0b57d0');
}

const isNsfw = x => Boolean(x.nsfw || x.blur || subCache[x.sub]?.nsfw || people[x.uid]?.nsfw);
const hideNsfw = x => isNsfw(x) && !myData.showNsfw;
const nsfwTag = x => isNsfw(x) ? el('span', { className: 'nsfw-tag', textContent: 'NSFW' }) : null;
function underAge() {
  const born = myData.dob && new Date(myData.dob);
  if (!born) return false;
  const limit = new Date();
  limit.setFullYear(limit.getFullYear() - 18);
  return born > limit;
}
function nsfwGate(key) {
  const back = btn('go back', () => window.kinettoApplyCleanRoute('/all'));
  if (me() && underAge()) return el('div', { className: 'nsfw-gate' }, el('h2', { textContent: 'this is 18+ only' }), back);
  if (sessionStorage.getItem('kinetto_nsfw_' + key)) return null;
  return el('div', { className: 'nsfw-gate' }, el('h2', { textContent: 'are you sure?' }), el('p', { textContent: 'this is marked NSFW. only continue if you are 18 or older.' }),
    btn('yes, I am 18 or older', async () => { sessionStorage.setItem('kinetto_nsfw_' + key, '1'); await render(); }), back);
}

function draftTools(fields) {
  const key = 'kinetto_drafts_' + me().uid;
  const store = () => {
    try { return JSON.parse(localStorage.getItem(key)) || { current: null, saved: [] }; } catch (err) { return { current: null, saved: [] }; }
  };
  const write = data => { try { localStorage.setItem(key, JSON.stringify(data)); } catch (err) {} };
  const read = () => Object.fromEntries(Object.entries(fields.inputs).map(([name, c]) => [name, c.type === 'checkbox' ? c.checked : c.value]));
  const filled = draft => draft && (draft.title || draft.body || draft.url);
  const fill = draft => {
    Object.entries(fields.inputs).forEach(([name, c]) => {
      if (c.type === 'checkbox') c.checked = Boolean(draft[name]);
      else c.value = draft[name] || '';
    });
    fields.pick(draft.kind === 'link' ? 'link' : 'text');
  };
  const list = el('div', { className: 'drafts' });
  const autosave = () => write({ ...store(), current: { ...read(), kind: fields.kind() } });
  const draw = () => {
    const { saved } = store();
    list.replaceChildren(el('b', { textContent: `drafts (${saved.length})` }), ...saved.map((draft, i) => el('div', { className: 'suggest' }, el('span', { textContent: draft.title || '(no title)' }),
      el('span', {}, btn('open', () => { fill(draft); autosave(); }), btn('delete', () => {
        const data = store();
        data.saved.splice(i, 1);
        write(data);
        draw();
      })))));
  };
  const save = btn('save draft', () => {
    const draft = { ...read(), kind: fields.kind() };
    if (!filled(draft)) throw new Error('nothing to save yet');
    const data = store();
    data.saved = [draft, ...data.saved.filter(d => d.title !== draft.title)].slice(0, 20);
    write(data);
    draw();
  });
  Object.values(fields.inputs).forEach(c => c.addEventListener('input', autosave));
  draw();
  return { node: el('div', {}, save, list), restore: () => { const { current } = store(); if (filled(current)) fill(current); }, clear: () => write({ ...store(), current: null }) };
}

function postCard(x, author) {
  if (isAncient()) return ancientCard(x, author);
  const external = webUrl(x.link);
  const text = (x.pinned && document.body.dataset.route.startsWith('/k/') || x.profilePinned && document.body.dataset.route.startsWith('/u/') ? '' : '') + (x.spoiler ? '[spoiler] ' : '') + x.title;
  const title = external ? outside(external, { textContent: text }) : link(postUrl(x.id), text);
  title.className = 'title';
  if (x.pinned && document.body.dataset.route.startsWith('/k/') || x.profilePinned && document.body.dataset.route.startsWith('/u/') || x.globalPinned && ['all', 'home', 'popular'].includes(document.body.dataset.scope) && !/^\/(k|u|search|edits)\//.test(document.body.dataset.route)) title.prepend(el('img', { src: 'https://assets.scu.edu/images/icon/rosette.png', alt: 'pinned', title: 'pinned', className: 'pin-icon' }));
  const thumbClass = 'thumb' + (hideNsfw(x) || x.spoiler ? ' blurred' : '');
  const thumb = x.media && mediaKind(x) !== 'audio' && (x.isVideo
    ? el('video', { src: x.media + '#t=0.1', className: thumbClass, muted: true, preload: 'metadata', playsInline: true })
    : el('img', { src: x.media, className: thumbClass, alt: '' }));
  return el('div', { className: 'post' }, voter(doc(postsRef, x.id), x), thumb,
    el('div', {}, title, nsfwTag(x), flairTag(x), domainTag(x), byline(x, author),
      el('div', { className: 'actions' }, link(postUrl(x.id), `${x.commentCount || 0} comments`), toggleBtn('saved', x.id, 'save', 'unsave'), shareMenu(x), report('post', x.id, postUrl(x.id)))));
}

const UPLOAD_ICON = 'https://assets.scu.edu/images/icon/page_white_get.png';
const mediaKind = x => x.mediaType || (x.isVideo ? 'video' : 'image');
function mediaNode(x, className = '') {
  const kind = mediaKind(x);
  return el(kind === 'image' ? 'img' : kind, { src: x.media, controls: true, preload: 'metadata', alt: 'attachment', className });
}
async function uploadMedia(file) {
  const kind = file.type.split('/')[0];
  if (!['image', 'video', 'audio'].includes(kind) || file.size > 20e6) throw new Error('images, video or audio only, 20MB max');
  const target = ref(storage, `users/${me().uid}/media/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await uploadBytes(target, file, { cacheControl: 'public, max-age=31536000' });
  return { media: await getDownloadURL(target), mediaType: kind, isVideo: kind === 'video' };
}

function composer(label, start, onSave, attach = false) {
  const text = el('textarea', { maxLength: 10000, value: start });
  const file = attach && el('input', { type: 'file', accept: 'image/*,video/*,audio/*', title: 'attach an image, video or audio file' });
  const send = btn(label, async () => {
    if (!me()) return window.kinettoApplyCleanRoute('/login');
    const chosen = file && file.files[0];
    if (!text.value.trim() && !chosen) return;
    send.disabled = true;
    try {
      await onSave(text.value.trim(), chosen ? await uploadMedia(chosen) : {});
    } finally { send.disabled = false; }
  });
  return el('div', { className: 'comment-box' }, mdBar(text), text, file, send);
}

function commentNode(c, all, names, post, info) {
  const slot = el('div');
  const mine = me()?.uid === c.uid;
  const fold = el('button', { type: 'button', textContent: '[–]', className: 'fold' });
  const points = el('span');
  const paint = () => { points.textContent = ` ${score(c)} point${score(c) === 1 ? '' : 's'}`; };
  paint();
  const arrows = voter(doc(commentsRef, c.id), c, paint);
  const replies = sortComments(all.filter(x => x.parent === c.id && !shadowed(x.uid))).map(x => commentNode(x, all, names, post, info));
  const node = el('div', { className: 'comment' }, arrows,
    el('div', { className: 'comment-main' },
      el('div', { className: 'meta' }, fold, ' ', nameTag(c.uid, c.deleted ? '' : names[c.uid], post.sub), points, ` · ${since(c.createdAt)} ago`, c.deleted ? null : editedTag(c, 'comment')),
      markdown(c.deleted ? '[deleted]' : c.text, 'post-body'),
      !c.deleted && c.media ? mediaNode(c, 'comment-media') : null,
      el('div', { className: 'actions' },
        !c.deleted && btn('reply', () => slot.replaceChildren(composer('reply', '', (text, media) => addComment(post, c.id, text, media), true))),
        !c.deleted && !mine && report('comment', c.id, postUrl(post.id)),
        !c.deleted && (mine || isAdmin()) && btn('edit', () => slot.replaceChildren(composer('save edit', c.text, async text => { if (text !== c.text) await saveEdit(doc(commentsRef, c.id), c, { text }); await render(); }))),
        !c.deleted && (mine || isMod(info)) && btn('delete', async () => {
          if (!confirm('delete this comment?')) return;
          await updateDoc(doc(commentsRef, c.id), { text: '', media: '', deleted: true, history: [] });
          await render();
        })),
      slot, ...replies));
  fold.onclick = () => { fold.textContent = node.classList.toggle('folded') ? '[+]' : '[–]'; };
  return node;
}

async function addComment(post, parent, text, media = {}) {
  if (await bannedFrom(post.sub)) throw new Error('you are banned from k/' + post.sub);
  await addDoc(commentsRef, { postId: post.id, parent, uid: me().uid, text, ...media, createdAt: Date.now(), up: [me().uid], down: [] });
  if (!statuses[me().uid]?.shadow) await updateDoc(doc(postsRef, post.id), { commentCount: increment(1) });
  const target = parent ? (await getDoc(doc(commentsRef, parent))).data()?.uid : post.uid;
  mention(text, postUrl(post.id)).catch(console.error);
  if (target) await notify(target, parent ? 'replied to your comment' : 'commented on your post', postUrl(post.id));
  await render();
}

async function namesFor(items) {
  const names = {};
  await Promise.all([...new Set(items.map(x => x.uid))].map(async id => { people[id] ??= await load(id); names[id] = people[id]?.username; }));
  return names;
}

const submitButtons = () => [sideButton('Submit a link', '/submit/link'), sideButton('Submit a text post', '/submit')];
const reportsRef = collection(db, 'artifacts', appId, 'public', 'data', 'reports');
const report = (kind, targetId, route, quoted = {}) => btn('report', async () => {
  if (!me()) return window.kinettoApplyCleanRoute('/login');
  const reason = prompt('why are you reporting this?')?.trim();
  if (!reason) return;
  await setDoc(doc(reportsRef, `${me().uid}_${targetId}`), { kind, targetId, route, reason: reason.slice(0, 500), by: me().uid, createdAt: Date.now(), ...quoted });
  alert('thanks, an admin will take a look');
});

async function reportQueue() {
  const list = (await docsOf(reportsRef)).sort((a, b) => a.createdAt - b.createdAt);
  const names = await namesFor(list.map(x => ({ uid: x.by })));
  const close = async x => { await deleteDoc(doc(reportsRef, x.id)); await render(); };
  return box(`reports (${list.length})`, ...(list.length ? list.map(x => el('div', { className: 'card' },
    link(x.route, `reported ${x.kind}`),
    el('div', { textContent: x.reason }),
    x.quote !== undefined && el('blockquote', { textContent: `${x.quoteBy}: ${x.quote || '(attachment)'}` }),
    x.media && el('a', { href: x.media, textContent: 'view attachment', target: '_blank', rel: 'noopener' }),
    el('div', { className: 'meta', textContent: `by ${names[x.by] || 'deleted'} · ${since(x.createdAt)} ago` }),
    btn('dismiss', () => close(x)),
    x.kind !== 'user' && btn('remove ' + x.kind, async () => {
      if (!confirm('remove it?')) return;
      if (x.kind === 'post') await deleteDoc(doc(postsRef, x.targetId));
      else if (x.kind === 'message') await deleteDoc(doc(msgRef, x.targetId));
      else if (x.kind === 'chat') await deleteDoc(doc(chatRef, x.targetId));
      else await updateDoc(doc(commentsRef, x.targetId), { text: '', deleted: true, history: [] });
      await close(x);
    }))) : ['nothing to review']));
}

function markdown(text, className = 'md') {
  const root = el('div', { className });
  const inline = (parent, value) => {
    const pattern = /(`[^`]+`|\*\*[^*]+\*\*|~~[^~]+~~|\*[^*\s][^*]*\*|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g;
    value.split(pattern).forEach((part, i) => {
      if (!part) return;
      if (i % 2 === 0) return linkify(parent, part);
      if (part[0] === '`') return parent.append(el('code', { textContent: part.slice(1, -1) }));
      if (part[0] === '[') {
        const found = part.match(/^\[([^\]]+)\]\((.+)\)$/);
        return parent.append(el('a', { textContent: found[1], href: found[2], title: found[2], target: '_blank', rel: 'noopener noreferrer nofollow' }));
      }
      const [tag, size] = part.startsWith('**') ? ['strong', 2] : part.startsWith('~~') ? ['del', 2] : ['em', 1];
      const node = el(tag);
      inline(node, part.slice(size, -size));
      parent.append(node);
    });
  };
  const lines = String(text || '').split('\n');
  let list = null;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const item = line.match(/^\s*([-*]|\d+\.)\s+(.*)$/);
    if (item) {
      const tag = /\d/.test(item[1]) ? 'OL' : 'UL';
      if (!list || list.tagName !== tag) root.append(list = el(tag.toLowerCase()));
      const li = el('li');
      inline(li, item[2]);
      list.append(li);
      continue;
    }
    list = null;
    if (line.startsWith('```')) {
      const code = [];
      while (++i < lines.length && !lines[i].startsWith('```')) code.push(lines[i]);
      root.append(el('pre', { textContent: code.join('\n') }));
      continue;
    }
    if (!line.trim()) continue;
    if (/^---+$/.test(line)) { root.append(el('hr')); continue; }
    const head = line.match(/^(#{1,3})\s+(.*)$/);
    const quote = line.match(/^>\s?(.*)$/);
    const node = el(head ? 'h' + (head[1].length + 2) : quote ? 'blockquote' : 'p');
    inline(node, head ? head[2] : quote ? quote[1] : line);
    root.append(node);
  }
  return root;
}

const flairTag = x => x.flair ? flairChip(flairsOf(subCache[x.sub]?.flairs).find(f => f.text === x.flair) || { text: x.flair }) : null;
const nameRule = /^[A-Za-z0-9_.-]{3,20}$/;

async function crosspost(x) {
  if (!me()) return window.kinettoApplyCleanRoute('/login');
  const answer = prompt('crosspost to which subkinetto? (leave empty for your profile)');
  if (answer === null) return;
  const id = answer.trim().toLowerCase().replace(/^k\//, '');
  if (id) {
    const info = /^[a-z0-9_]+$/.test(id) && (await getDoc(doc(subsRef, id))).data();
    if (!info) throw new Error('that subkinetto does not exist');
    if (info.type === 'private' && info.ownerUid !== me().uid) throw new Error('that subkinetto is private');
    if (info.banned?.includes(me().uid)) throw new Error('you are banned from k/' + id);
  }
  const code = await newCode();
  await setDoc(doc(postsRef, code), { sub: id, title: x.title, body: x.body || '', link: x.link || '', media: x.media || '', isVideo: Boolean(x.isVideo), nsfw: isNsfw(x), mediaType: x.media ? mediaKind(x) : '', spoiler: Boolean(x.spoiler), blur: Boolean(x.blur), crosspost: x.crosspost || x.id, uid: me().uid, createdAt: Date.now(), up: [me().uid], down: [] });
  window.kinettoApplyCleanRoute('/' + code);
}

async function newCode() {
  let code;
  do { code = Array.from(crypto.getRandomValues(new Uint32Array(7)), n => 'abcdefghijklmnopqrstuvwxyz0123456789'[n % 36]).join(''); }
  while (!/\d/.test(code) || (await getDoc(doc(postsRef, code))).exists());
  return code;
}

async function mention(text, route) {
  const found = [...new Set([...String(text).matchAll(/(?<![\w/])u\/([A-Za-z0-9_.-]+)/g)].map(m => m[1].replace(/\.+$/, '')))].slice(0, 5);
  for (const name of found) {
    const user = await byName(name);
    if (user) await notify(user.uid, 'mentioned you', route);
  }
}

function subStyle(info) {
  document.getElementById('subStyle')?.remove();
  if (!info?.css || isAncient() || sessionStorage.getItem('kinetto_nostyle')) return;
  const safe = info.css.slice(0, 20000).replace(/\\|<|@import[^;]*;?|@font-face|url\s*\(|image-set\s*\(|expression\s*\(/gi, '');
  document.head.append(el('style', { id: 'subStyle', textContent: safe }));
}

async function suggestedUsers() {
  const all = (await docsOf(usersRef)).filter(u => u.username && u.uid !== me()?.uid && !shadowed(u.uid) && !statuses[u.uid]?.banned);
  const following = me() ? (await rels('from', me().uid, 'follow')).map(r => r.to) : [];
  const picks = all.filter(u => !following.includes(u.uid)).sort(() => Math.random() - 0.5).slice(0, 6);
  return box('people to connect with', ...(picks.length ? picks.map(u => {
    const follow = btn('follow', async () => {
      if (!me()) return window.kinettoApplyCleanRoute('/login');
      await relate('follow', me().uid, u.uid);
      await notify(u.uid, 'followed you', '/u/' + me().displayName);
      follow.textContent = 'following';
      follow.disabled = true;
    });
    return el('div', { className: 'suggest' }, nameTag(u.uid, u.username), follow);
  }) : ['nobody new right now']));
}

const settingsDoc = () => doc(db, 'artifacts', appId, 'public', 'data', 'site', 'settings');
let maintenance = false;
function showMaintenance() {
  const closed = maintenance && !isAdmin() && location.pathname !== '/login';
  let screen = $('maintenance');
  if (!closed) return screen?.remove();
  if (screen) return;
  screen = el('div', { id: 'maintenance' }, el('img', { src: document.querySelector('.logo-img').src, alt: 'kinetto' }), el('h2', { textContent: 'Under Maintenance' }), el('p', { textContent: 'We are undergoing maintenance and will return when possible!' }));
  document.body.append(screen);
}

const subCache = {};
const hexColor = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
const flairsOf = list => (list || []).map(f => typeof f === 'string' ? { text: f, bg: '#e8f5e9', color: '#2e7d32' } : f);
function flairChip(flair) {
  if (!flair) return null;
  const chip = el('span', { className: 'flair', textContent: flair.text });
  chip.style.background = hexColor(flair.bg, '#e8f5e9');
  chip.style.borderColor = hexColor(flair.bg, '#4caf50');
  chip.style.color = hexColor(flair.color, '#2e7d32');
  return chip;
}

function flairEditor(list) {
  const rows = el('div', { className: 'flair-editor' });
  const add = (flair = { text: '', bg: '#e8f5e9', color: '#2e7d32' }) => {
    if (rows.children.length >= 20) return;
    const text = Object.assign(input('text', flair.text, 'flair text'), { maxLength: 30 });
    const bg = input('color', hexColor(flair.bg, '#e8f5e9'));
    const color = input('color', hexColor(flair.color, '#2e7d32'));
    const line = el('div', {}, text, ' background ', bg, ' text ', color);
    line.append(btn('remove', () => line.remove()));
    rows.append(line);
  };
  flairsOf(list).forEach(add);
  const node = el('div', {}, rows, btn('add flair', () => add()));
  const read = () => [...rows.children].map(line => {
    const [text, bg, color] = line.querySelectorAll('input');
    return { text: text.value.trim(), bg: bg.value, color: color.value };
  }).filter(f => f.text);
  return { node, read };
}

function userFlairPicker(info) {
  const list = flairsOf(info.userFlairs);
  if (!list.length || !me()) return null;
  const select = el('select', {}, el('option', { value: '', textContent: 'none' }), ...list.map(f => el('option', { value: f.text, textContent: f.text })));
  select.value = people[me().uid]?.userFlairs?.[info.name] || myData.userFlairs?.[info.name] || '';
  select.onchange = async () => {
    await setDoc(userRef(me().uid), { userFlairs: { [info.name]: select.value } }, { merge: true });
    userCache.delete(me().uid);
    delete people[me().uid];
    await render();
  };
  return el('label', { className: 'meta' }, 'your flair here: ', select);
}

function modPanel(info) {
  const area = (value, max) => el('textarea', { value: value || '', maxLength: max });
  const title = input('text', info.title || '');
  const about = area(info.description, 500);
  const sidebar = area(info.sidebar, 5000);
  const submitText = area(info.submitText, 1000);
  const rules = area(info.rules, 3000);
  const type = el('select', {}, el('option', { textContent: 'public' }), el('option', { textContent: 'private' }));
  type.value = info.type || 'public';
  const postFlairs = flairEditor(info.flairs);
  const userFlairs = flairEditor(info.userFlairs);
  const css = Object.assign(area(info.css, 20000), { className: 'css-editor' });
  const nsfw = Object.assign(input('checkbox'), { checked: info.nsfw === true });
  const who = input('text', '', 'username to add as moderator');
  const mods = el('div');
  let modIds = [...(info.mods || [])];
  const drawMods = async () => {
    const names = await namesFor(modIds.map(uid => ({ uid })));
    mods.replaceChildren(...modIds.map(id => el('div', { className: 'suggest' }, names[id] || 'deleted', btn('remove', async () => {
      await updateDoc(doc(subsRef, info.name), { mods: arrayRemove(id) });
      modIds = modIds.filter(v => v !== id);
      await drawMods();
    }))));
  };
  drawMods();
  return el('div', { className: 'card mod-panel' },
    el('b', { textContent: 'moderators' }), mods, who,
    btn('add moderator', async () => {
      const user = await byName(who.value.trim());
      if (!user) throw new Error('user not found');
      if (user.uid === info.ownerUid || modIds.includes(user.uid)) throw new Error('already a moderator');
      await updateDoc(doc(subsRef, info.name), { mods: arrayUnion(user.uid) });
      await notify(user.uid, 'made you a moderator of k/' + info.name, '/k/' + info.name);
      modIds.push(user.uid);
      who.value = '';
      await drawMods();
    }),
    el('b', { textContent: 'settings' }), 'title', title, 'description', about, 'sidebar', sidebar, 'submission text', submitText, 'rules (one per line)', rules, 'type', type, el('label', {}, nsfw, ' NSFW subkinetto (18+ warning before entering)'),
    el('b', { textContent: 'post flairs' }), postFlairs.node,
    el('b', { textContent: 'user flairs' }), userFlairs.node,
    'stylesheet (css, no url() or @import)', css,
    btn('save settings', async () => {
      sessionStorage.removeItem('kinetto_nostyle');
      await updateDoc(doc(subsRef, info.name), { title: title.value.trim() || info.name, description: about.value.trim(), sidebar: sidebar.value.trim(), submitText: submitText.value.trim(), rules: rules.value.trim(), type: type.value, flairs: postFlairs.read(), userFlairs: userFlairs.read(), css: css.value, nsfw: nsfw.checked });
      await render();
    }));
}

function mdBar(box_) {
  const wrap = (before, after = '', sample = 'text') => () => {
    const { selectionStart: from, selectionEnd: to, value } = box_;
    const chosen = value.slice(from, to) || sample;
    const lead = before.endsWith(' ') && from && value[from - 1] !== '\n' && box_.tagName === 'TEXTAREA' ? '\n' : '';
    box_.setRangeText(lead + before + chosen + after, from, to);
    box_.focus();
    box_.setSelectionRange(from + lead.length + before.length, from + lead.length + before.length + chosen.length);
  };
  const tools = [['B', 'bold', '**', '**'], ['I', 'italic', '*', '*'], ['S', 'strikethrough', '~~', '~~'], ['link', 'link', '[', '](https://)'], ['code', 'code', '`', '`']];
  if (box_.tagName === 'TEXTAREA') tools.push(['quote', 'quote', '> ', ''], ['list', 'list', '- ', ''], ['H', 'heading', '# ', '']);
  return el('div', { className: 'md-bar' }, ...tools.map(([label, title, before, after]) => Object.assign(btn(label, wrap(before, after)), { title })));
}
const withBar = box_ => el('div', { className: 'with-bar' }, mdBar(box_), box_);

let commentSort = 'top';
function sortComments(list) {
  const rank = {
    top: score,
    new: c => c.createdAt,
    old: c => -c.createdAt,
    hot: c => Math.sign(score(c)) * Math.log10(Math.max(Math.abs(score(c)), 1)) + c.createdAt / 45000000,
    rising: c => (score(c) + 1) / (hours(c) + 2),
    controversial: c => Math.min(counted(c.up).length, counted(c.down).length)
  }[commentSort];
  return [...list].sort((a, b) => rank(b) - rank(a) || b.createdAt - a.createdAt);
}

async function saveEdit(ref_, old, change) {
  const author = await load(old.uid);
  const now = Date.now();
  const extra_ = { edited: true, editedAt: now };
  if (author?.editLogs !== false) extra_.history = arrayUnion({ at: now, title: old.title || '', text: old.body ?? old.text ?? '' });
  await updateDoc(ref_, { ...change, ...extra_ });
}
function editedTag(x, kind) {
  if (!x.editedAt) return null;
  const text = `(last edited ${since(x.editedAt)} ago)`;
  if (!x.history?.length) return el('span', { className: 'edited', textContent: ' ' + text });
  const a = link(`/edits/${kind}/${x.id}`, ' ' + text);
  a.className = 'edited logged';
  return a;
}

async function editsPage(route) {
  const [, , kind, id] = route.split('/');
  const snap = await getDoc(doc(kind === 'comment' ? commentsRef : postsRef, id));
  const x = snap.data();
  if (!x || x.deleted || shadowed(x.uid) || !x.history?.length) return [nothing()];
  const sub = kind === 'comment' ? (await getDoc(doc(postsRef, x.postId))).data()?.sub : x.sub;
  const info = sub ? (await getDoc(doc(subsRef, sub))).data() : null;
  if (info?.type === 'private' && info.ownerUid !== me()?.uid) return [nothing()];
  const version = (label, title, text) => el('div', { className: 'card version' }, el('div', { className: 'meta', textContent: label }), title && el('b', { textContent: title }), markdown(text));
  return [link(postUrl(kind === 'comment' ? x.postId : id), 'back to the post'), version('current version', x.title, x.body ?? x.text),
    ...[...x.history].reverse().map(h => version('before the edit on ' + new Date(h.at).toLocaleString(), h.title, h.text))];
}

async function userDirectory() {
  const all = (await docsOf(usersRef)).filter(u => u.username && !shadowed(u.uid)).sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const following = me() ? (await rels('from', me().uid, 'follow')).map(r => r.to) : [];
  all.forEach(u => { people[u.uid] = u; });
  return [el('h3', { textContent: `all kinettors (${all.length})` }), ...all.map(u => {
    const follow = u.uid !== me()?.uid && !following.includes(u.uid) && btn('follow', async () => {
      if (!me()) return window.kinettoApplyCleanRoute('/login');
      await relate('follow', me().uid, u.uid);
      await notify(u.uid, 'followed you', '/u/' + me().displayName);
      follow.textContent = 'following';
      follow.disabled = true;
    });
    return el('div', { className: 'user-row' }, u.avatar ? el('img', { src: u.avatar, className: 'face', alt: '' }) : el('span', { className: 'face', textContent: u.username[0].toUpperCase() }),
      el('div', {}, nameTag(u.uid, u.username), el('div', { className: 'meta', textContent: `kinettor for ${since(u.createdAt)}` })), follow);
  })];
}

async function siteStats() {
  const count = async target => (await getCountFromServer(target)).data().count;
  const rows = [['users', usersRef], ['posts', postsRef], ['comments', commentsRef], ['subkinettos', subsRef], ['chat messages', chatRef], ['open reports', reportsRef], ['ads', adsRef]];
  const values = await Promise.all(rows.map(([, target]) => count(target).catch(() => '?')));
  return el('div', { className: 'site-stats' }, el('h3', { textContent: 'site stats' }), ...rows.map(([label], i) => el('div', {}, el('b', { textContent: values[i] }), ' ' + label)));
}

function textColorPicker() {
  const color = input('color', localStorage.getItem('kinetto_textcolor') || '#111111');
  color.oninput = () => { localStorage.setItem('kinetto_textcolor', color.value); applyTextColor(); };
  return el('label', { className: 'text-color' }, 'text color ', color, btn('reset', () => { localStorage.removeItem('kinetto_textcolor'); color.value = '#111111'; applyTextColor(); }));
}
function applyTextColor() {
  document.body.style.setProperty('--msg-color', hexColor(localStorage.getItem('kinetto_textcolor'), '#111111'));
}
applyTextColor();
$('kinettoChatView').insertBefore(textColorPicker(), $('chatBox'));
$('chatForm').before(mdBar($('chatInput')));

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
  const openKey = 'kinetto_modclosed_' + info.name;
  const edit = () => {
    if (tools.children.length) {
      tools.replaceChildren();
      sessionStorage.setItem(openKey, '1');
    } else {
      tools.replaceChildren(modPanel(info));
      sessionStorage.removeItem(openKey);
    }
  };
  if (isMod(info) && !sessionStorage.getItem(openKey)) tools.replaceChildren(modPanel(info));
  const bannerFile = input('file');
  bannerFile.onchange = async () => {
    try {
      await updateDoc(doc(subsRef, info.name), { banner: await storeImage(bannerFile.files[0], 'subbanners') });
      await render();
    } catch (err) { alert(err.message); }
  };
  return [...submitButtons(),
    el('h2', {}, link('/k/' + info.name, 'k/' + info.name)),
    el('b', { textContent: info.title || info.name }),
    rich('div', info.description, 'post-body'), join,
    userFlairPicker(info),
    markdown(info.sidebar),
    info.rules && card('rules', el('ol', { className: 'rules' }, ...info.rules.split('\n').filter(Boolean).map(r => rich('li', r)))),
    info.css && el('div', { className: 'actions' }, btn(sessionStorage.getItem('kinetto_nostyle') ? 'turn on subkinetto style' : 'turn off subkinetto style', async () => {
      if (sessionStorage.getItem('kinetto_nostyle')) sessionStorage.removeItem('kinetto_nostyle');
      else sessionStorage.setItem('kinetto_nostyle', '1');
      await render();
    })), el('hr'),
    el('div', { className: 'meta' }, 'created by ', names[info.ownerUid] ? link('/u/' + names[info.ownerUid], names[info.ownerUid]) : '[deleted]', ` · a community for ${since(info.createdAt)}`),
    isMod(info) && el('div', { className: 'actions' }, btn('mod tools', edit)), isMod(info) && banTools(info), isMod(info) && el('label', { className: 'meta' }, 'banner (1200 x 120 px, up to 5MB): ', bannerFile), tools,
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
  people[x.uid] ??= await load(x.uid);
  if (me()?.uid !== x.uid && (info?.nsfw || x.nsfw || x.blur || people[x.uid]?.nsfw)) {
    const gate = nsfwGate(info?.nsfw ? 'k_' + x.sub : people[x.uid]?.nsfw ? 'u_' + x.uid : 'p_' + id);
    if (gate) return { nodes: [gate], side: [] };
  }
  lastSub = x.sub;
  subStyle(info);
  const all = await docsOf(query(commentsRef, where('postId', '==', id)));
  const names = await namesFor([x, ...all]);
  const mine = me()?.uid === x.uid;
  const power = mine || isMod(info);
  const slot = el('div');
  const body = x.body && markdown(x.body);
  if (body && x.spoiler) reveal(body, 'spoiler');
  const media = x.media && mediaNode(x);
  if (media && (hideNsfw(x) || x.spoiler)) reveal(media, 'blurred');
  const preview = webUrl(x.link) && linkPreview(webUrl(x.link));
  if (preview && hideNsfw(x)) reveal(preview, 'blurred');
  const viewer = me() ? (await load(me().uid)) || {} : {};
  const signature = !viewer.hideSignatures && signatureNode((await load(x.uid))?.signature);
  const flag = (key, label) => btn(x[key] ? 'un' + label : label, async () => { await updateDoc(doc(postsRef, id), { [key]: !x[key] }); await render(); });
  const box_ = composer('comment', '', (text, media) => addComment(x, '', text, media), true);
  const article = el('div', { className: 'post' }, voter(doc(postsRef, id), x), el('div', {},
    rich('b', (x.spoiler ? '[spoiler] ' : '') + x.title, 'title'), nsfwTag(x), flairTag(x), domainTag(x), byline(x, names[x.uid]), preview, body, media, signature,
    el('div', { className: 'actions' },
      btn('comment', () => box_.querySelector('textarea').focus()),
      (mine || isAdmin()) && btn('edit', () => slot.replaceChildren(composer('save edit', x.body || '', async text => { if (text !== x.body) await saveEdit(doc(postsRef, id), x, { body: text }); await render(); }))),
      toggleBtn('saved', id, 'save', 'unsave'),
      (mine || isAdmin()) && btn('edit title', async () => {
        const next = prompt('new title', x.title)?.trim();
        if (!next) return;
        if (next !== x.title) await saveEdit(doc(postsRef, id), x, { title: next.slice(0, 300) });
        await render();
      }),
      btn('crosspost', () => crosspost(x)),
      info && isMod(info) && flag('pinned', 'pin'),
      isAdmin() && flag('globalPinned', 'pin sitewide'),
      mine && btn(x.profilePinned ? 'unpin from profile' : 'pin to profile', async () => { await updateDoc(doc(postsRef, id), { profilePinned: !x.profilePinned }); await render(); }),
      (mine || isMod(info)) && info?.flairs?.length > 0 && btn('flair', () => {
        const select = el('select', {}, el('option', { value: '', textContent: 'no flair' }), ...flairsOf(info.flairs).map(f => el('option', { textContent: f.text })));
        select.value = x.flair || '';
        select.onchange = async () => { await updateDoc(doc(postsRef, id), { flair: select.value }); await render(); };
        slot.replaceChildren(select);
      }),
      shareMenu(x),
      !mine && report('post', id, postUrl(id)),
      toggleBtn('hidden', id, 'hide', 'unhide'),
      power && btn('delete', async () => {
        if (!confirm('delete this post?')) return;
        await deleteDoc(doc(postsRef, id));
        window.kinettoApplyCleanRoute('/home');
      }),
      power && flag('spoiler', 'spoiler'),
      power && btn(x.nsfw || x.blur ? 'unmark nsfw' : 'mark nsfw', async () => { await updateDoc(doc(postsRef, id), { nsfw: !(x.nsfw || x.blur), blur: false }); await render(); })),
    slot));
  const thread = el('div');
  const drawComments = () => thread.replaceChildren(...sortComments(all.filter(c => !c.parent && !shadowed(c.uid))).map(c => commentNode(c, all, names, x, info)));
  drawComments();
  const sorter = el('select', {}, ...['top', 'new', 'old', 'hot', 'rising', 'controversial'].map(n => el('option', { textContent: n })));
  sorter.value = commentSort;
  sorter.onchange = () => { commentSort = sorter.value; drawComments(); };
  const comments = [el('label', { className: 'meta' }, 'sorted by: ', sorter), thread];
  const total = (x.up?.length || 0) + (x.down?.length || 0);
  const short = location.origin + postUrl(id);
  const stats = el('div', { className: 'blue-card' },
    el('div', { textContent: `this post was submitted on ${new Date(x.createdAt).toLocaleDateString()}` }),
    el('div', {}, el('span', { className: 'big', textContent: score(x) }), ` points (${total ? Math.round((x.up?.length || 0) / total * 100) : 0}% upvoted)`),
    el('div', { className: 'short' }, 'shortlink:', el('input', { readOnly: true, value: short, ariaLabel: 'shortlink' }), btn('copy', () => navigator.clipboard.writeText(short))));
  const panel = info ? (await subPanel(info)).slice(2) : [];
  return { nodes: [article, box_, el('b', { textContent: `${all.filter(c => !shadowed(c.uid)).length} comment${all.filter(c => !shadowed(c.uid)).length === 1 ? "" : "s"}` }), ...comments], side: [stats, ...submitButtons(), sideButton('Create your own subkinetto', '/subkinettos/create'), ...panel.filter(n => n.textContent !== 'Create your own subkinetto')] };
}

async function postList(posts, sort) {
  posts = posts.filter(x => !shadowed(x.uid));
  const names = await namesFor(posts);
  return sortPosts([...posts], sort).map(x => postCard(x, names[x.uid]));
}

const INTENT = 'kinetto_intent';
function readIntent() {
  try {
    const saved = JSON.parse(sessionStorage.getItem(INTENT));
    return saved && Date.now() - saved.at < 900000 ? saved : null;
  } catch (err) { return null; }
}
function captureIntent() {
  const params = new URLSearchParams(location.search);
  if (!/^\/submit(\/link)?\/?$/.test(location.pathname) || !params.get('url')) return;
  const intent = { url: params.get('url').slice(0, 2000), title: (params.get('title') || '').slice(0, 300), sub: (params.get('sub') || '').replace(/^k\//, '').slice(0, 21), at: Date.now() };
  try { sessionStorage.setItem(INTENT, JSON.stringify(intent)); } catch (err) {}
  window.kinettoApplyCleanRoute('/submit/link');
}
const afterAuth = () => window.kinettoApplyCleanRoute(readIntent() ? '/submit/link' : '/hot');

async function formNodes(route) {
  myData = me() ? (await load(me().uid)) || {} : {};
  if (route.startsWith('/edits/')) return editsPage(route);
  if (/^\/(admin|messages|notifications|ads)(\/|$)/.test(route)) return extraPage(route);
  if (route === '/about') return [el('p', { textContent: "kinetto is a website where you can post things. that's pretty much about it." })];
  if (!me()) return [el('p', {}, link('/login', 'log in'), ' or ', link('/register', 'register'), readIntent() && route === '/submit/link' ? ' to share this link' : ' first')];
  if (route === '/subkinettos/create') {
    const name = chunky(input('text'));
    const title = chunky(input('text'));
    const about = chunky(el('textarea', { maxLength: 500 }));
    const sidebar = chunky(el('textarea', { maxLength: 5000 }));
    const rules = chunky(el('textarea', { maxLength: 1000 }));
    const type = chunky(el('select', {}, el('option', { textContent: 'public' }), el('option', { textContent: 'private' })));
    const flairList = flairEditor([]);
    const userFlairList = flairEditor([]);
    const nsfwBox = input('checkbox');
    return [el('div', { className: 'register-stack' },
      tall('name', '3 to 21 letters, numbers or _ (this is your k/name and it sticks)', name),
      tall('title', 'shown at the top of your subkinetto', title),
      tall('description', 'what is it for?', about),
      tall('sidebar text', 'rules, links, whatever goes on the side', sidebar),
      tall('submission text', 'shown to people while they write a post', rules),
      tall('type', 'private means only you can see and post for now', type),
      tall('post flairs', 'optional: tags people put on their posts', flairList.node),
      tall('user flairs', 'optional: tags people wear next to their name here', userFlairList.node),
      tall('NSFW', 'people get an 18+ warning before entering', nsfwBox),
      btn('create', async () => {
        const id = name.value.trim().toLowerCase();
        if (!/^[a-z0-9_]{3,21}$/.test(id)) throw new Error('name needs 3 to 21 letters, numbers or _');
        if ((await getDoc(doc(subsRef, id))).exists()) throw new Error('that name is taken');
        await setDoc(doc(subsRef, id), { name: id, title: title.value.trim() || id, description: about.value.trim(), sidebar: sidebar.value.trim(), submitText: rules.value.trim(), type: type.value, flairs: flairList.read(), userFlairs: userFlairList.read(), nsfw: nsfwBox.checked, ownerUid: me().uid, createdAt: Date.now() });
        await save({ subs: arrayUnion(id) });
        await renderTopbar();
        window.kinettoApplyCleanRoute('/k/' + id);
      }))];
  }
  const title = chunky(input('text'));
  title.maxLength = 300;
  const body = chunky(el('textarea', { maxLength: 10000 }));
  const file = chunky(el('input', { type: 'file', accept: 'image/*,video/*,audio/*' }));
  const where_ = chunky(input('text', lastSub, 'leave empty to post on your profile'));
  const address = chunky(input('url', '', 'https://'));
  const textBox = tall('text', 'use the buttons or type markdown', withBar(body));
  const linkBox = tall('link', 'the web address you are sharing', address);
  let kind = 'text';
  const kinds = el('div', { className: 'kind-bar' });
  const pick = next => {
    kind = next;
    textBox.style.display = kind === 'text' ? '' : 'none';
    linkBox.style.display = kind === 'link' ? '' : 'none';
    [...kinds.children].forEach(b => b.classList.toggle('on', b.textContent === kind));
  };
  kinds.append(btn('text', () => pick('text')), btn('link', () => pick('link')));
  kinds.setAttribute('aria-label', 'post type');
  pick(route.endsWith('/link') ? 'link' : 'text');
  const note = el('div');
  const flair = el('select');
  const flairBox = tall('flair', 'optional', flair);
  const showNote = async () => {
    const id = where_.value.trim().toLowerCase().replace(/^k\//, '');
    const info = /^[a-z0-9_]+$/.test(id) ? (await getDoc(doc(subsRef, id))).data() : null;
    note.replaceChildren(info?.submitText ? rich('div', info.submitText, 'post-body') : '');
    flair.replaceChildren(el('option', { value: '', textContent: info?.flairs?.length ? 'no flair' : info ? 'this subkinetto has no flairs yet' : 'type a subkinetto below to see its flairs' }), ...flairsOf(info?.flairs).map(f => el('option', { textContent: f.text })));
  };
  where_.oninput = () => showNote().catch(console.error);
  const intent = route === '/submit/link' && readIntent();
  if (intent) {
    address.value = intent.url;
    title.value = intent.title;
    if (intent.sub) where_.value = intent.sub;
  }
  showNote();
  const nsfwPost = input('checkbox');
  const drafts = draftTools({ inputs: { title, body, url: address, sub: where_, nsfw: nsfwPost }, kind: () => kind, pick });
  if (!(route === '/submit/link' && readIntent())) drafts.restore();
  showNote();
  const submit = btn('submit post', async () => {
    if (!title.value.trim()) throw new Error('add a title');
    const id = where_.value.trim().toLowerCase().replace(/^k\//, '');
    if (id) {
      const info = /^[a-z0-9_]+$/.test(id) && (await getDoc(doc(subsRef, id))).data();
      if (!info) throw new Error('that subkinetto does not exist');
      if (info.type === 'private' && info.ownerUid !== me().uid) throw new Error('that subkinetto is private');
      if (info.banned?.includes(me().uid)) throw new Error('you are banned from k/' + id);
    }
    const chosen = file.files[0];
    if (chosen && (!/^(image|video|audio)\//.test(chosen.type) || chosen.size > 20e6)) throw new Error('images, video or audio only, 20MB max');
    if (kind === 'link' && !webUrl(address.value.trim())) throw new Error('add a link starting with https://');
    submit.disabled = true;
    try {
      const post = { sub: id, title: title.value.trim(), body: kind === 'text' ? body.value.trim() : '', link: kind === 'link' ? webUrl(address.value.trim()).href : '', uid: me().uid, createdAt: Date.now(), up: [me().uid], down: [], flair: id ? flair.value : '', nsfw: nsfwPost.checked };
      if (chosen) {
        const target = ref(storage, `users/${me().uid}/posts/${Date.now()}`);
        await uploadBytes(target, chosen, { cacheControl: 'public, max-age=31536000' });
        post.media = await getDownloadURL(target);
        post.isVideo = chosen.type.startsWith('video/');
        post.mediaType = chosen.type.split('/')[0];
      }
      const code = await newCode();
      await setDoc(doc(postsRef, code), post);
      sessionStorage.removeItem(INTENT);
      drafts.clear();
      mention(post.body, '/' + code).catch(console.error);
      window.kinettoApplyCleanRoute('/' + code);
    } finally { submit.disabled = false; }
  });
  return [el('div', { className: 'register-stack' },
    kinds,
    tall('title', 'required', title),
    textBox,
    linkBox,
    flairBox,
    tall('image, video or audio', '20MB max', file),
    tall('where to post', 'type a subkinetto name', where_, note),
    el('label', {}, nsfwPost, ' mark as NSFW (18+)'),
    submit,
    drafts.node)];
}

let lastSub = '';
let feedTurn = 0;
async function renderTopbar() {
  try {
    await auth.authStateReady();
    await statusReady;
    const subs = await allSubs();
    const mine = me() ? (await load(me().uid))?.subs || [] : [];
    $('mySubs').replaceChildren(...(mine.length ? mine.map(n => link('/k/' + n, 'k/' + n)) : ['none followed yet']));
    const random = subs.filter(k => k.type !== 'private' && !shadowed(k.ownerUid)).sort(() => Math.random() - 0.5);
    $('randomSubs').replaceChildren(...random.map(k => link('/k/' + k.name, k.name)));
    const here = document.body.dataset.route.split('/').slice(0, 3).join('/');
    $('randomSubs').querySelectorAll('a').forEach(a => a.classList.toggle('on', a.dataset.route === here));
  } catch (err) { console.error(err); }
}

async function searchNodes(term) {
  const needle = term.toLowerCase();
  const has = (...values) => values.some(v => String(v || '').toLowerCase().includes(needle));
  const [subs, people, posts] = await Promise.all([allSubs(), docsOf(usersRef), docsOf(postsRef)]);
  const foundSubs = subs.filter(k => k.type !== 'private' && !shadowed(k.ownerUid) && has(k.name, k.title, k.description));
  const foundPeople = people.filter(u => u.username && !shadowed(u.uid) && has(u.username, u.displayName));
  const foundPosts = await postList(visible(posts, subs).filter(x => has(x.title, x.body)), 'top');
  return [el('h3', { textContent: `results for "${term}"` }),
    card('subkinettos', ...(foundSubs.length ? foundSubs.map(k => el('div', {}, link('/k/' + k.name, 'k/' + k.name))) : ['none'])),
    card('users', ...(foundPeople.length ? foundPeople.map(u => el('div', {}, link('/u/' + u.username, 'u/' + u.username))) : ['none'])),
    el('h3', { textContent: 'posts' }), ...(foundPosts.length ? foundPosts : [nothing()])];
}

let postCache = null;
const pageMemory = new Map();
async function fetchPosts(constraints) {
  if (constraints.length) return docsOf(query(postsRef, ...constraints));
  if (!postCache || Date.now() - postCache.at > 15000 || postCache.route !== document.body.dataset.route) postCache = { at: Date.now(), route: document.body.dataset.route, list: await docsOf(postsRef) };
  return postCache.list;
}

async function pagedCards(constraints, filter) {
  const sort = document.body.dataset.sort;
  const scope = document.body.dataset.scope;
  const key = `${document.body.dataset.route}|${scope}|${sort}`;
  const size = [10, 25, 50, 100].includes(myData.perPage) ? myData.perPage : 25;
  const all = (await fetchPosts(constraints)).filter(x => !shadowed(x.uid));
  const global = !constraints.length && ['all', 'home', 'popular'].includes(scope);
  const pinned = all.filter(x => constraints.length ? x.pinned : global && x.globalPinned && !myData.hidden?.includes(x.id));
  const ordered = [...sortPosts([...pinned], 'new'), ...sortPosts(all.filter(x => !pinned.includes(x) && filter(x)), sort)];
  if (!ordered.length) return [];
  const total = Math.ceil(ordered.length / size);
  const list = el('div');
  const bar = el('div', { className: 'pages' });
  const show = async wanted => {
    const page = Math.min(Math.max(wanted, 1), total);
    pageMemory.set(key, page);
    const slice = ordered.slice((page - 1) * size, page * size);
    const names = await namesFor(slice);
    list.style.counterReset = `rank ${(page - 1) * size}`;
    list.replaceChildren(...slice.map(x => postCard(x, names[x.uid])));
    const numbers = [...new Set([1, page - 2, page - 1, page, page + 1, page + 2, total])].filter(n => n >= 1 && n <= total).sort((a, b) => a - b);
    const go = (label, n) => btn(label, async () => { await show(n); $('feed').scrollIntoView(); });
    bar.replaceChildren(
      ...(page > 1 ? [go('‹ prev', page - 1)] : []),
      ...numbers.flatMap((n, i) => {
        const b = go(String(n), n);
        b.className = n === page ? 'on' : '';
        return i && n - numbers[i - 1] > 1 ? [el('span', { textContent: '...' }), b] : [b];
      }),
      ...(page < total ? [go('next ›', page + 1)] : []),
      el('span', { className: 'meta', textContent: `page ${page} of ${total} · ${ordered.length} posts` }));
  };
  await show(pageMemory.get(key) || 1);
  return [list, bar];
}

let karmaAt = 0;
let karmaTotal = 0;
async function updateKarma(force) {
  const user = me();
  if (!user) return;
  if (force || Date.now() - karmaAt > 30000) {
    karmaAt = Date.now();
    const [posts, comments] = await Promise.all([docsOf(query(postsRef, where('uid', '==', user.uid))), docsOf(query(commentsRef, where('uid', '==', user.uid)))]);
    karmaTotal = [...posts, ...comments.filter(c => !c.deleted)].reduce((sum, x) => sum + karma(x), 0);
  }
  const slot = $('karmaCount');
  if (slot) slot.textContent = karmaTotal;
  drawAncient();
}

const hex = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
const range = (value, low, high, fallback) => Number.isFinite(Number(value)) ? Math.min(high, Math.max(low, Number(value))) : fallback;
function signatureNode(sig) {
  if (!sig?.on || !sig.text) return null;
  const node = markdown(sig.text, 'signature');
  const bg = hex(sig.bg, '#ffffff');
  Object.assign(node.style, {
    background: sig.gradient ? `linear-gradient(90deg, ${bg}, ${hex(sig.bg2, '#cce7ff')})` : bg,
    color: hex(sig.color, '#333333'),
    fontFamily: FONTS.includes(sig.font) ? sig.font : 'Verdana',
    fontSize: range(sig.size, 9, 24, 12) + 'px',
    fontWeight: sig.bold ? '700' : '400',
    fontStyle: sig.italic ? 'italic' : 'normal',
    textAlign: ['left', 'center', 'right'].includes(sig.align) ? sig.align : 'left',
    border: `${range(sig.borderWidth, 0, 8, 1)}px ${['solid', 'dashed', 'dotted', 'double'].includes(sig.borderStyle) ? sig.borderStyle : 'solid'} ${hex(sig.borderColor, '#999999')}`,
    borderRadius: range(sig.radius, 0, 24, 0) + 'px',
    padding: range(sig.padding, 0, 24, 8) + 'px'
  });
  node.querySelectorAll('*').forEach(child => { child.style.fontFamily = 'inherit'; });
  node.querySelectorAll('a').forEach(a => { a.style.color = hex(sig.linkColor, '#336699'); });
  return node;
}

function signatureEditor(data) {
  const sig = data.signature || {};
  const check = value => Object.assign(input('checkbox'), { checked: Boolean(value) });
  const choose = (options, value) => {
    const node = el('select', {}, ...options.map(o => el('option', { textContent: o })));
    node.value = value;
    return node;
  };
  const slider = (low, high, value) => Object.assign(el('input', { type: 'range', min: low, max: high }), { value });
  const controls = {
    on: ['show my signature on my posts', check(sig.on)],
    text: ['text (markdown, k/name and u/name work)', el('textarea', { maxLength: 500, value: sig.text || '' })],
    bg: ['background color', input('color', hex(sig.bg, '#ffffff'))],
    gradient: ['fade into a second color', check(sig.gradient)],
    bg2: ['second color', input('color', hex(sig.bg2, '#cce7ff'))],
    color: ['font color', input('color', hex(sig.color, '#333333'))],
    linkColor: ['link color', input('color', hex(sig.linkColor, '#336699'))],
    font: ['font', choose(FONTS, sig.font || 'Verdana')],
    size: ['font size', slider(9, 24, sig.size ?? 12)],
    bold: ['bold', check(sig.bold)],
    italic: ['italic', check(sig.italic)],
    align: ['alignment', choose(['left', 'center', 'right'], sig.align || 'left')],
    borderColor: ['border color', input('color', hex(sig.borderColor, '#999999'))],
    borderStyle: ['border style', choose(['solid', 'dashed', 'dotted', 'double'], sig.borderStyle || 'solid')],
    borderWidth: ['border thickness', slider(0, 8, sig.borderWidth ?? 1)],
    radius: ['rounded corners', slider(0, 24, sig.radius ?? 0)],
    padding: ['inner spacing', slider(0, 24, sig.padding ?? 8)]
  };
  const read = () => Object.fromEntries(Object.entries(controls).map(([name, [, c]]) => [name, c.type === 'checkbox' ? c.checked : c.type === 'range' ? Number(c.value) : c.value]));
  const preview = el('div');
  const draw = () => preview.replaceChildren(signatureNode({ ...read(), on: true }) || el('small', { textContent: 'type something to see a preview' }));
  Object.values(controls).forEach(([, c]) => c.addEventListener('input', draw));
  draw();
  const hideOthers = check(data.hideSignatures);
  return [...Object.values(controls).map(([label, c]) => row(label, '', c)),
    row('preview', '', preview),
    row('hide signatures', 'do not show other people’s signatures to me', hideOthers),
    btn('save signature', async () => { await save({ signature: read(), hideSignatures: hideOthers.checked }); alert('saved'); })];
}

async function bannedFrom(sub) {
  if (!sub) return false;
  return Boolean((await getDoc(doc(subsRef, sub))).data()?.banned?.includes(me().uid));
}

function banTools(info) {
  const who = input('text', '', 'username to ban from k/' + info.name);
  const list = el('div');
  namesFor((info.banned || []).map(uid => ({ uid }))).then(names => list.replaceChildren(...(info.banned || []).map(id => el('div', { className: 'suggest' }, names[id] || 'deleted', btn('unban', async () => {
    await updateDoc(doc(subsRef, info.name), { banned: arrayRemove(id) });
    await render();
  })))));
  return card('banned users', who, btn('ban', async () => {
    const user = await byName(who.value.trim());
    if (!user) throw new Error('user not found');
    if (user.uid === info.ownerUid) throw new Error('you cannot ban the owner');
    await updateDoc(doc(subsRef, info.name), { banned: arrayUnion(user.uid), mods: arrayRemove(user.uid) });
    await notify(user.uid, 'banned you from k/' + info.name, '/k/' + info.name);
    await render();
  }), list);
}

async function feedFilter(subs) {
  const scope = document.body.dataset.scope;
  const open = x => visible([x], subs).length > 0;
  if (scope === 'all') return open;
  if (scope === 'popular') return x => open(x) && score(x) > 1;
  if (scope === 'users') return x => open(x) && !x.sub;
  const uid = me()?.uid;
  if (scope === 'home') {
    const followed = uid ? (await load(uid))?.subs || [] : [];
    return followed.length ? x => open(x) && (!x.sub || followed.includes(x.sub) || x.uid === uid) : open;
  }
  if (!uid) return () => false;
  if (scope === 'mod') return x => open(x) && subs.some(k => k.name === x.sub && (k.ownerUid === uid || k.mods?.includes(uid)));
  if (scope === 'following') {
    const ids = (await rels('from', uid, 'follow')).map(x => x.to);
    return x => open(x) && ids.includes(x.uid);
  }
  const [a, b] = await Promise.all([rels('from', uid, 'friend'), rels('to', uid, 'friend')]);
  const ids = [...a.map(x => x.to), ...b.map(x => x.from)];
  return x => open(x) && ids.includes(x.uid);
}

async function subPage(name, subs) {
  const info = subs.find(k => k.name === name);
  if (info?.nsfw && info.ownerUid !== me()?.uid) {
    const gate = nsfwGate('k_' + name);
    if (gate) return { nodes: [gate], side: [] };
  }
  subStyle(info);
  if (!info || shadowed(info.ownerUid)) return { nodes: [], side: [] };
  lastSub = name;
  if (info.type === 'private' && info.ownerUid !== me()?.uid) return { nodes: [el('p', { textContent: 'this subkinetto is private' })], side: [] };
  const cards = await pagedCards([where('sub', '==', name)], () => true);
  return { nodes: [info.banner && el('img', { src: info.banner, className: 'sub-banner', alt: '' }), ...(cards.length ? cards : [nothing()])].filter(Boolean), side: await subPanel(info) };
}

async function renderFeed(route) {
  const head = route.split('/')[1];
  const isPost = head === 'post' || /^(?=[a-z]*\d)[a-z0-9]{7}$/.test(head);
  const mine = ++feedTurn;
  $('sideExtra').replaceChildren();
  $('sideDefault').style.display = '';
  $('kinettoInfoBanner').style.display = ['home', ...SORTS].includes(head) ? '' : 'none';
  if (!isPost && !['browse', 'k', 'search', 'home', 'popular', 'all', 'mod', 'friends', 'following', 'users', ...SORTS].includes(head)) return;
  const feed = $('feed');
  const empty = $('emptyPostsMsg');
  feed.replaceChildren();
  empty.style.display = 'none';
  try {
    await auth.authStateReady();
    await statusReady;
    const data = me() ? (await load(me().uid)) || {} : {};
    myData = data;
    mySaved = data.saved || [];
    myHidden = data.hidden || [];
    let result;
    if (head === 'browse') {
      result = { nodes: await browsePage() };
    } else if (head === 'search') {
      result = { nodes: await searchNodes(decodeURIComponent(route.slice(8))) };
    } else {
      const subs = await allSubs();
      if (head !== 'k' && !isPost && document.body.dataset.scope === 'users') result = { nodes: await userDirectory() };
      else if (isPost) result = await postPage(head === 'post' ? route.split('/')[2] : head, subs);
      else if (head === 'k') result = await subPage(route.split('/')[2].toLowerCase(), subs);
      else {
        const allowed = await feedFilter(subs);
        result = { nodes: await pagedCards([], x => allowed(x) && !data.hidden?.includes(x.id)) };
      }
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
let stopMessages = [];
async function render() {
  updateKarma().catch(console.error);
  subStyle(null);
  showMaintenance();
  stopMessages.forEach(stop => stop());
  stopMessages = [];
  const route = document.body.dataset.route || '/hot';
  renderFeed(route);
  const isForm = /^\/(submit|subkinettos|about|admin|messages|notifications|ads|edits)(\/|$)/.test(route);
  const view = isForm ? $('kinettoFormView') : route.startsWith('/u/') ? $('kinettoUserView') : route.startsWith('/prefs') ? $('kinettoPrefsView') : null;
  const mine = ++turn;
  if (!view) return;
  try {
    await auth.authStateReady();
    await statusReady;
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
  const born = new Date(user.metadata.creationTime).getTime();
  if (!data && Date.now() - born > 30000) {
    const name = (user.displayName || user.email.split('@')[0]).replace(/[^A-Za-z0-9_.-]/g, '').slice(0, 20).padEnd(3, '_');
    data = { uid: user.uid, username: name, usernameLower: name.toLowerCase(), displayName: name, email: user.email, color: colorFor(user.uid), points: 0, createdAt: new Date(born).toISOString() };
    await save(data);
    if (!user.displayName) await updateProfile(user, { displayName: name });
    renderLoggedInHeader(name, 0);
  }
  if (data) {
    background(data.bg);
    await save({ lastLogin: Date.now(), lastSeen: Date.now() });
  }
  render();
});
setInterval(() => { if (me() && !document.hidden) updateDoc(userRef(me().uid), { lastSeen: Date.now() }).catch(() => {}); }, 60000);

const data_ = name => collection(db, 'artifacts', appId, 'public', 'data', name);
const adminsRef = data_('admins'), statusRef = data_('status'), badgesRef = data_('badges'), noticesRef = data_('notices'), adsRef = data_('ads'), msgRef = data_('messages'), notifRef = data_('notifications');
let statusLoaded;
const statusReady = new Promise(done => { statusLoaded = done; setTimeout(done, 3000); });
let admins = new Set(), statuses = {}, badges = {}, notices = [], stopNotifs = null, adList = null;
const people = {};
const isAdmin = () => Boolean(me() && (me().uid === OWNER || admins.has(me().uid)));
const shadowed = uid => statuses[uid]?.shadow && uid !== me()?.uid && !isAdmin();

function nameTag(uid, username, sub) {
  if (!username) return el('span', { textContent: '[deleted]' });
  const person = people[uid] || {};
  const name = link('/u/' + username, username);
  name.style.color = person.nameColor || '';
  const mineHere = sub && people[uid]?.userFlairs?.[sub];
  const userFlair = mineHere && flairsOf(subCache[sub]?.userFlairs).find(f => f.text === mineHere);
  return el('span', {}, name, userFlair ? flairChip(userFlair) : '', statuses[uid]?.banned && el('span', { className: 'banned-tag', textContent: 'banned' }) || '', ...(person.badges || []).filter(id => badges[id]).map(id => el('img', { src: badges[id].image, title: badges[id].name, alt: badges[id].name, className: 'badge' })));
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
    const node = markdown(n.text, 'md notice');
    node.style.background = n.color;
    node.style.color = hexColor(n.textColor, '#222222');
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
  await uploadBytes(target, file, { cacheControl: 'public, max-age=31536000' });
  return getDownloadURL(target);
}

async function squared(file) {
  if (!file?.type.startsWith('image/')) throw new Error('choose an image');
  const image = await createImageBitmap(file);
  const side = Math.min(image.width, image.height);
  const canvas = el('canvas', { width: 64, height: 64 });
  canvas.getContext('2d').drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, 64, 64);
  const blob = await new Promise(done => canvas.toBlob(done, 'image/png'));
  return new File([blob], 'badge.png', { type: 'image/png' });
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
    const edit = async change => { await setDoc(userRef(u.uid), change, { merge: true }); delete people[u.uid]; userCache.delete(u.uid); alert('done'); };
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
  const text = el('textarea', { placeholder: 'notice text (markdown and links work)', maxLength: 1000 });
  const color = input('color', '#fff9c4');
  const textColor = input('color', '#222222');
  const pending = await docsOf(query(adsRef, where('approved', '==', false)));
  const live = await docsOf(query(adsRef, where('approved', '==', true)));
  await namesFor([...pending, ...live]);
  const adRow = a => el('div', {}, el('img', { src: a.image, className: 'ad-preview', alt: '' }), el('div', {}, 'submitted by ', nameTag(a.uid, people[a.uid]?.username)), el('a', { textContent: a.url, href: /^https?:\/\//.test(a.url) ? a.url : '#', target: '_blank', rel: 'noopener noreferrer' }),
    !a.approved && btn('approve', async () => { await updateDoc(doc(adsRef, a.id), { approved: true }); adList = null; await render(); }),
    btn('delete', async () => { await deleteDoc(doc(adsRef, a.id)); adList = null; await render(); }));
  const main = [
    box('maintenance mode', el('div', { textContent: maintenance ? 'the site is CLOSED to everyone but admins' : 'the site is open' }), btn(maintenance ? 'turn off' : 'turn on', async () => {
      if (!confirm(maintenance ? 'open the site again?' : 'close the site to everyone but admins?')) return;
      await setDoc(settingsDoc(), { maintenance: !maintenance }, { merge: true });
      maintenance = !maintenance;
      await render();
    })),
    await reportQueue(),
    box('manage a user', who, btn('open', manage), panel),
    box('new badge (square, 64 x 64 px; other shapes get cropped)', badgeName, badgeFile, btn('create', async () => {
      if (!badgeName.value.trim()) throw new Error('name the badge');
      await addDoc(badgesRef, { name: badgeName.value.trim(), image: await storeImage(await squared(badgeFile.files[0]), 'badges') });
      alert('created');
    })),
    box('site notices', withBar(text), el('label', {}, 'background ', color), el('label', {}, 'text color ', textColor), btn('post notice', async () => { if (text.value.trim()) await addDoc(noticesRef, { text: text.value.trim(), color: color.value, textColor: textColor.value, createdAt: Date.now() }); text.value = ''; await render(); }),
      ...notices.map(n => {
      const back = input('color', hexColor(n.color, '#fff9c4'));
      const front = input('color', hexColor(n.textColor, '#222222'));
      return el('div', { className: 'notice-row' }, el('div', { textContent: n.text }), el('label', {}, 'background ', back), el('label', {}, 'text ', front),
        btn('save colors', async () => { await updateDoc(doc(noticesRef, n.id), { color: back.value, textColor: front.value }); await render(); }),
        btn('remove', async () => { await deleteDoc(doc(noticesRef, n.id)); await render(); }));
    })),
    box('ads waiting for approval', ...(pending.length ? pending.map(adRow) : ['none'])),
    box('live ads', ...(live.length ? live.map(adRow) : ['none']))
  ];
  return [el('div', { className: 'admin-cols' }, el('div', {}, ...main), await siteStats())];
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
    return [el('h3', { textContent: 'ads on kinetto' }), current.length ? gallery : nothing(), box('submit an ad: image must be 300 x 250 px, up to 5MB', file, url, btn('send for approval', async () => {
      if (!/^https?:\/\//.test(url.value.trim())) throw new Error('add a link starting with https://');
      await addDoc(adsRef, { uid, url: url.value.trim(), image: await storeImage(file.files[0], 'ads'), approved: false });
      alert('sent! an admin will review it');
      window.kinettoApplyCleanRoute('/home');
    }))];
  }
  if (head === 'notifications') {
    const holder = el('div');
    const fresh = new Set();
    stopMessages = [onSnapshot(query(notifRef, where('to', '==', uid)), snap => {
      const list = snap.docs.map(d => ({ ...d.data(), id: d.id })).filter(n => !shadowed(n.from)).sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
      list.filter(n => !n.read).forEach(n => { fresh.add(n.id); updateDoc(doc(notifRef, n.id), { read: true }).catch(console.error); });
      holder.replaceChildren(...(list.length ? list.map(n => el('div', { className: 'note' + (fresh.has(n.id) ? ' unread' : '') }, link(n.route, n.text), el('div', { className: 'meta', textContent: since(n.createdAt) + ' ago' }))) : [nothing()]));
    }, err => { holder.textContent = 'could not load notifications: ' + err.message; })];
    return [el('h3', { textContent: 'notifications' }), holder];
  }
  return messagesPage(uid, arg);
}

async function messagesPage(uid, arg) {
  const other = arg ? await byName(decodeURIComponent(arg)) : null;
  const list = el('div', { className: 'dm-list' });
  const thread = el('div', { className: 'dm-thread' });
  const search = input('text', '', 'start a chat: username');
  const open_ = () => search.value.trim() && window.kinettoApplyCleanRoute('/messages/' + encodeURIComponent(search.value.trim()));
  search.onkeydown = event => { if (event.key === 'Enter') open_(); };
  const sides = { from: [], to: [] };
  const draw = async () => {
    const all = [...sides.from, ...sides.to].filter(m => !shadowed(m.from)).sort((a, b) => a.createdAt - b.createdAt);
    const latest = new Map();
    all.forEach(m => latest.set(m.from === uid ? m.to : m.from, m));
    const ids = [...latest.keys()].reverse();
    await namesFor(ids.map(id => ({ uid: id })));
    list.replaceChildren(el('div', { className: 'dm-new' }, search, btn('go', open_)), ...ids.filter(id => people[id]).map(id => {
      const person = people[id];
      const item = link('/messages/' + person.username, '');
      item.className = 'dm-item' + (other?.uid === id ? ' on' : '');
      item.append(person.avatar ? el('img', { src: person.avatar, alt: '' }) : el('span', { className: 'dm-face', textContent: person.username[0].toUpperCase() }),
        el('span', { className: 'dm-peek' }, el('b', { textContent: person.username }), el('span', { textContent: latest.get(id).text || 'sent a file' })));
      item.addEventListener('click', event => { event.preventDefault(); event.stopPropagation(); window.kinettoApplyCleanRoute('/messages/' + person.username); });
      return item;
    }));
    if (other) {
      const mine = all.filter(m => [m.from, m.to].includes(other.uid));
      thread.replaceChildren(...(mine.length ? mine.map(m => el('div', { className: 'bubble' + (m.from === uid ? ' mine' : '') },
        m.media && el(m.isVideo ? 'video' : 'img', { src: m.media, controls: true, alt: 'attachment' }),
        m.text && markdown(m.text),
        el('small', { textContent: new Date(m.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) + (m.edited ? ' · edited' : '') }),
        m.from !== uid && el('div', { className: 'actions' }, report('message', m.id, '/admin', { quote: m.text.slice(0, 500), quoteBy: other.username, media: m.media || '' })),
        m.from === uid && el('div', { className: 'actions' },
          btn('edit', async () => {
            const next = prompt('edit message', m.text);
            if (next !== null && (next.trim() || m.media)) await updateDoc(doc(msgRef, m.id), { text: next.trim().slice(0, 2000), edited: true });
          }),
          btn('delete', async () => { if (confirm('delete this message?')) await deleteDoc(doc(msgRef, m.id)); })))) : [el('p', { textContent: 'say hi' })]));
      thread.scrollTop = thread.scrollHeight;
    }
  };
  stopMessages = ['from', 'to'].map(side => onSnapshot(query(msgRef, where(side, '==', uid)), snap => { sides[side] = snap.docs.map(d => ({ ...d.data(), id: d.id })); draw(); }, console.error));
  const text = input('text', '', 'write a message');
  text.maxLength = 2000;
  const file = el('input', { type: 'file', accept: 'image/*,video/*', className: 'dm-file' });
  const send = async () => {
    const value = text.value.trim();
    const chosen = file.files[0];
    if (chosen && (!/^(image|video)\//.test(chosen.type) || chosen.size > 20e6)) throw new Error('images or video only, 20MB max');
    if ((!value && !chosen) || !other || other.uid === uid) return;
    if ((await rels('from', other.uid, 'block')).some(r => r.to === uid)) throw new Error('you cannot message this user');
    text.value = '';
    try {
      const message = { from: uid, to: other.uid, text: value, createdAt: Date.now() };
      if (chosen) {
        const target = ref(storage, `users/${uid}/dm/${crypto.randomUUID()}`);
        await uploadBytes(target, chosen, { cacheControl: 'public, max-age=31536000' });
        message.media = await getDownloadURL(target);
        message.isVideo = chosen.type.startsWith('video/');
        file.value = '';
      }
      await addDoc(msgRef, message);
    } catch (err) {
      text.value = value;
      throw err;
    }
    await notify(other.uid, 'sent you a message', '/messages/' + me().displayName);
  };
  const sendButton = btn('send', send);
  text.onkeydown = event => { if (event.key === 'Enter') sendButton.click(); };
  const pane = other
    ? el('div', { className: 'dm-pane' }, el('div', { className: 'dm-head' }, link('/u/' + other.username, other.username)), thread, el('div', { className: 'dm-form' }, el('label', { className: 'attach', title: 'add image or video' }, el('img', { src: UPLOAD_ICON, alt: 'attach' }), file), text, sendButton))
    : el('div', { className: 'dm-pane dm-empty', textContent: arg ? 'user not found' : 'pick a chat or start a new one' });
  return [textColorPicker(), other && mdBar(text), el('div', { className: 'dm' }, list, pane)].filter(Boolean);
}

const listen = (target, use) => onSnapshot(target, snap => { use(snap.docs.map(d => ({ ...d.data(), id: d.id }))); }, console.error);
listen(adminsRef, list => { admins = new Set(list.map(a => a.id)); adminLink(); showMaintenance(); });
let lastStatus = '';
listen(statusRef, list => {
  statuses = Object.fromEntries(list.map(x => [x.id, x]));
  showStatus();
  statusLoaded();
  const next = list.filter(x => x.banned || x.shadow).map(x => `${x.id}:${x.banned}:${x.shadow}`).join();
  if (next !== lastStatus) {
    lastStatus = next;
    startChat();
    render();
  }
});
listen(badgesRef, list => { badges = Object.fromEntries(list.map(b => [b.id, b])); });
listen(noticesRef, list => { notices = list.sort((a, b) => b.createdAt - a.createdAt); showNotices(); });

onSnapshot(settingsDoc(), snap => { maintenance = Boolean(snap.data()?.maintenance); showMaintenance(); }, console.error);

function adminLink() {
  $('adminLink').style.display = isAdmin() ? '' : 'none';
}

onAuthStateChanged(auth, user => {
  if (stopNotifs) stopNotifs();
  stopNotifs = null;
  adminLink();
  showStatus();
  showMaintenance();
  if (user) stopNotifs = listen(query(notifRef, where('to', '==', user.uid)), list => {
    const unread = list.filter(n => !n.read).length;
    const count = $('notifCount');
    if (count) count.textContent = unread ? ` ${unread}` : '';
    document.title = (unread ? `(${unread}) ` : '') + 'kinetto: the back page of the internet';
    notifUnread = unread;
  });
});

const isAncient = () => document.documentElement.classList.contains('theme-ancient');
function ancientCard(x, author) {
  const external = webUrl(x.link);
  const text = (x.globalPinned || x.pinned ? '[pinned] ' : '') + (x.spoiler ? '[spoiler] ' : '') + x.title;
  const title = external ? outside(external, { textContent: text }) : link(postUrl(x.id), text);
  title.className = 'title';
  const points = el('span');
  const paint = () => { points.textContent = `${score(x)} point${score(x) === 1 ? '' : 's'} `; };
  const arrows = voter(doc(postsRef, x.id), x, paint);
  return el('div', { className: 'post old-post' }, arrows, el('div', {},
    el('div', {}, title, ' ', nsfwTag(x), flairTag(x), domainTag(x)),
    el('div', { className: 'meta' }, points, `posted ${since(x.createdAt)} ago by `, nameTag(x.uid, author, x.sub), ' in ', x.sub ? link('/k/' + x.sub, x.sub) : 'self', ' ',
      Object.assign(link(postUrl(x.id), `${x.commentCount || 0} comments`), { className: 'count' }))));
}

function setTheme(name) {
  const ancient = name === 'ancient';
  const changed = ancient !== isAncient();
  if (ancient) document.getElementById('subStyle')?.remove();
  if (changed) setTimeout(() => render(), 0);
  document.documentElement.classList.toggle('theme-ancient', ancient);
  try { localStorage.setItem('kinetto_theme', ancient ? 'ancient' : 'kin'); } catch (err) {}
  drawAncient();
}

function drawAncientHeader() {
  const route = document.body.dataset.route || '/hot';
  const head = route.split('/')[1];
  const set = head === 'prefs' ? '.prefs-tab-bar' : head === 'u' ? '.profile-tab-bar' : head === 'k' ? '.entity-tab-bar' : '';
  const tabs = set
    ? [...document.querySelectorAll(set + ' .tab-btn')].map(b => [b.textContent, b.dataset.route, b.classList.contains('is-active')])
    : ['hot', 'new', 'browse'].map(n => [n, '/' + n, head === n]);
  $('oldTabs').replaceChildren(...tabs.map(([label, target, on]) => Object.assign(link(target, label), { className: 'old-tab' + (on ? ' on' : '') })));
  $('oldTitle').textContent = head === 'u' || head === 'k' ? `${head}/${decodeURIComponent(route.split('/')[2])}` : '';
}

function drawAncientUser() {
  const user = me();
  const parts = user
    ? [link('/u/' + user.displayName, user.displayName || 'you'), ` (${karmaTotal})`, link('/notifications', 'notifications'), link('/messages', 'messages'), link('/prefs', 'preferences')]
    : [el('span', {}, 'want to join? ', link('/register', 'register'), ' in seconds')];
  parts.push(link('/submit', 'submit'), link('/faq', 'help'), link('/blog', 'blog'), link('/global-chat', 'chat'));
  if (isAdmin()) parts.push(link('/admin', 'admin'));
  if (user) parts.push(btn('logout', async () => { await signOut(auth); window.kinettoApplyCleanRoute('/hot'); }));
  const joined = [];
  parts.forEach((part, i) => {
    if (i) joined.push(user && i === 1 ? '' : ' | ');
    joined.push(part);
  });
  $('oldUser').replaceChildren(...joined);
  $('oldLogin').hidden = Boolean(user);
}

async function drawCommunities() {
  const subs = (await allSubs()).filter(k => k.type !== 'private' && !shadowed(k.ownerUid)).sort(() => Math.random() - 0.5).slice(0, 8);
  $('oldSubs').replaceChildren(...subs.map(k => link('/k/' + k.name, k.name)));
}

function drawAncient() {
  if (!isAncient() || !$('oldTabs')) return;
  drawAncientHeader();
  drawAncientUser();
}

async function browsePage() {
  const subs = (await allSubs()).filter(k => k.type !== 'private' && !shadowed(k.ownerUid)).sort((a, b) => a.name.localeCompare(b.name));
  const places = [['users', '/users'], ['popular', '/popular'], ['all', '/all'], ['home', '/home'], ['friends', '/friends'], ['following', '/following'], ['mod', '/mod'], ['global chat', '/global-chat'], ['messages', '/messages'], ['notifications', '/notifications'], ['preferences', '/prefs'], ['submit a link', '/submit/link'], ['submit a text post', '/submit'], ['create a subkinetto', '/subkinettos/create'], ['submit an ad', '/ads/submit'], ['about', '/about'], ['rules', '/rules'], ...(isAdmin() ? [['admin panel', '/admin']] : [])];
  return [el('h3', { textContent: 'go to' }), el('div', { className: 'browse-links' }, ...places.map(([label, route]) => link(route, label))),
    el('h3', {}, `browse subkinettos (${subs.length})`), link('/subkinettos/create', 'create your own subkinetto'),
    ...subs.map(k => el('div', { className: 'browse-row' }, link('/k/' + k.name, 'k/' + k.name), el('span', { textContent: k.description || k.title || '' })))];
}

function buildAncient() {
  const search = el('input', { type: 'text', ariaLabel: 'search kinetto' });
  const form = el('form', { className: 'old-search' }, search, el('button', { type: 'submit', textContent: 'search' }));
  form.onsubmit = event => {
    event.preventDefault();
    if (search.value.trim()) window.kinettoApplyCleanRoute('/search/' + encodeURIComponent(search.value.trim()));
  };
  const logo = link('/hot', '');
  logo.className = 'old-logo';
  logo.append(el('img', { src: document.querySelector('.logo-img').src, alt: 'kinetto' }));
  logo.onclick = event => { event.preventDefault(); event.stopPropagation(); window.kinettoApplyCleanRoute('/hot'); };
  document.querySelector('.site-header').before(el('header', { id: 'ancientHeader' },
    el('div', { id: 'oldUser' }),
    el('div', { className: 'old-row' }, logo, el('div', { className: 'old-bar' }, el('nav', { id: 'oldTabs' }), el('b', { id: 'oldTitle' })), form)));

  const name = el('input', { type: 'text', ariaLabel: 'username', autocomplete: 'username' });
  const pass = el('input', { type: 'password', ariaLabel: 'password', autocomplete: 'current-password' });
  const remember = el('input', { type: 'checkbox' });
  const status = el('div', { className: 'old-status' });
  const login = el('form', { id: 'oldLogin' }, el('div', { className: 'old-pair' }, name, pass),
    el('div', { className: 'old-pair' }, el('label', {}, remember, ' remember me'), el('button', { type: 'submit', textContent: 'login' })), status);
  login.onsubmit = event => {
    event.preventDefault();
    $('loginIdentifier').value = name.value;
    $('loginPassword').value = pass.value;
    $('rememberMeCheckbox').checked = remember.checked;
    loginSubmitBtn.click();
  };
  new MutationObserver(() => { status.textContent = loginStatusMsg.textContent; }).observe(loginStatusMsg, { childList: true });
  const column = document.querySelector('.sidebar-column');
  column.prepend(login, el('div', { className: 'old-communities' }, el('b', { textContent: 'other communities' }), el('div', { id: 'oldSubs' })));

  document.querySelector('.site-footer').append(el('div', { className: 'old-legal' }, 'use of this site constitutes acceptance of our ', link('/terms', 'user agreement'), ' and ', link('/privacy', 'privacy policy'), '. © 2026 kinetto'));
  window.addEventListener('kroute', drawAncient);
  onAuthStateChanged(auth, async user => {
    drawAncient();
    if (!user) return;
    const data = await load(user.uid);
    if (data?.theme) setTheme(data.theme);
  });
  let saved = 'kin';
  try { saved = localStorage.getItem('kinetto_theme') || 'kin'; } catch (err) {}
  setTheme(saved);
  drawCommunities().catch(console.error);
}
buildAncient();
if (isAncient()) window.dispatchEvent(new Event('kroute'));
captureIntent();
const topBar = document.querySelector('.top-bar');
topBar.addEventListener('wheel', event => {
  if (topBar.scrollWidth <= topBar.clientWidth || Math.abs(event.deltaY) <= Math.abs(event.deltaX) || event.target.closest('.my-subs')) return;
  event.preventDefault();
  topBar.scrollLeft += event.deltaY;
}, { passive: false });
window.kinettoReady = true;
