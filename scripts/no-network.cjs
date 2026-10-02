'use strict';
// Zero-egress guard (in-process, defense in depth). Load with
//   NODE_OPTIONS='--require="<abs path>"'   (quote it: the repo path has spaces)
// Child processes inherit it. Any non-loopback network attempt throws ENETBLOCKED with a stack trace,
// including from dependencies. Loopback (localhost/127.0.0.1/::1) and unix-socket/pipe paths stay allowed
// (tsx and stdio MCP need them). It cannot stop native addons or process.binding; the OS-level
// sandbox (sandbox-exec / unshare -n) is the hard proof (brief §9.2).
// DIAGRAM_MCP_NET_LOG=<file> appends one line per blocked attempt.
const fs = require('node:fs');

function deny(what) {
  const err = new Error(`[no-network] blocked ${what}`);
  err.code = 'ENETBLOCKED';
  if (process.env.DIAGRAM_MCP_NET_LOG) {
    try {
      fs.appendFileSync(process.env.DIAGRAM_MCP_NET_LOG, `${what}\n`);
    } catch {
      /* ignore */
    }
  }
  throw err;
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const isLoopback = (h) => typeof h === 'string' && LOOPBACK.has(h.toLowerCase());

/** Extract {host, path, hasLookup} from net.connect-style arguments (raw or normalized array). */
function parseConnectArgs(args) {
  let a = args;
  if (Array.isArray(a[0])) a = a[0]; // normalized form: [options, cb]
  const o = a[0];
  if (o && typeof o === 'object') {
    return { path: o.path, host: o.host ?? o.hostname, hasLookup: typeof o.lookup === 'function' };
  }
  if (typeof o === 'string') return { path: o }; // unix socket path
  return { host: typeof a[1] === 'string' ? a[1] : undefined, hasLookup: false }; // (port[, host])
}

const net = require('node:net');
const origConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const { path, host, hasLookup } = parseConnectArgs(args);
  if (path) return origConnect.apply(this, args);
  // no host means localhost; a custom lookup could redirect a loopback name elsewhere
  if (!hasLookup && (host === undefined || isLoopback(host))) return origConnect.apply(this, args);
  return deny(`net.Socket.connect(${host ?? '?'})`);
};

const dns = require('node:dns');
const DNS_FN = /^(lookup|lookupService|resolve\w*|reverse)$/;
function patchDns(obj, prefix) {
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (!DNS_FN.test(k) || typeof obj[k] !== 'function') continue;
    const orig = obj[k];
    obj[k] = function (...args) {
      // dns.lookup('localhost') is used internally for loopback connections
      if (k === 'lookup' && isLoopback(args[0])) return orig.apply(this, args);
      return deny(`${prefix}.${k}(${typeof args[0] === 'string' ? args[0] : '?'})`);
    };
  }
}
patchDns(dns, 'dns');
patchDns(dns.promises, 'dns.promises');
patchDns(dns.Resolver.prototype, 'dns.Resolver');
patchDns(dns.promises.Resolver.prototype, 'dns.promises.Resolver');

function hostOf(a) {
  if (typeof a === 'string') {
    try {
      return new URL(a).hostname;
    } catch {
      return a;
    }
  }
  if (a instanceof URL) return a.hostname;
  return a?.hostname ?? a?.host ?? 'localhost';
}
for (const m of ['http', 'https', 'http2']) {
  const mod = require(`node:${m}`);
  for (const n of ['request', 'get', 'connect']) {
    const orig = mod[n];
    if (typeof orig !== 'function') continue;
    mod[n] = function (...args) {
      const h = hostOf(args[0]);
      if (isLoopback(h) || args[0]?.socketPath) return orig.apply(this, args);
      return deny(`${m}.${n}(${h})`);
    };
  }
}

const tls = require('node:tls');
const origTls = tls.connect;
tls.connect = function (...args) {
  const { host } = parseConnectArgs(args);
  if (isLoopback(host)) return origTls.apply(this, args);
  return deny(`tls.connect(${host ?? '?'})`);
};

const dgram = require('node:dgram');
for (const n of ['send', 'connect', 'bind']) {
  dgram.Socket.prototype[n] = function () {
    return deny(`dgram.Socket.${n}`);
  };
}
dgram.createSocket = function () {
  return deny('dgram.createSocket');
};

globalThis.fetch = function () {
  try {
    return deny('fetch');
  } catch (e) {
    return Promise.reject(e);
  }
};
for (const g of ['WebSocket', 'EventSource']) {
  if (g in globalThis) {
    globalThis[g] = function () {
      return deny(g);
    };
  }
}
