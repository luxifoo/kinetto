(function() {
  const agent = navigator.userAgent;
  const small = Math.min(window.screen.width, window.screen.height) <= 600;
  const detected = /iPhone|iPod|Android.*Mobile|Mobi/.test(agent) || (small && window.matchMedia('(pointer: coarse)').matches);
  let chosen = null;
  try { chosen = localStorage.getItem('kinetto_view'); } catch (err) {}
  const phone = chosen ? chosen === 'mobile' : detected;
  document.documentElement.classList.toggle('is-phone', phone);
  if (!phone && detected) document.querySelector('meta[name="viewport"]').setAttribute('content', 'width=1100');
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'view-toggle';
  toggle.textContent = phone ? 'switch to desktop view' : 'switch to mobile view';
  toggle.onclick = function() {
    try { localStorage.setItem('kinetto_view', phone ? 'desktop' : 'mobile'); } catch (err) {}
    window.location.reload();
  };
  document.querySelector('.site-footer').appendChild(toggle);
})();
(function() {
  const buttons = document.querySelectorAll('.tab-btn');
  const $ = function(id) { return document.getElementById(id); };
  const siteHeader = $('kinettoHeader');
  const authBoxEl = $('kinettoAuthBox');

  function updateHeaderAuthPadding() {
    siteHeader.style.paddingRight = (authBoxEl.offsetWidth + 8) + 'px';
  }
  window.kinettoUpdateHeaderPadding = updateHeaderAuthPadding;
  window.addEventListener('resize', updateHeaderAuthPadding);

  function setActiveTabByRoute(route) {
    buttons.forEach(function(item) {
      const active = item.getAttribute('data-route') === route;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-selected', String(active));
    });
  }

  let scope = 'all';
  let sort = 'hot';

  function syncRouteView(route) {
    const parts = route.split('/');
    const head = parts[1];
    const isRegister = head === 'register';
    const isLogin = head === 'login';
    const isChat = head === 'global-chat';
    const isPrefs = head === 'prefs';
    const isUser = head === 'u';
    const isEntity = isUser || head === 'k';
    const isForm = ['submit', 'subkinettos', 'about', 'admin', 'messages', 'notifications', 'ads', 'edits'].includes(head);
    const isTitled = isRegister || isLogin || isForm;
    if (['hot', 'new', 'rising', 'controversial', 'top'].includes(head)) {
      sort = head;
      if (scope === 'users') scope = 'all';
    }
    if (['home', 'popular', 'all', 'mod', 'friends', 'following', 'users'].includes(head)) {
      scope = head;
      sort = 'hot';
    }
    const base = '/' + head + '/' + parts[2];
    const entitySort = parts[3] || (isUser ? 'overview' : 'hot');
    if (isEntity) {
      document.querySelectorAll('[data-sort]').forEach(function(b) {
        b.setAttribute('data-route', base + '/' + b.dataset.sort);
      });
      document.querySelectorAll('[data-ptab]').forEach(function(b) {
        b.setAttribute('data-route', base + '/' + b.dataset.ptab);
      });
    }
    document.body.classList.toggle('user-open', isUser);
    document.body.dataset.route = route;
    document.body.dataset.scope = scope;
    document.body.dataset.sort = isEntity ? entitySort : sort;
    document.body.classList.toggle('register-open', isTitled);
    document.body.classList.toggle('chat-open', isChat);
    document.body.classList.toggle('entity-open', isEntity);
    document.body.classList.toggle('prefs-open', isPrefs);
    $('kinettoMain').classList.toggle('is-hidden', isTitled || isChat || isPrefs || isUser);
    $('kinettoRegisterView').classList.toggle('is-active', isRegister);
    $('kinettoLoginView').classList.toggle('is-active', isLogin);
    $('kinettoChatView').classList.toggle('is-active', isChat);
    $('kinettoUserView').classList.toggle('is-active', isUser);
    $('kinettoFormView').classList.toggle('is-active', isForm);
    $('kinettoPrefsView').classList.toggle('is-active', isPrefs);
    const titles = { register: 'REGISTER', login: 'LOGIN', prefs: 'PREFERENCES', submit: 'SUBMIT', subkinettos: 'CREATE', about: 'ABOUT', admin: 'ADMIN', messages: 'MESSAGES', notifications: 'NOTIFICATIONS', ads: 'ADS', edits: 'EDIT HISTORY' };
    $('headerPageTitle').textContent = isEntity ? head + '/' + decodeURIComponent(parts[2]) : (titles[head] || '');
    let active = '/' + sort;
    if (isEntity) active = base + '/' + entitySort;
    if (isPrefs) active = route.replace(/\/appearance\/(profile|signature)/, '/appearance');
    if (isChat) active = route;
    setActiveTabByRoute(isTitled ? '' : active);
    document.querySelectorAll('.top-bar a').forEach(function(a) {
      a.classList.toggle('on', a.getAttribute('data-route') === (isEntity ? base : '/' + scope));
    });
    $('mySubsMenu').open = false;
    if (isChat) $('chatBox').scrollTop = $('chatBox').scrollHeight;
    window.dispatchEvent(new Event('kroute'));
    updateHeaderAuthPadding();
  }

  function applyCleanRoute(route) {
    if (!route) return;
    syncRouteView(route);
    try {
      if (window.location.protocol !== 'file:' && window.location.pathname !== route) {
        window.history.pushState({ kinettoRoute: route }, '', route);
      }
    } catch (err) {}
  }

  buttons.forEach(function(btn) {
    btn.addEventListener('click', function() {
      applyCleanRoute(btn.getAttribute('data-route'));
    });
  });

  document.querySelectorAll('.sidebar-action-btn[data-route]').forEach(function(btn) {
    btn.addEventListener('click', function() {
      applyCleanRoute(btn.getAttribute('data-route'));
    });
  });

  document.addEventListener('click', function(event) {
    const link = event.target.closest('a[data-route]');
    if (!link) return;
    event.preventDefault();
    applyCleanRoute(link.getAttribute('data-route'));
  });

  const storageKey = 'kinetto_info_banner_dismissed_v1';
  const banner = $('kinettoInfoBanner');

  try {
    if (localStorage.getItem(storageKey) === 'true') banner.classList.add('is-hidden');
  } catch (err) {}

  $('dismissInfoBannerBtn').addEventListener('click', function() {
    banner.classList.add('is-hidden');
    try {
      localStorage.setItem(storageKey, 'true');
    } catch (err) {}
  });

  const path = window.location.pathname;
  syncRouteView(/^\/(home|popular|all|mod|friends|following|users|search|new|rising|controversial|top|global-chat|prefs|u|k|submit|subkinettos|register|login|about|post|admin|messages|notifications|ads|edits|browse)(\/|$)|^\/(?=[a-z]*\d)[a-z0-9]{7}$/.test(path) ? path : '/hot');
  window.kinettoApplyCleanRoute = applyCleanRoute;
  window.addEventListener('popstate', function() {
    const current = window.location.pathname;
    syncRouteView(current === '/' ? '/hot' : current);
  });
})();
(function() {
  let problem = '';
  window.addEventListener('error', function(event) {
    problem = event.message || (event.target && event.target.src ? 'could not load ' + event.target.src : problem);
  }, true);
  setTimeout(function() {
    if (window.kinettoReady) return;
    const bar = document.createElement('div');
    bar.style.cssText = 'position:fixed;bottom:0;left:0;right:0;z-index:99;background:#ffcdd2;color:#000;padding:10px;font-size:12px';
    bar.textContent = 'kinetto could not start. ' + (problem || 'check js/firebase-config.js and the browser console (F12).');
    document.body.appendChild(bar);
  }, 8000);
})();
