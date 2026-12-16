/* Mini moteur de rendu du portfolio : gabarit {{...}}, <sc-if>, <sc-for>, état et événements. */
(function () {
  'use strict';
  var EVENTS = { onclick: 'click', onmouseenter: 'mouseenter', onmouseleave: 'mouseleave', oninput: 'input', onchange: 'change' };
  var HOLE = /\{\{\s*([^}]+?)\s*\}\}/g;

  function lookup(path, scopes) {
    path = path.trim();
    if (path === 'true') return true;
    if (path === 'false') return false;
    var parts = path.split('.');
    for (var i = scopes.length - 1; i >= 0; i--) {
      var s = scopes[i];
      if (s && Object.prototype.hasOwnProperty.call(s, parts[0])) {
        var v = s[parts[0]];
        for (var k = 1; k < parts.length; k++) v = v == null ? undefined : v[parts[k]];
        return v;
      }
    }
    return undefined;
  }
  function only(str) { var m = /^\s*\{\{\s*([^}]+?)\s*\}\}\s*$/.exec(str); return m ? m[1] : null; }
  function interp(str, scopes) {
    return str.replace(HOLE, function (_, p) { var v = lookup(p, scopes); return v == null ? '' : String(v); });
  }
  function truthy(v) { return !!v && v !== 'false'; }

  function build(src, scopes, out) {
    for (var n = src.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) { out.appendChild(document.createTextNode(interp(n.nodeValue, scopes))); continue; }
      if (n.nodeType !== 1) continue;
      var tag = n.tagName.toLowerCase();
      var kind = tag === 'template' ? n.getAttribute('data-sc') : null;
      var body = kind ? n.content : n;
      if (kind) tag = 'sc-' + kind;
      if (tag === 'sc-if') {
        var e = only(n.getAttribute('value') || '');
        if (truthy(e ? lookup(e, scopes) : false)) build(body, scopes, out);
        continue;
      }
      if (tag === 'sc-for') {
        var le = only(n.getAttribute('list') || ''), as = n.getAttribute('as') || 'item';
        var list = (le && lookup(le, scopes)) || [];
        for (var i = 0; i < list.length; i++) { var sc = {}; sc[as] = list[i]; build(body, scopes.concat([sc]), out); }
        continue;
      }
      var el = n.namespaceURI === 'http://www.w3.org/2000/svg'
        ? document.createElementNS(n.namespaceURI, n.tagName) : document.createElement(n.tagName);
      for (var a = 0; a < n.attributes.length; a++) {
        var at = n.attributes[a], name = at.name, lname = name.toLowerCase();
        if (EVENTS[lname]) {
          var he = only(at.value);
          (el.__on || (el.__on = {}))[EVENTS[lname]] = he ? lookup(he, scopes) : null;
          continue;
        }
        if (lname.indexOf('hint-') === 0) continue;
        var whole = only(at.value);
        if (whole && !/^(aria|data)-/.test(lname)) {
          var wv = lookup(whole, scopes);
          if (wv === false || wv == null) continue;
          if (wv === true) { el.setAttribute(name, ''); continue; }
        }
        el.setAttribute(name, interp(at.value, scopes));
      }
      var inner = tag === 'template' ? n.content : n;
      build(inner, scopes, el);
      out.appendChild(el);
    }
  }

  function bindEvents(el, on) {
    el.__cur = on || {};
    if (!el.__bound) el.__bound = {};
    for (var ev in el.__cur) {
      if (!el.__bound[ev]) {
        el.__bound[ev] = true;
        (function (ev) { el.addEventListener(ev, function (e) { var f = el.__cur[ev]; if (typeof f === 'function') f(e); }); })(ev);
      }
    }
  }

  function morph(live, next, skipAttrs) {
    // attributs
    if (live.nodeType === 1 && !skipAttrs) {
      for (var i = live.attributes.length - 1; i >= 0; i--) {
        var n = live.attributes[i].name;
        if (!next.hasAttribute(n) && n.indexOf('data-fr-') !== 0) live.removeAttribute(n);
      }
      for (var j = 0; j < next.attributes.length; j++) {
        var at = next.attributes[j];
        if (/^(alt|aria-label|title)$/.test(at.name) && live.hasAttribute('data-fr-' + at.name)) continue;
        if (live.getAttribute(at.name) !== at.value) live.setAttribute(at.name, at.value);
      }
      bindEvents(live, next.__on);
    }
    // enfants
    var lc = live.childNodes, nc = Array.prototype.slice.call(next.childNodes);
    for (var k = 0; k < nc.length; k++) {
      var l = lc[k], x = nc[k];
      if (!l) { live.appendChild(x); bindDeep(x); continue; }
      if (l.nodeType !== x.nodeType || (l.nodeType === 1 && l.tagName !== x.tagName)) {
        live.replaceChild(x, l); bindDeep(x); continue;
      }
      if (l.nodeType === 3) { if (l.nodeValue !== x.nodeValue) l.nodeValue = x.nodeValue; continue; }
      morph(l, x);
    }
    while (lc.length > nc.length) live.removeChild(live.lastChild);
  }
  function bindDeep(el) {
    if (el.nodeType !== 1) return;
    if (el.__on) bindEvents(el, el.__on);
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) bindDeep(c);
  }

  function DCLogic() { this.state = {}; }
  DCLogic.prototype.setState = function (patch) {
    if (typeof patch === 'function') patch = patch(this.state);
    this.state = Object.assign({}, this.state, patch);
    if (patch && 'dark' in patch) { try { localStorage.setItem('pf-dark', patch.dark ? '1' : '0'); } catch (e) {} }
    this.__schedule();
  };
  window.DCLogic = DCLogic;

  window.dcMount = function (Component) {
    var tpl = document.getElementById('dc-template');
    var root = document.getElementById('dc-root');
    var c = new Component();
    c.state = c.state || {};
    try { if (localStorage.getItem('pf-dark') === '1') c.state.dark = true; } catch (e) {}
    var pending = false, mounted = false;
    function render() {
      pending = false;
      var frag = document.createDocumentFragment();
      build(tpl.content, [c.renderVals() || {}], frag);
      var wrap = document.createElement('div'); wrap.appendChild(frag);
      if (!mounted) { while (wrap.firstChild) root.appendChild(wrap.firstChild); bindDeep(root); }
      else morph(root, wrap, true);
      if (mounted && c.componentDidUpdate) c.componentDidUpdate();
    }
    c.__schedule = function () { if (!mounted || pending) return; pending = true; requestAnimationFrame(render); };
    render();
    mounted = true;
    if (c.componentDidMount) c.componentDidMount();
    window.addEventListener('pagehide', function () { if (c.componentWillUnmount) c.componentWillUnmount(); });
  };
})();
