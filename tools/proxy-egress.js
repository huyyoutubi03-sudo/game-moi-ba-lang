/* tools/proxy-egress.js — Forward proxy cục bộ cho Chrome headless.
 * VM ra internet qua egress proxy có auth (đã có trong env https_proxy,
 * curl dùng được nhưng Chrome không đọc env proxy). Script này chỉ lắng
 * nghe 127.0.0.1:18081, thêm Proxy-Authorization lấy từ env lúc chạy rồi
 * chuyển tiếp sang egress proxy. KHÔNG ghi credential ra file/log/argv.
 * Dùng socket thô (không dùng http.request) vì Node 24 từ chối absolute-
 * form path/host khác authority khi đi qua proxy.
 * Chạy nền: node tools/proxy-egress.js (log "proxy up 127.0.0.1:18081").
 * Chrome dùng: --proxy-server=http://127.0.0.1:18081
 *                --proxy-bypass-list=localhost,127.0.0.1
 *                --ignore-certificate-errors (egress MITM bằng Hatch CA)
 */
'use strict';
const net = require('net');

const UPSTREAM = process.env.https_proxy || process.env.HTTPS_PROXY || '';
const m = /^https?:\/\/([^:]+):([^@]+)@([^:]+):(\d+)/.exec(UPSTREAM);
if (!m) { console.error('[proxy] khong co https_proxy co auth trong env'); process.exit(2); }
const AUTH = 'Basic ' + Buffer.from(decodeURIComponent(m[1]) + ':' + decodeURIComponent(m[2])).toString('base64');
const UP_HOST = m[3], UP_PORT = parseInt(m[4], 10);
const LISTEN_PORT = 18081;

process.on('uncaughtException', e => { console.error('[proxy] uncaught: ' + (e && e.message)); });
process.on('unhandledRejection', e => { console.error('[proxy] unhandled: ' + (e && e.message)); });

function pipeBoth(a, b) {
  a.on('error', () => { try { b.destroy(); } catch (e) {} });
  b.on('error', () => { try { a.destroy(); } catch (e) {} });
  a.on('close', () => { try { b.end(); } catch (e) {} });
  b.on('close', () => { try { a.end(); } catch (e) {} });
}

const server = net.createServer(client => {
  let buf = Buffer.alloc(0), handled = false;
  client.on('data', chunk => {
    if (handled) return; // sau khi nối xong, pipe đã lo phần còn lại
    buf = Buffer.concat([buf, chunk]);
    const end = buf.indexOf('\r\n\r\n');
    if (end < 0) { if (buf.length > 65536) client.destroy(); return; }
    handled = true;
    const head = buf.slice(0, end).toString();
    const rest = buf.slice(end + 4);
    const lines = head.split('\r\n');
    const rl = lines[0].split(' ');
    const method = rl[0], target = rl[1];
    if (!method || !target) { client.destroy(); return; }

    if (method === 'CONNECT') {
      // CONNECT target:443 -> bắt tay upstream rồi pipe thô.
      const up = net.connect(UP_PORT, UP_HOST, () => {
        up.write('CONNECT ' + target + ' HTTP/1.1\r\nHost: ' + target +
          '\r\nProxy-Authorization: ' + AUTH + '\r\nConnection: close\r\n\r\n');
      });
      let ubuf = Buffer.alloc(0), established = false;
      up.on('data', c => {
        if (established) { client.write(c); return; }
        ubuf = Buffer.concat([ubuf, c]);
        let e2 = ubuf.indexOf('\r\n\r\n');
        if (e2 < 0) { e2 = ubuf.indexOf('\n\n'); if (e2 >= 0) e2 += 2; }
        else e2 += 4;
        if (e2 < 0) return;
        if (!/ 200 /.test(ubuf.slice(0, e2).toString())) {
          client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); up.destroy(); return;
        }
        established = true;
        client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
        const r2 = ubuf.slice(e2);
        if (r2.length) client.write(r2);
        if (rest.length) up.write(rest);
        client.on('data', d => { try { up.write(d); } catch (e) {} });
        pipeBoth(client, up);
      });
      up.on('error', () => { try { client.end(); } catch (e) {} });
      client.on('error', () => { try { up.destroy(); } catch (e) {} });
      return;
    }

    // Plain-HTTP proxy request: target là absolute URI.
    let u;
    try { u = new URL(target); } catch (e) { client.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
    const up = net.connect(UP_PORT, UP_HOST, () => {
      const out = [method + ' ' + target + ' HTTP/1.1'];
      let hasHost = false;
      for (let i = 1; i < lines.length; i++) {
        const idx = lines[i].indexOf(':');
        if (idx < 0) continue;
        const k = lines[i].slice(0, idx).trim(), lk = k.toLowerCase();
        if (lk === 'proxy-authorization' || lk === 'proxy-connection') continue;
        if (lk === 'host') hasHost = true;
        out.push(lines[i]);
      }
      if (!hasHost) out.push('Host: ' + u.host);
      out.push('Proxy-Authorization: ' + AUTH);
      out.push('', '');
      up.write(out.join('\r\n'));
      if (rest.length) up.write(rest);
      client.on('data', d => { try { up.write(d); } catch (e) {} });
    });
    up.on('data', c => { try { client.write(c); } catch (e) {} });
    up.on('error', () => { try { client.end(); } catch (e) {} });
    client.on('error', () => { try { up.destroy(); } catch (e) {} });
    pipeBoth(client, up);
  });
  client.on('error', () => {});
});

server.listen(LISTEN_PORT, '127.0.0.1', () => {
  console.log('[proxy] up 127.0.0.1:' + LISTEN_PORT + ' -> ' + UP_HOST + ':' + UP_PORT);
});
