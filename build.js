const fs = require('fs');
const path = require('path');

const views = ['header', 'main', 'chat', 'user', 'form', 'prefs', 'register', 'login', 'footer'];
const pages = {
  index: ['kinetto: the back page of the internet', 'post things on kinetto.'],
  home: ['home | kinetto', 'your kinetto front page.'],
  popular: ['popular | kinetto', 'what people are voting up.'],
  all: ['all | kinetto', 'every post on kinetto.'],
  'global-chat': ['global chat | kinetto', 'say something to everyone.'],
  about: ['about | kinetto', "kinetto is a website where you can post things. that's pretty much about it."],
  register: ['join | kinetto', 'register in seconds.'],
  login: ['login | kinetto', 'log back in.'],
  submit: ['submit a post | kinetto', 'post something.'],
  'subkinettos/create': ['create a subkinetto | kinetto', 'for your movement, or your Minecraft server.'],
  prefs: ['preferences | kinetto', 'your kinetto settings.'],
  messages: ['messages | kinetto', 'your messages.'],
  notifications: ['notifications | kinetto', 'your notifications.'],
  'ads/submit': ['advertise | kinetto', 'submit your ad.'],
  admin: ['admin | kinetto', 'admin panel.']
};

const body = views.map(name => fs.readFileSync(path.join('src/views', name + '.html'), 'utf8')).join('');
const render = (name, [title, description]) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${title}</title>
<meta name="description" content="${description}">
<meta property="og:site_name" content="kinetto">
<meta property="og:type" content="website">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${description}">
<meta property="og:image" content="https://file.garden/axpNlRYXFW0k6706/kinettofavicon.png">
<meta name="twitter:card" content="summary">
<link rel="icon" type="image/png" href="https://file.garden/axpNlRYXFW0k6706/kinettofavicon.png">
<link rel="stylesheet" href="/css/style.css">
</head>
<body>
${body}<script src="/js/router.js"></script>
<script type="module" src="/js/app.js"></script>
</body>
</html>
`;

fs.rmSync('dist', { recursive: true, force: true });
fs.cpSync('static', 'dist', { recursive: true });
for (const [name, meta] of Object.entries(pages)) {
  const file = path.join('dist', name + '.html');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, render(name, meta));
}
const app = fs.readdirSync('src/js').sort().map(file => fs.readFileSync(path.join('src/js', file), 'utf8')).join('\n');
fs.writeFileSync('dist/js/app.js', app);
