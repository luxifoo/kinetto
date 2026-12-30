const dns = require('dns');
const net = require('net');
const http = require('http');
const https = require('https');

const blocked = new net.BlockList();
[['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]].forEach(([ip, bits]) => blocked.addSubnet(ip, bits, 'ipv4'));
const global6 = new net.BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const allowed = ip => net.isIPv4(ip) ? !blocked.check(ip, 'ipv4') : global6.check(ip, 'ipv6');

const lookup = (host, options, done) => dns.lookup(host, { all: true }, (err, list) => {
  if (err) return done(err);
  if (!list.length || list.some(a => !allowed(a.address))) return done(new Error('blocked address'));
  return options.all ? done(null, list) : done(null, list[0].address, list[0].family);
});

function read(url, hops = 0) {
  return new Promise((resolve, reject) => {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!['http:', 'https:'].includes(url.protocol) || url.port || url.username || (net.isIP(host) && !allowed(host))) return reject(new Error('blocked url'));
    const request = (url.protocol === 'https:' ? https : http).get(url, { lookup, headers: { 'User-Agent': 'kinettobot/1.0 (link preview)', Accept: 'text/html' }, signal: AbortSignal.timeout(5000) }, response => {
      if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location && hops < 3) {
        response.destroy();
        return resolve(read(new URL(response.headers.location, url), hops + 1));
      }
      if (response.statusCode !== 200 || !String(response.headers['content-type']).includes('text/html')) {
        response.destroy();
        return reject(new Error('no page'));
      }
      let html = '';
      response.setEncoding('utf8');
      response.on('data', chunk => {
        html += chunk;
        if (html.length > 300000 || html.includes('</head>')) {
          resolve({ html, url });
          response.destroy();
        }
      });
      response.on('end', () => resolve({ html, url }));
    });
    request.on('error', reject);
  });
}

const decode = text => text.replace(/&(amp|lt|gt|quot|#39|#x27);/g, (all, name) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'" })[name]);

module.exports = async (req, res) => {
  try {
    const { html, url } = await read(new URL(req.query.url));
    const tags = {};
    for (const tag of html.match(/<meta\s[^>]*>/gi) || []) {
      const key = tag.match(/(?:property|name)\s*=\s*["']([^"']+)["']/i)?.[1]?.toLowerCase();
      const value = tag.match(/content\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
      if (key && value && !(key in tags)) tags[key] = decode(value[1] ?? value[2]);
    }
    let image = tags['og:image'] || tags['twitter:image'] || '';
    if (image) image = new URL(image, url).href;
    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
    res.status(200).json({
      title: (tags['og:title'] || decode(html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || '')).trim().slice(0, 200),
      description: (tags['og:description'] || tags.description || '').trim().slice(0, 300),
      image: image.startsWith('https://') ? image : ''
    });
  } catch (err) {
    res.status(200).json({});
  }
};
