// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 VeloxSpace
// Topic: ui-dom. Wizard behaviour on a faithful DOM: real events through the real handlers.
// Split from the former monolithic tests/verify.mjs by topic; each
// block keeps its original § number and assertions verbatim, and the
// runner executes blocks in original § order. Run via tests/verify.mjs.
import { assert, fs, path, vm, ROOT, JS_DIR, AC, shared } from './harness.mjs';

function s53() {

  // ---- Faithful DOM (for §53) ----
  // The old fakeEl/fakeDocument stub could not exercise handlers: its
  // querySelectorAll always returned [], and innerHTML was a dead string,
  // so renderConfigPanels built cards whose buttons never became real
  // elements and no handler was ever invoked. This DOM parses real
  // innerHTML into real element trees (querySelector/querySelectorAll,
  // closest, classList, addEventListener/dispatchEvent, radio groups,
  // select values) and boots the real page (index.html + all scripts in
  // page order) in a vm context, so §53 clicks and types for real.
  // Faithful minimal DOM for reproducing the AetherCore wizard in Node.
  // Built for diagnosis + the verify.mjs harness: parses real innerHTML
  // into real element trees (unlike the old fakeEl stub, whose
  // querySelectorAll always returned [] and whose innerHTML was a dead
  // string, so no handler was ever really exercised).


  const VOID_TAGS = new Set(['input', 'br', 'img', 'hr', 'meta', 'link', 'area', 'base', 'col', 'embed', 'source', 'track', 'wbr']);

  function decodeEntities(s) {
    return String(s).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, e) => {
      if (e[0] === '#') {
        const cp = e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isNaN(cp) ? m : String.fromCodePoint(cp);
      }
      switch (e) {
        case 'amp': return '&'; case 'lt': return '<'; case 'gt': return '>';
        case 'quot': return '"'; case 'apos': case '#39': return "'";
        case 'nbsp': return '\u00a0'; case 'times': return '\u00d7';
        default: return m;
      }
    });
  }
  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // ---- selector engine: tag, #id, .class, [attr], [attr="v"], :checked,
  // comma groups, descendant combinators. Enough for every selector the
  // wizard code uses.
  function parseSimple(sel) {
    const out = { tag: null, id: null, classes: [], attrs: [], checked: false };
    let rest = sel.trim();
    const tagM = /^[a-zA-Z][a-zA-Z0-9-]*/.exec(rest);
    if (tagM) { out.tag = tagM[0].toLowerCase(); rest = rest.slice(tagM[0].length); }
    while (rest.length) {
      if (rest[0] === '#') { const m = /^#([a-zA-Z0-9_-]+)/.exec(rest); out.id = m[1]; rest = rest.slice(m[0].length); }
      else if (rest[0] === '.') { const m = /^\.([a-zA-Z0-9_-]+)/.exec(rest); out.classes.push(m[1]); rest = rest.slice(m[0].length); }
      else if (rest[0] === '[') {
        const m = /^\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]+)))?\]/.exec(rest);
        if (!m) throw new Error('bad attribute selector: ' + sel);
        out.attrs.push({ name: m[1], value: m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : null)) });
        rest = rest.slice(m[0].length);
      } else if (rest.startsWith(':checked')) { out.checked = true; rest = rest.slice(8); }
      else throw new Error('unsupported selector part: ' + sel);
    }
    return out;
  }
  function matchSimple(el, s) {
    if (el.nodeType !== 1) return false;
    if (s.tag && el.tagName.toLowerCase() !== s.tag) return false;
    if (s.id && el.getAttribute('id') !== s.id) return false;
    for (const c of s.classes) if (!el.classList.contains(c)) return false;
    for (const a of s.attrs) {
      const v = el.getAttribute(a.name);
      if (v === null) return false;
      if (a.value !== null && v !== a.value) return false;
    }
    if (s.checked && !el.checked) return false;
    return true;
  }
  function matchSelector(el, selector) {
    const parts = selector.trim().split(/\s+/).map(parseSimple);
    // The last part must match the element itself; earlier parts match
    // ancestors (descendant combinator). Matching ancestors for the
    // last part too would make every descendant of a .card match .card.
    if (!matchSimple(el, parts[parts.length - 1])) return false;
    let cur = el.parentNode;
    for (let i = parts.length - 2; i >= 0; i--) {
      let found = false;
      while (cur) {
        if (matchSimple(cur, parts[i])) { found = true; cur = cur.parentNode; break; }
        cur = cur.parentNode;
      }
      if (!found) return false;
    }
    return true;
  }

  class TextNode {
    constructor(text) { this.nodeType = 3; this.text = text; this.parentNode = null; }
    get textContent() { return this.text; }
    set textContent(v) { this.text = String(v); }
  }

  class Element {
    constructor(tagName, doc) {
      this.nodeType = 1;
      // Real browsers report tagName in UPPERCASE for HTML elements;
      // the wizard compares el.tagName === 'INPUT', so lowercase here
      // would silently skip the live 'input' bindings.
      this.tagName = String(tagName).toUpperCase();
      this._doc = doc || null;
      this.parentNode = null;
      this.children = [];
      this._attrs = new Map();
      this._listeners = {};
      this._classSet = new Set();
      this._value = undefined;
      this._checked = false;
      this.style = {};
    }
    get id() { return this.getAttribute('id') || ''; }
    set id(v) { this.setAttribute('id', v); }
    get className() { return [...this._classSet].join(' '); }
    set className(v) {
      this._classSet = new Set(String(v || '').split(/\s+/).filter(Boolean));
      this._syncClassAttr();
    }
    _syncClassAttr() {
      const c = [...this._classSet].join(' ');
      if (c) this._attrs.set('class', c); else this._attrs.delete('class');
    }
    get classList() {
      const self = this;
      return {
        add(...names) { names.forEach((n) => self._classSet.add(n)); self._syncClassAttr(); },
        remove(...names) { names.forEach((n) => self._classSet.delete(n)); self._syncClassAttr(); },
        toggle(name, force) {
          if (force === undefined) { if (self._classSet.has(name)) self._classSet.delete(name); else self._classSet.add(name); }
          else if (force) self._classSet.add(name); else self._classSet.delete(name);
          self._syncClassAttr();
          return self._classSet.has(name);
        },
        contains(name) { return self._classSet.has(name); }
      };
    }
    get dataset() {
      const self = this;
      return new Proxy({}, {
        get(_, prop) {
          const attr = 'data-' + String(prop).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());
          return self.getAttribute(attr);
        },
        set(_, prop, v) { self.setAttribute('data-' + String(prop).replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), String(v)); return true; }
      });
    }
    getAttribute(name) { const v = this._attrs.get(String(name).toLowerCase()); return v === undefined ? null : v; }
    setAttribute(name, value) {
      name = String(name).toLowerCase();
      this._attrs.set(name, String(value));
      if (name === 'class') this._classSet = new Set(String(value).split(/\s+/).filter(Boolean));
      if (name === 'checked' && this.tagName === 'INPUT') this._checked = true;
    }
    removeAttribute(name) {
      name = String(name).toLowerCase();
      this._attrs.delete(name);
      if (name === 'class') this._classSet = new Set();
      if (name === 'checked' && this.tagName === 'INPUT') this._checked = false;
    }
    hasAttribute(name) { return this._attrs.has(String(name).toLowerCase()); }
    get value() {
      if (this._value !== undefined) return this._value;
      if (this.tagName === 'SELECT') {
        const sel = this.children.find((c) => c.nodeType === 1 && c.tagName === 'OPTION' && c.hasAttribute('selected'));
        const first = this.children.find((c) => c.nodeType === 1 && c.tagName === 'OPTION');
        const opt = sel || first;
        return opt ? (opt.getAttribute('value') ?? opt.textContent) : '';
      }
      if (this.tagName === 'INPUT' || this.tagName === 'TEXTAREA') return this.getAttribute('value') || '';
      return '';
    }
    set value(v) { this._value = String(v); }
    get checked() { return !!this._checked; }
    set checked(v) {
      v = !!v;
      if (v && this.tagName === 'INPUT' && (this.getAttribute('type') || '').toLowerCase() === 'radio') {
        // Real radio groups: checking one unchecks the rest with the
        // same name in the same document.
        const name = this.getAttribute('name');
        if (name && this._doc) {
          this._doc.querySelectorAll('input[name="' + name + '"]').forEach((other) => {
            if (other !== this) other._checked = false;
          });
        }
      }
      this._checked = v;
    }
    get type() { return this.getAttribute('type') || ''; }
    get textContent() {
      return this.children.map((c) => (c.nodeType === 3 ? c.text : c.textContent)).join('');
    }
    set textContent(v) {
      this.children = [new TextNode(String(v))];
      this.children[0].parentNode = this;
    }
    get innerHTML() {
      return this.children.map((c) => (c.nodeType === 3 ? escapeHtml(c.text) : c.outerHTML)).join('');
    }
    set innerHTML(html) {
      this.children = parseHtml(String(html), this._doc);
      this.children.forEach((c) => { c.parentNode = this; });
      if (this.tagName === 'SELECT') this._value = undefined;
    }
    get outerHTML() {
      const attrs = [...this._attrs.entries()].map(([k, v]) => ' ' + k + '="' + escapeHtml(v) + '"').join('');
      if (VOID_TAGS.has(this.tagName.toLowerCase())) return '<' + this.tagName.toLowerCase() + attrs + '>';
      return '<' + this.tagName.toLowerCase() + attrs + '>' + this.innerHTML + '</' + this.tagName.toLowerCase() + '>';
    }
    appendChild(child) {
      if (child.parentNode) child.parentNode.removeChild(child);
      child.parentNode = this;
      this.children.push(child);
      return child;
    }
    removeChild(child) {
      const i = this.children.indexOf(child);
      if (i < 0) throw new Error('removeChild: not a child');
      this.children.splice(i, 1);
      child.parentNode = null;
      return child;
    }
    insertAdjacentHTML(position, html) {
      if (position !== 'afterbegin') throw new Error('insertAdjacentHTML only supports afterbegin in this stub');
      const nodes = parseHtml(String(html), this._doc);
      nodes.forEach((n) => { n.parentNode = this; });
      this.children = [...nodes, ...this.children];
    }
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
    removeEventListener(type, fn) {
      const l = this._listeners[type];
      if (l) { const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1); }
    }
    dispatchEvent(event) {
      event.target = this;
      event.currentTarget = this;
      const listeners = (this._listeners[event.type] || []).slice();
      for (const fn of listeners) fn.call(this, event);
      return !event.defaultPrevented;
    }
    click() {
      if (this.tagName === 'INPUT' && (this.type === 'checkbox' || this.type === 'radio')) {
        if (this.type === 'checkbox') this.checked = !this.checked;
        else this.checked = true;
        this.dispatchEvent(makeEvent('click'));
        this.dispatchEvent(makeEvent('change'));
      } else {
        this.dispatchEvent(makeEvent('click'));
      }
    }
    select() {}
    closest(selector) {
      let cur = this;
      while (cur) {
        if (cur.nodeType === 1 && matchSelector(cur, selector)) return cur;
        cur = cur.parentNode;
      }
      return null;
    }
    querySelectorAll(selector) {
      const out = [];
      const walk = (node) => {
        for (const child of node.children || []) {
          if (child.nodeType !== 1) continue;
          for (const part of selector.split(',')) {
            if (matchSelector(child, part)) { out.push(child); break; }
          }
          walk(child);
        }
      };
      walk(this);
      return out;
    }
    querySelector(selector) {
      const all = this.querySelectorAll(selector);
      return all.length ? all[0] : null;
    }
  }

  function makeEvent(type) {
    return { type, target: null, currentTarget: null, defaultPrevented: false, key: undefined, preventDefault() { this.defaultPrevented = true; } };
  }

  // Parse an HTML fragment into element/text nodes. Handles the subset
  // the wizard templates emit: nested elements, quoted attributes,
  // void elements, comments, entities.
  function parseHtml(html, doc) {
    const root = { children: [] };
    const stack = [root];
    let i = 0;
    const top = () => stack[stack.length - 1];
    while (i < html.length) {
      const lt = html.indexOf('<', i);
      if (lt < 0) {
        const text = decodeEntities(html.slice(i));
        if (text) top().children.push(new TextNode(text));
        break;
      }
      if (lt > i) {
        const text = decodeEntities(html.slice(i, lt));
        if (text) top().children.push(new TextNode(text));
      }
      if (html.startsWith('<!--', lt)) {
        const end = html.indexOf('-->', lt + 4);
        i = end < 0 ? html.length : end + 3;
        continue;
      }
      const gt = html.indexOf('>', lt);
      if (gt < 0) break;
      const raw = html.slice(lt + 1, gt).trim();
      i = gt + 1;
      if (!raw) continue;
      if (raw[0] === '/') {
        const name = raw.slice(1).trim().toLowerCase();
        for (let k = stack.length - 1; k > 0; k--) {
          if (stack[k].tagName.toLowerCase() === name) { stack.length = k; break; }
        }
        continue;
      }
      const selfClosing = raw.endsWith('/');
      const body = selfClosing ? raw.slice(0, -1).trim() : raw;
      const m = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(body);
      if (!m) continue;
      const tag = m[1].toLowerCase();
      const el = new Element(tag, doc);
      const attrStr = body.slice(m[0].length);
      const attrRe = /([a-zA-Z0-9_:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
      let am;
      while ((am = attrRe.exec(attrStr)) !== null) {
        el.setAttribute(am[1], am[2] !== undefined ? decodeEntities(am[2]) : (am[3] !== undefined ? decodeEntities(am[3]) : (am[4] !== undefined ? decodeEntities(am[4]) : '')));
      }
      top().children.push(el);
      el.parentNode = top();
      if (!VOID_TAGS.has(tag) && !selfClosing) stack.push(el);
    }
    return root.children;
  }

  class Document {
    constructor() {
      this.nodeType = 9;
      this._listeners = {};
      this.documentElement = new Element('html', this);
      this.body = new Element('body', this);
      this.documentElement.parentNode = this;
      this.body.parentNode = this.documentElement;
      this.documentElement.children = [new Element('head', this), this.body];
      this.documentElement.children[0].parentNode = this.documentElement;
      this.head = this.documentElement.children[0];
    }
    createElement(tag) { return new Element(tag, this); }
    getElementById(id) {
      let found = null;
      const walk = (node) => {
        if (found) return;
        for (const child of node.children || []) {
          if (child.nodeType !== 1) continue;
          if (child.getAttribute('id') === id) { found = child; return; }
          walk(child);
          if (found) return;
        }
      };
      walk(this.documentElement);
      return found;
    }
    querySelectorAll(selector) { return this.documentElement.querySelectorAll(selector); }
    querySelector(selector) { return this.documentElement.querySelector(selector); }
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); }
    dispatchEvent(event) {
      const listeners = (this._listeners[event.type] || []).slice();
      for (const fn of listeners) fn.call(this, event);
      return true;
    }
    execCommand() { return false; }
  }

  function buildWizardPage() {
    const html = fs.readFileSync(path.join(ROOT, 'web', 'index.html'), 'utf8');
    const body = html.slice(html.indexOf('<body'), html.indexOf('</body>'));
    const inner = body.slice(body.indexOf('>') + 1).replace(/<script[\s\S]*?<\/script>/g, '');
    const document = new Document();
    document.body.innerHTML = inner;
    const storage = new Map();
    const sandbox = {
      console, document,
      localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
      setTimeout: () => 0, clearTimeout: () => {},
      Buffer, TextEncoder, TextDecoder, crypto: globalThis.crypto
    };
    sandbox.window = sandbox;
    sandbox.window.scrollTo = () => {};
    sandbox.global = sandbox;
    vm.createContext(sandbox);
    const scripts = [
      'icons.js', 'state.js', 'utils.js', 'validator.js', 'protocols/registry.js',
      'protocols/xray/reality.js', 'protocols/xray/cdn.js', 'protocols/xray/classic.js',
      'protocols/singbox/quic.js', 'protocols/singbox/reality-tls.js', 'protocols/singbox/edge.js',
      'features/kernel.js', 'features/cert.js', 'features/warp.js', 'features/argo.js', 'features/port-hop.js',
      'generators/cmdline.js', 'generators/node-links.js', 'generators/clash.js',
      'generators/singbox-sub.js', 'generators/aggregate.js', 'generators/sub-server.js', 'generators/bash.js',
      'theme.js', 'rail.js', 'ui.js', 'wizard.js', 'app.js'
    ];
    for (const rel of scripts) vm.runInContext(fs.readFileSync(path.join(JS_DIR, rel), 'utf8'), sandbox, { filename: rel });
    document.dispatchEvent(makeEvent('DOMContentLoaded'));
    return { sandbox, document, AC: sandbox.AetherCore, UI: sandbox.UI, Wizard: sandbox.Wizard };
  }

  // §53 (v20.11-fix): the four live failures, exercised through the
  // faithful DOM by invoking the real handlers (click / change / input
  // events on elements built by the real render functions). These tests
  // fail on the v20.11 code paths they replace: the old §52 coverage
  // for (1)/(5a)/(5b) was source assertions and stub-DOM checks that
  // never invoked a handler. (5) node-uri wrapping is a CSS property
  // and is asserted on the stylesheet in §52 (5d).
  const v2011fixPage = buildWizardPage();
  const v2011fixDoc = v2011fixPage.document;
  const v2011fixAC = v2011fixPage.AC;
  const v2011fixUI = v2011fixPage.UI;
  const v2011fixWizard = v2011fixPage.Wizard;
  const v2011fixIp = v2011fixDoc.getElementById('f-server-ip');
  v2011fixIp.value = '192.3.247.22';
  v2011fixIp.dispatchEvent(makeEvent('input'));
  v2011fixUI.renderProtoGrids();
  assert.equal(v2011fixDoc.querySelectorAll('#proto-grid-xray .proto-card').length, 10, 'the faithful DOM must render all 10 Xray protocol cards');
  assert.equal(v2011fixDoc.querySelectorAll('#proto-grid-singbox .proto-card').length, 8, 'the faithful DOM must render all 8 sing-box protocol cards');

  // (3) A search with no matches shows the dedicated empty state; a
  // matching search hides it again and restores the cards.
  const v2011fixEmpty = v2011fixDoc.getElementById('proto-empty-state');
  assert.ok(v2011fixEmpty, 'the step-2 empty-state element must exist');
  assert.ok(v2011fixEmpty.classList.contains('hidden'), 'the empty state must start hidden');
  const v2011fixSearch = v2011fixDoc.getElementById('proto-search');
  v2011fixSearch.value = 'zzzz-no-such-proto';
  v2011fixSearch.dispatchEvent(makeEvent('input'));
  assert.ok(!v2011fixEmpty.classList.contains('hidden'), 'a protocol search with no matches must show the empty state');
  assert.equal(v2011fixDoc.querySelectorAll('.proto-card').length, 0, 'a no-match search must hide every protocol card');
  assert.equal(v2011fixDoc.getElementById('proto-grid-xray').querySelectorAll('.proto-empty').length, 0, 'the empty state must not live inside a grid (a grid re-render would wipe it)');
  v2011fixSearch.value = 'hysteria';
  v2011fixSearch.dispatchEvent(makeEvent('input'));
  assert.ok(v2011fixEmpty.classList.contains('hidden'), 'a protocol search that matches cards must hide the empty state again');
  assert.ok(v2011fixDoc.querySelectorAll('.proto-card').length > 0, 'a matching search must restore the protocol cards');
  v2011fixSearch.value = '';
  v2011fixSearch.dispatchEvent(makeEvent('input'));

  // (4) The app matrix collapses in global (all) mode and expands back
  // in selective mode, via real radio change events. It reads the
  // checked radio directly, so it works even when the state is stale.
  const v2011fixField = v2011fixDoc.getElementById('warp-apps-field');
  const v2011fixAll = v2011fixDoc.querySelector('input[name="warp-mode"][value="all"]');
  v2011fixAll.checked = true;
  v2011fixAC.state.features.warp.mode = 'selective';
  v2011fixUI.syncWarpAppMatrix();
  assert.ok(v2011fixField.classList.contains('hidden'), 'the app matrix must collapse in global mode even when the state still says selective');
  const v2011fixSel = v2011fixDoc.querySelector('input[name="warp-mode"][value="selective"]');
  v2011fixSel.checked = true;
  v2011fixAC.state.features.warp.mode = 'all';
  v2011fixUI.syncWarpAppMatrix();
  assert.ok(!v2011fixField.classList.contains('hidden'), 'the app matrix must expand in selective mode even when the state still says all');
  v2011fixAll.checked = true;
  v2011fixAll.dispatchEvent(makeEvent('change'));
  assert.ok(v2011fixField.classList.contains('hidden'), 'switching the WARP mode radio to all must collapse the app matrix');
  assert.equal(v2011fixAC.state.features.warp.mode, 'all', 'the mode change must reach the state through the Step-3 sync handler');
  // Enable WARP first (as a user would), then switch mode: the sidebar
  // only shows the mode label while WARP is enabled.
  const v2011fixWarpEn = v2011fixDoc.getElementById('f-warp-en');
  v2011fixWarpEn.checked = true;
  v2011fixWarpEn.dispatchEvent(makeEvent('change'));
  assert.equal(v2011fixDoc.getElementById('rail-warp').textContent, '全局 WARP', 'the sidebar must show the global WARP label after the switch');

  // (1) The rand-port button refreshes the card summary in place, via a
  // real click on the button built by renderConfigPanels.
  v2011fixWizard.go(4);
  const v2011fixNote = v2011fixDoc.getElementById('cfg-note-xr-vless-reality');
  assert.ok(v2011fixNote, 'the step-4 summary must carry a stable id');
  const v2011fixBefore = v2011fixNote.textContent;
  assert.ok(v2011fixBefore.includes('监听端口：443'), 'the summary must start with the configured port');
  const v2011fixRand = v2011fixDoc.querySelector('[data-rand-port="xr-vless-reality"]');
  assert.ok(v2011fixRand, 'the rand-port button must exist on the Reality card');
  v2011fixRand.click();
  const v2011fixNewPort = v2011fixAC.state.protoConfig['xr-vless-reality'].port;
  assert.ok(v2011fixNote.textContent.includes('监听端口：' + v2011fixNewPort), 'clicking random must refresh the card summary to the new port');
  assert.ok(v2011fixNote.textContent !== v2011fixBefore, 'the summary must actually change on a random click');
  assert.equal(v2011fixDoc.getElementById('pc-xr-vless-reality-port').value, String(v2011fixNewPort), 'the port input must match the state after a random click');

  // (2) Changing the XHTTP TLS mode to none drops the SNI from the card
  // summary via the real select change event; switching back to tls
  // brings it back.
  v2011fixAC.state.selectedProtocols.push('xr-xhttp-tls');
  v2011fixAC.state.protoConfig['xr-xhttp-tls'] = { port: 443, security: 'auto', sni: '' };
  v2011fixUI.renderConfigPanels();
  const v2011fixXnote = v2011fixDoc.getElementById('cfg-note-xr-xhttp-tls');
  assert.ok(v2011fixXnote.textContent.includes('SNI：'), 'the XHTTP summary must show the SNI while TLS mode is auto');
  const v2011fixSec = v2011fixDoc.getElementById('pc-xr-xhttp-tls-security');
  assert.ok(v2011fixSec, 'the XHTTP TLS-mode select must exist');
  v2011fixSec.value = 'none';
  v2011fixSec.dispatchEvent(makeEvent('change'));
  assert.equal(v2011fixAC.state.protoConfig['xr-xhttp-tls'].security, 'none', 'the TLS-mode change must reach the state');
  assert.ok(!v2011fixDoc.getElementById('cfg-note-xr-xhttp-tls').textContent.includes('SNI：'), 'the XHTTP summary must drop the SNI when TLS mode is none');
  v2011fixSec.value = 'tls';
  v2011fixSec.dispatchEvent(makeEvent('change'));
  assert.ok(v2011fixDoc.getElementById('cfg-note-xr-xhttp-tls').textContent.includes('SNI：'), 'the XHTTP summary must show the SNI again when TLS mode is tls');

  shared.makeEvent = makeEvent;
  shared.buildWizardPage = buildWizardPage;
}

function s54() {
  const { makeEvent, buildWizardPage } = shared;
  // §54 (v20.11-fix3): Step-5 node links break only at <wbr> — the
  // v20.11-fix2 <wbr>s after / & ? = were not enough live: with
  // overflow-wrap: anywhere the browser still filled the line by
  // cutting a token mid-word instead of breaking early at the <wbr>
  // before it (the XHTTP link split "%2Fxhttp" into "%2Fx"|"http").
  // The renderer now also splits any segment longer than 16 chars
  // into 16-char chunks with <wbr> between them, and .node-uri uses
  // overflow-wrap: normal, so breaks can only land on a <wbr> (or a
  // hyphen/space) — never mid-token. The displayed text (and the
  // copied link) stay byte-identical to the generated link.
  const v2011fix2Page = buildWizardPage();
  const v2011fix2Doc = v2011fix2Page.document;
  const v2011fix2AC = v2011fix2Page.AC;
  const v2011fix2Wizard = v2011fix2Page.Wizard;
  const v2011fix2Ip = v2011fix2Doc.getElementById('f-server-ip');
  v2011fix2Ip.value = '192.3.247.22';
  v2011fix2Ip.dispatchEvent(makeEvent('input'));
  v2011fix2Wizard.go(5);
  const v2011fix2Links = v2011fix2AC.generators.nodeLinks.generate(v2011fix2AC.state);
  const v2011fix2Uris = v2011fix2Doc.querySelectorAll('.node-uri');
  assert.equal(v2011fix2Uris.length, v2011fix2Links.length, 'step 5 must render one .node-uri per generated node link');
  assert.ok(v2011fix2Links.length >= 2, 'the default state must generate at least two node links');
  v2011fix2Links.forEach(function(item, idx) {
    const uriEl = v2011fix2Uris[idx];
    // The displayed text must be the link itself: <wbr> carries no
    // characters, so nothing is added or lost.
    assert.equal(uriEl.textContent, item.link, 'the displayed node link must read exactly as the generated link');
    // <wbr> count: one after each delimiter, plus one between each
    // pair of 16-char chunks inside a segment longer than 16 chars.
    const parts54 = item.link.split(/([/&?=])/);
    let expectedWbrs54 = 0;
    parts54.forEach(function(p) {
      if (/^[/&?=]$/.test(p)) expectedWbrs54 += 1;
      else expectedWbrs54 += Math.max(0, Math.ceil(p.length / 16) - 1);
    });
    const wbrs = uriEl.querySelectorAll('wbr');
    assert.equal(wbrs.length, expectedWbrs54, 'one <wbr> must follow each / & ? = plus one between each pair of 16-char chunks');
    const kids = uriEl.children;
    for (let i = 0; i < kids.length; i++) {
      if (kids[i].tagName === 'WBR') {
        const prev = kids[i - 1];
        assert.ok(prev && prev.nodeType === 3 && (/[/&?=]$/.test(prev.text) || prev.text.length === 16), 'every <wbr> must sit directly after a / & ? = or a full 16-char chunk');
      }
    }
    // No unbroken text run may exceed 16 chars: with a <wbr> after
    // every delimiter and inside every long segment, the browser never
    // needs a mid-token break and nothing can overflow a narrow
    // container.
    kids.forEach(function(c) {
      if (c.nodeType === 3) assert.ok(c.text.length <= 16, 'no unbroken text run may exceed 16 chars, got ' + c.text.length + ': ' + c.text);
    });
    // The tokens the live browser split must survive whole: pbk and
    // %2Fxhttp must each sit inside a single text run, not straddle a
    // <wbr>.
    assert.ok(!/pbk/.test(item.link) || uriEl.children.some((c) => c.nodeType === 3 && c.text.includes('pbk=')), 'the pbk token must not be split by a <wbr>');
    assert.ok(!/%2Fxhttp/.test(item.link) || uriEl.children.some((c) => c.nodeType === 3 && c.text.includes('%2Fxhttp')), 'the %2Fxhttp token must not be split by a <wbr>');
  });
  // The copy button must still hand over the exact generated link.
  // Compare element-wise with ==: deepEqual would fail on the
  // cross-realm arrays (the generated links live in the vm realm, the
  // captured copies in this one) even when every string is identical.
  const v2011fix2Copied = [];
  v2011fix2AC.copyText = function(text) { v2011fix2Copied.push(text); };
  v2011fix2Doc.querySelectorAll('.node-row button').forEach(function(btn) { btn.click(); });
  assert.equal(v2011fix2Copied.length, v2011fix2Links.length, 'copying must yield one link per node link');
  v2011fix2Copied.forEach(function(text, idx) {
    assert.equal(text, v2011fix2Links[idx].link, 'copying node link ' + idx + ' must yield the exact generated link');
  });

}


function s71dom() {
  const { makeEvent, buildWizardPage } = shared;
  // §71 DOM flow: reverse-import shape (domain + ACME cert), then the
  // user deletes the bound domain. Nothing auto-selects; a persistent
  // notice offers the choices and the sslip button applies it.
  const page = buildWizardPage();
  const doc = page.document;
  // Build a configured command, then reverse-import it through the
  // real import box, exactly as a user re-importing a deployment.
  const cfg = page.AC.defaultState();
  cfg.serverIp = '198.51.100.7'; cfg.domain = 'node.example.com';
  cfg.features.cert.type = 'acme'; cfg.selectedProtocols = ['sb-naive', 'sb-hysteria2'];
  doc.getElementById('f-import-cmd').value = page.AC.generators.cmdline.generate(cfg);
  doc.getElementById('btn-import-cmd').click();
  const domain = doc.getElementById('f-domain');
  assert.equal(domain.value, 'node.example.com', 'reverse import must restore the bound domain');
  assert.equal(page.AC.state.features.cert.type, 'acme', 'reverse import must restore the ACME cert');
  domain.value = ''; domain.dispatchEvent(makeEvent('input'));
  assert.equal(page.AC.state.features.cert.type, 'acme', 'clearing domain must not auto-select a cert');
  assert.ok(!doc.getElementById('domain-cert-notice').classList.contains('hidden'), 'persistent notice must show under the domain field');
  doc.getElementById('btn-domain-cert-sslip').click();
  assert.equal(page.AC.state.features.cert.type, 'sslip', 'clicking the sslip choice must switch the cert');
  assert.equal(doc.querySelector('input[name="cert-type"][value="sslip"]').checked, true, 'sslip radio must be checked after the choice');
  assert.ok(doc.getElementById('domain-cert-notice').classList.contains('hidden'), 'notice must hide after the choice');
  assert.ok(!domain.classList.contains('invalid'), 'domain field must not be marked invalid after the choice');
}


function s72dom() {
  const { makeEvent, buildWizardPage } = shared;
  // §72: domain filled on Step 1, cert still self-signed (default):
  // Naive must be pickable on Step 2 without a Step 3 detour first.
  const page = buildWizardPage();
  const doc = page.document;
  const domain = doc.getElementById('f-domain');
  domain.value = 'node.example.com'; domain.dispatchEvent(makeEvent('input'));
  assert.equal(page.AC.state.features.cert.type, 'selfsign', 'setup: cert still self-signed');
  const cards = doc.querySelectorAll('#proto-grid-singbox .proto-card');
  const naive = cards.find(c => c.textContent.includes('NaiveProxy'));
  assert.ok(naive, 'Naive card must render');
  assert.ok(!naive.classList.contains('locked'), 'Naive card must not be locked');
  naive.click();
  assert.ok(page.AC.state.selectedProtocols.includes('sb-naive'), 'Naive must be selectable before Step 3 cert choice');
  const errs = page.AC.validate(page.AC.state).errors;
  assert.ok(errs.some(e => e.includes('NaiveProxy') && e.includes('第 3 步证书管理')), 'validator must point Naive cert error at Step 3');
  const acme = doc.querySelector('input[name="cert-type"][value="acme"]');
  acme.checked = true; acme.dispatchEvent(makeEvent('change'));
  assert.ok(!page.AC.validate(page.AC.state).errors.some(e => e.includes('NaiveProxy')), 'ACME cert with domain must clear the Naive error');
}

export const blocks = [[53, 1, s53], [54, 1, s54], [71, 2, s71dom], [72, 1, s72dom]];
