// Tiny Supabase REST client for the public pages (menu, order tracking).
// Replaces the 180 KB supabase-js bundle from a third-party CDN: no extra origin, nothing to download first.
// Supports the subset these pages use: from().select().eq().in().gte().order().limit() + maybeSingle()/single(), and rpc().
(function () {
  function createClient(url, key) {
    var base = url.replace(/\/$/, '');
    var headers = { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Accept: 'application/json' };
    async function call(path, opts) {
      try {
        var r = await fetch(base + path, Object.assign({ headers: headers }, opts || {}));
        var txt = await r.text(), body = null;
        try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = txt; }
        if (!r.ok) {
          var b = body && typeof body === 'object' ? body : {};
          return { data: null, error: { message: b.message || ('HTTP ' + r.status), code: b.code, details: b.details, hint: b.hint, status: r.status } };
        }
        return { data: body, error: null };
      } catch (e) {
        return { data: null, error: { message: (e && e.message) || 'Network error' } };
      }
    }
    function enc(v) { return encodeURIComponent(v); }
    function query(table) {
      var params = [], cols = '*', single = 0;
      var q = {
        select: function (c) { cols = (c || '*').replace(/\s+/g, ''); return q; },
        eq: function (c, v) { params.push(enc(c) + '=eq.' + enc(v)); return q; },
        gte: function (c, v) { params.push(enc(c) + '=gte.' + enc(v)); return q; },
        in: function (c, arr) { params.push(enc(c) + '=in.(' + arr.map(function (x) { return '"' + String(x).replace(/"/g, '\\"') + '"'; }).map(enc).join(',') + ')'); return q; },
        order: function (c, o) { params.push('order=' + enc(c) + '.' + (o && o.ascending === false ? 'desc' : 'asc')); return q; },
        limit: function (n) { params.push('limit=' + n); return q; },
        maybeSingle: function () { single = 1; return q; },
        single: function () { single = 2; return q; },
        then: function (res, rej) {
          // PostgREST takes a single "order" param with comma-separated columns
          var orders = params.filter(function (p) { return p.indexOf('order=') === 0; }).map(function (p) { return p.slice(6); });
          var rest = params.filter(function (p) { return p.indexOf('order=') !== 0; });
          if (orders.length) rest.push('order=' + orders.join(','));
          if (single) rest.push('limit=1');
          var p = call('/rest/v1/' + table + '?select=' + enc(cols) + (rest.length ? '&' + rest.join('&') : '')).then(function (r) {
            if (r.error || !single) return r;
            var row = Array.isArray(r.data) ? r.data[0] : r.data;
            if (!row && single === 2) return { data: null, error: { message: 'No rows' } };
            return { data: row || null, error: null };
          });
          return p.then(res, rej);
        }
      };
      return q;
    }
    return {
      from: query,
      rpc: function (fn, args) { return call('/rest/v1/rpc/' + fn, { method: 'POST', body: JSON.stringify(args || {}) }); },
      auth: {
        getSession: function () { return Promise.resolve({ data: { session: null }, error: null }); },
        onAuthStateChange: function () { return { data: { subscription: { unsubscribe: function () {} } } }; }
      },
      channel: function () { var c = { on: function () { return c; }, subscribe: function () { return c; } }; return c; },
      removeChannel: function () {}
    };
  }
  window.supabase = { createClient: createClient };
})();
