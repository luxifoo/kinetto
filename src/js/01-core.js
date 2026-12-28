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
  arrayUnion,
  arrayRemove,
  increment,
  updateDoc
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

import { getStorage, ref, uploadBytes, getDownloadURL } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-storage.js";

const _cfg = atob(
  "eyJhcGlLZXkiOiJBSXphU3lCbWFtX0lPT0VuX0VQYmpjWkJjOXhCVnNiSGx5Vk12LUkiLCJhdXRoRG9tYWluIjoia2luZXR0b25ldC5maXJlYmFzZWFwcC5jb20iLCJwcm9qZWN0SWQiOiJraW5ldHRvbmV0Iiwic3RvcmFnZUJ1Y2tldCI6ImtpbmV0dG9uZXQuZmlyZWJhc2VzdG9yYWdlLmFwcCIsIm1lc3NhZ2luZ1NlbmRlcklkIjoiNzQ2NzQ5MjYzMjk5IiwiYXBwSWQiOiIxOjc0Njc0OTI2MzI5OTp3ZWI6ODMxYTllM2E1MWFmNTRlNWQxZDE3NiIsIm1lYXN1cmVtZW50SWQiOiJHLUJHOEUwMUVYUjEifQ=="
);
const firebaseConfig = JSON.parse(_cfg);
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
  const pattern = /(https?:\/\/[^\s]+|www\.[^\s]+|(?<![\w\/])[uk]\/[A-Za-z0-9_-]+)/g;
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
  linkify(line, String(data.text));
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
      chatBox.replaceChildren(...snap.docs.map(d => d.data()).filter(m => !shadowed(m.uid)).map(renderMessage));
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
    ' (' + (points || 0) + ') | ',
    headerLink('auth-icon-link', '/notifications', 'notifications', 'https://assets.scu.edu/images/icon/bell.png', 'auth-icon is-grayscale'),
    Object.assign(document.createElement('b'), { id: 'notifCount', textContent: notifUnread ? ' ' + notifUnread : '' }),
    ' | ',
    headerLink('auth-icon-link', '/messages', 'messages', 'https://assets.scu.edu/images/icon/comment.png', 'auth-icon'),
    ' | ',
    preferences,
    ' | ',
    logout
  );
  window.kinettoUpdateHeaderPadding();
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
  if (!/^[A-Za-z0-9_-]+$/.test(username)) {
    setStatus(regStatusMsg, 'usernames can only use letters, numbers, _ and -');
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
    window.kinettoApplyCleanRoute('/hot');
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
    window.kinettoApplyCleanRoute('/hot');
  } catch (err) {
    setStatus(loginStatusMsg, err?.message || 'could not log in.');
  } finally {
    loginSubmitBtn.disabled = false;
  }
});
