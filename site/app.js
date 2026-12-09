/* Threat Modeling Explorer. No dependencies, no build step. Data comes from data.js. */
(() => {
  'use strict';

  const D = window.TM_DATA;
  const main = document.getElementById('main');
  if (!D || !Array.isArray(D.resources)) {
    main.textContent = 'Não foi possível carregar data.js. Rode `make site` e recarregue.';
    return;
  }
  const L = D.labels;
  const R = D.resources;
  const M = D.methods;
  const byId = new Map(R.map((r) => [r.id, r]));
  const PAGE = 40;
  const FACETS = [
    { key: 'grade', title: 'Grau da fonte', labels: L.grades, get: (r) => [r.grade], short: (k) => k },
    { key: 'topic', title: 'Tema', labels: L.topics, get: (r) => r.topics },
    { key: 'type', title: 'Tipo', labels: L.types, get: (r) => [r.type] },
    { key: 'access', title: 'Acesso', labels: L.access, get: (r) => [r.access] },
    { key: 'level', title: 'Nível', labels: L.levels, get: (r) => [r.level] },
    { key: 'lang', title: 'Idioma', labels: L.langs, get: (r) => [r.lang] },
  ];
  const SORTS = ['relevance', 'grade', 'year', 'title'];

  // ---------- helpers ----------
  const $ = (sel, el = document) => el.querySelector(sel);
  const strip = (s) => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const words = (s) => strip(s).replace(/[^a-z0-9]+/g, ' ').trim();
  const safeUrl = (u) => (typeof u === 'string' && u.startsWith('https://') ? u : null);

  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  // Highlight whole-word-prefix matches when text and its normalised form line up 1:1.
  function hl(text, terms) {
    text = String(text == null ? '' : text);
    if (!terms.length) return text;
    const flat = strip(text);
    if (flat.length !== text.length) return text;
    const spans = [];
    for (const t of terms) {
      const probe = t.replace(/ /g, '[^a-z0-9]+');
      const re = new RegExp('(^|[^a-z0-9])(' + probe + ')', 'g');
      let m;
      while ((m = re.exec(flat))) {
        const start = m.index + m[1].length;
        spans.push([start, start + m[2].length]);
        if (m[0].length === 0) re.lastIndex++;
      }
    }
    if (!spans.length) return text;
    spans.sort((a, b) => a[0] - b[0]);
    const out = [];
    let pos = 0;
    for (const [a, b] of spans) {
      if (a < pos) continue;
      out.push(text.slice(pos, a), h('mark', { text: text.slice(a, b) }));
      pos = b;
    }
    out.push(text.slice(pos));
    return out;
  }

  // ---------- search index ----------
  for (const r of R) {
    r._title = words(r.title);
    r._authors = words(r.authors);
    r._hay = ' ' + words([
      r.id, r.title, r.authors, r.summary, r.limit, r.venue, r.doi, r.isbn, r.year,
      r.topics.map((t) => L.topics[t] + ' ' + t).join(' '), L.types[r.type], r.type, r.origin,
    ].join(' ')) + ' ';
  }
  for (const m of M) {
    m._hay = ' ' + words([m.id, m.name, m.approach, m.question, m.centered_on, m.outputs, m.use_when, m.limits].join(' ')) + ' ';
  }
  const termsOf = (q) => strip(q).split(/\s+/).map((t) => t.replace(/[^a-z0-9]+/g, ' ').trim()).filter(Boolean);
  const hasTerm = (hay, t) => hay.includes(' ' + t);

  // ---------- state <-> URL ----------
  const DEFAULTS = () => ({
    tab: 'acervo', q: '', grade: new Set(), topic: new Set(), type: new Set(), access: new Set(),
    level: new Set(), lang: new Set(), sort: 'relevance', featured: false, essential: false, checked: false,
    id: '', mq: '', mapproach: '', mstatus: '', shown: PAGE,
  });
  let S = DEFAULTS();

  function parseHash() {
    const p = new URLSearchParams(location.hash.replace(/^#/, ''));
    const s = DEFAULTS();
    const tab = p.get('tab');
    if (['acervo', 'metodos', 'graus'].includes(tab)) s.tab = tab;
    s.q = p.get('q') || '';
    for (const f of FACETS) {
      for (const v of (p.get(f.key) || '').split(',')) if (v && f.labels[v] !== undefined) s[f.key].add(v);
    }
    if (SORTS.includes(p.get('sort'))) s.sort = p.get('sort');
    for (const k of ['featured', 'essential', 'checked']) s[k] = p.get(k) === '1';
    s.id = p.get('id') || '';
    s.mq = p.get('mq') || '';
    s.mapproach = p.get('approach') || '';
    s.mstatus = p.get('status') || '';
    return s;
  }

  function serialize() {
    const p = new URLSearchParams();
    p.set('tab', S.tab);
    if (S.tab === 'acervo') {
      if (S.q) p.set('q', S.q);
      for (const f of FACETS) if (S[f.key].size) p.set(f.key, [...S[f.key]].join(','));
      if (S.sort !== 'relevance') p.set('sort', S.sort);
      for (const k of ['featured', 'essential', 'checked']) if (S[k]) p.set(k, '1');
      if (S.id) p.set('id', S.id);
    } else if (S.tab === 'metodos') {
      if (S.mq) p.set('mq', S.mq);
      if (S.mapproach) p.set('approach', S.mapproach);
      if (S.mstatus) p.set('status', S.mstatus);
    }
    return '#' + p.toString();
  }

  function pushState() {
    const next = serialize();
    if (location.hash !== next) history.replaceState(null, '', next);
  }

  // ---------- filtering ----------
  function passes(r, skip) {
    if (S.id && r.id !== S.id) return false;
    for (const f of FACETS) {
      if (f.key === skip || !S[f.key].size) continue;
      if (!f.get(r).some((v) => S[f.key].has(v))) return false;
    }
    if (S.featured && !r.featured) return false;
    if (S.essential && !r.essential) return false;
    if (S.checked && !r.checked) return false;
    const terms = termsOf(S.q);
    for (const t of terms) if (!hasTerm(r._hay, t)) return false;
    return true;
  }

  function score(r, terms) {
    let s = 0;
    for (const t of terms) {
      if (hasTerm(' ' + r._title + ' ', t)) s += 5;
      if (hasTerm(' ' + r._authors + ' ', t)) s += 2;
      if (r.id === t) s += 6;
    }
    return s;
  }

  function sorted(list) {
    const terms = termsOf(S.q);
    const cmpTitle = (a, b) => a.title.localeCompare(b.title, 'pt');
    const cmpGrade = (a, b) => a.grade.localeCompare(b.grade) || cmpTitle(a, b);
    const out = list.slice();
    if (S.sort === 'title') out.sort(cmpTitle);
    else if (S.sort === 'year') out.sort((a, b) => (b.year || 0) - (a.year || 0) || cmpGrade(a, b));
    else if (S.sort === 'grade') out.sort(cmpGrade);
    else if (!terms.length) {
      // no query: start with what the collection recommends (featured, then essential), then by grade
      const rank = (r) => (r.featured ? 2 : 0) + (r.essential ? 1 : 0);
      out.sort((a, b) => rank(b) - rank(a) || cmpGrade(a, b));
    }
    else out.sort((a, b) => score(b, terms) - score(a, terms) || cmpGrade(a, b));
    return out;
  }

  // ---------- header / static bits ----------
  function renderStats() {
    const checked = R.filter((r) => r.checked).length;
    const items = [
      ['Recursos', R.length], ['Métodos', M.length],
      ['Grau A', R.filter((r) => r.grade === 'A').length], ['Verificados', checked],
    ];
    const dl = $('#stats');
    dl.replaceChildren(...items.map(([k, v]) => h('div', {}, h('dt', { text: k }), h('dd', { text: v }))));
  }

  function renderAbout() {
    const box = $('#grades');
    box.replaceChildren(...Object.entries(L.grades).map(([g, text]) =>
      h('div', { class: 'grade-row' }, gradeBadge(g), h('div', {}, text))));
    $('#repo-data').href = D.repo + '/blob/main/data/resources.json';
    $('#repo-methods').href = D.repo + '/blob/main/data/methods.json';
    $('#repo-issue').href = D.repo + '/issues/new/choose';
    $('#repo-link').href = D.repo;
    $('#updated').textContent = 'Dados atualizados até ' + D.updated + '. ' + R.length + ' recursos e ' + M.length + ' métodos.';
  }

  function gradeBadge(g) {
    return h('span', { class: 'grade g-' + g, title: 'Grau ' + g + ': ' + L.grades[g], text: g });
  }

  // ---------- facets ----------
  const facetEls = {};
  function buildFacets() {
    const box = $('#facets');
    box.replaceChildren();
    for (const f of FACETS) {
      const fs = h('fieldset', { class: 'facet' }, h('legend', { text: f.title }));
      facetEls[f.key] = {};
      for (const [val, label] of Object.entries(f.labels)) {
        const input = h('input', { type: 'checkbox', value: val });
        input.addEventListener('change', () => {
          if (input.checked) S[f.key].add(val); else S[f.key].delete(val);
          flushInputs();
          S.id = '';
          S.shown = PAGE;
          render();
        });
        const n = h('span', { class: 'n', text: '0' });
        const text = f.key === 'grade' ? h('span', {}, h('strong', { text: val }), ' · ', shortGrade(label)) : h('span', { text: label });
        const lab = h('label', {}, input, text, n);
        facetEls[f.key][val] = { input, n, lab };
        fs.append(lab);
      }
      box.append(fs);
    }
  }
  const shortGrade = (t) => t.split(':')[0].replace(/\.$/, '');

  function updateFacets() {
    for (const f of FACETS) {
      const counts = {};
      for (const r of R) if (passes(r, f.key)) for (const v of f.get(r)) counts[v] = (counts[v] || 0) + 1;
      for (const [val, el] of Object.entries(facetEls[f.key])) {
        const c = counts[val] || 0;
        el.n.textContent = c;
        el.input.checked = S[f.key].has(val);
        el.lab.classList.toggle('zero', c === 0 && !el.input.checked);
      }
    }
    $('#t-featured').checked = S.featured;
    $('#t-essential').checked = S.essential;
    $('#t-checked').checked = S.checked;
  }

  // ---------- acervo ----------
  function card(r, terms) {
    const url = safeUrl(r.url);
    const title = url
      ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, hl(r.title, terms))
      : h('span', {}, hl(r.title, terms));
    const by = [r.authors, r.year, r.venue].filter(Boolean).join(' · ');
    const doiUrl = r.doi ? 'https://doi.org/' + encodeURI(r.doi) : null;
    return h('article', { class: 'card', id: 'r-' + r.id, 'data-grade': r.grade },
      h('div', { class: 'meta' },
        gradeBadge(r.grade),
        h('span', { class: 'tagx', text: L.types[r.type] }),
        h('span', { class: 'tagx', text: L.access[r.access] }),
        h('span', { class: 'tagx', text: L.levels[r.level] }),
        h('span', { class: 'tagx', text: L.langs[r.lang] }),
        r.essential ? h('span', { class: 'tagx', text: 'essencial' }) : null,
        r.checked ? h('span', { class: 'ok', title: 'A URL respondeu nesta data', text: '✓ ' + r.checked }) : null),
      h('h3', {}, title),
      h('p', { class: 'by' }, hl(by, terms)),
      h('p', { class: 'sum' }, hl(r.summary, terms)),
      h('p', { class: 'lim' }, h('b', { text: 'Limite ' }), hl(r.limit, terms)),
      h('div', { class: 'foot-row' },
        r.topics.map((t) => h('button', { type: 'button', class: 'chip', title: 'Filtrar por este tema',
          onclick: () => { S.topic.add(t); S.id = ''; S.shown = PAGE; render(); } }, L.topics[t])),
        doiUrl ? h('a', { href: doiUrl, target: '_blank', rel: 'noopener noreferrer', text: 'DOI' }) : null,
        h('a', { class: 'idlink', href: '#tab=acervo&id=' + encodeURIComponent(r.id), title: 'Link direto para este recurso', text: '#' + r.id })));
  }

  function activePills() {
    const pills = [];
    const add = (label, fn) => pills.push(h('button', { type: 'button', class: 'pill', onclick: () => { fn(); S.shown = PAGE; render(); } }, label));
    if (S.q) add('busca: ' + S.q, () => { S.q = ''; $('#q').value = ''; });
    if (S.id) add('id: ' + S.id, () => { S.id = ''; });
    for (const f of FACETS) for (const v of S[f.key]) add(f.title + ': ' + f.labels[v].split(':')[0], () => S[f.key].delete(v));
    if (S.featured) add('destaques', () => { S.featured = false; });
    if (S.essential) add('núcleo essencial', () => { S.essential = false; });
    if (S.checked) add('link verificado', () => { S.checked = false; });
    return pills;
  }

  let lastResults = [];
  function renderAcervo() {
    updateFacets();
    const terms = termsOf(S.q);
    lastResults = sorted(R.filter((r) => passes(r)));
    const n = lastResults.length;
    $('#count').textContent = n === 1 ? '1 recurso' : n + ' recursos de ' + R.length;
    $('#active').replaceChildren(...activePills());
    const list = $('#list');
    const slice = lastResults.slice(0, S.shown);
    if (!n) {
      list.replaceChildren(h('div', { class: 'empty' },
        h('p', { text: 'Nenhum recurso com esses filtros.' }),
        h('button', { type: 'button', class: 'btn', onclick: clearAll }, 'Limpar filtros')));
    } else {
      list.replaceChildren(...slice.map((r) => card(r, terms)));
    }
    const more = $('#more');
    more.hidden = slice.length >= n;
    more.textContent = 'Mostrar mais (' + (n - slice.length) + ')';
    $('#sort').value = S.sort;
    if (document.activeElement !== $('#q')) $('#q').value = S.q;
    if (S.id && n === 1) $('#r-' + CSS.escape(S.id))?.classList.add('focus');
  }

  function clearAll() {
    const keepTab = S.tab;
    S = DEFAULTS();
    S.tab = keepTab;
    $('#q').value = '';
    render();
  }

  function csv() {
    const cols = ['id', 'title', 'authors', 'year', 'type', 'grade', 'access', 'level', 'lang', 'topics', 'url', 'doi', 'checked', 'summary', 'limit'];
    const esc = (v) => {
      let s = Array.isArray(v) ? v.join(';') : v == null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;   // keep spreadsheets from running a cell as a formula
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const rows = [cols.join(',')].concat(lastResults.map((r) => cols.map((c) => esc(r[c])).join(',')));
    const blob = new Blob(['﻿' + rows.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = h('a', { href: URL.createObjectURL(blob), download: 'threat-modeling-acervo.csv' });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function copyLink() {
    const btn = $('#copy');
    try { await navigator.clipboard.writeText(location.href); btn.textContent = 'Copiado'; }
    catch { window.prompt('Copie o link:', location.href); }
    setTimeout(() => { btn.textContent = 'Copiar link'; }, 1500);
  }

  // ---------- metodos ----------
  function fillSelect(sel, first, options) {
    sel.replaceChildren(h('option', { value: '', text: first }),
      ...Object.entries(options).map(([v, t]) => h('option', { value: v, text: t })));
  }

  function method(m, terms) {
    const srcs = m.resources.map((id) => byId.get(id)).filter(Boolean);
    return h('article', { class: 'method' + (m.status === 'legacy' ? ' legacy' : ''), id: 'm-' + m.id },
      h('div', { class: 'meta' },
        h('span', { class: 'tagx', text: m.approach }),
        h('span', { class: 'tagx', text: L.methodStatus[m.status] }),
        m.psychology ? h('span', { class: 'tagx', text: 'psicologia da análise' }) : null),
      h('h3', {}, hl(m.name, terms)),
      h('p', { class: 'q' }, hl(m.question, terms)),
      h('dl', {},
        h('dt', { text: 'Centrado em' }), h('dd', {}, hl(m.centered_on, terms)),
        h('dt', { text: 'Produz' }), h('dd', {}, hl(m.outputs, terms)),
        h('dt', { text: 'Use quando' }), h('dd', {}, hl(m.use_when, terms)),
        h('dt', { text: 'Limite' }), h('dd', {}, hl(m.limits, terms)),
        h('dt', { text: 'Fontes' }),
        h('dd', {}, h('div', { class: 'srcs' }, srcs.map((r) =>
          h('a', { class: 'src', href: '#tab=acervo&id=' + encodeURIComponent(r.id), title: r.title },
            gradeBadge(r.grade), r.title.length > 46 ? r.title.slice(0, 44) + '…' : r.title))))));
  }

  function renderMetodos() {
    const terms = termsOf(S.mq);
    const list = M.filter((m) =>
      (!S.mapproach || m.approach === S.mapproach) && (!S.mstatus || m.status === S.mstatus) &&
      terms.every((t) => hasTerm(m._hay, t)));
    $('#mcount').textContent = list.length + ' de ' + M.length + ' métodos';
    $('#mlist').replaceChildren(...(list.length ? list.map((m) => method(m, terms))
      : [h('div', { class: 'empty', text: 'Nenhum método com esses filtros.' })]));
    $('#mq').value = S.mq;
    $('#mapproach').value = S.mapproach;
    $('#mstatus').value = S.mstatus;
  }

  // ---------- tabs / render ----------
  const TITLES = { acervo: 'Acervo', metodos: 'Métodos', graus: 'Graus e uso' };
  function render() {
    for (const a of document.querySelectorAll('.tabs a')) {
      if (a.dataset.tab === S.tab) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    }
    for (const t of Object.keys(TITLES)) $('#tab-' + t).hidden = t !== S.tab;
    document.title = TITLES[S.tab] + ' · Threat Modeling Explorer';
    if (S.tab === 'acervo') renderAcervo();
    else if (S.tab === 'metodos') renderMetodos();
    pushState();
  }

  function onHash() {
    const keep = S.shown;
    S = parseHash();
    S.shown = keep;
    render();
    if (S.id && S.tab === 'acervo') $('#r-' + CSS.escape(S.id))?.scrollIntoView({ block: 'center' });
  }

  // ---------- wiring ----------
  // A control can fire inside a search box's debounce window: take the box's text first.
  function flushInputs() { S.q = $('#q').value; S.mq = $('#mq').value; }
  function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

  function init() {
    renderStats();
    renderAbout();
    buildFacets();
    fillSelect($('#mapproach'), 'Todas', Object.fromEntries([...new Set(M.map((m) => m.approach))].sort().map((a) => [a, a])));
    fillSelect($('#mstatus'), 'Todos', L.methodStatus);

    $('#q').addEventListener('input', debounce((e) => { S.q = e.target.value; S.id = ''; S.shown = PAGE; render(); }, 120));
    $('#sort').addEventListener('change', (e) => { flushInputs(); S.sort = e.target.value; render(); });
    for (const [id, key] of [['t-featured', 'featured'], ['t-essential', 'essential'], ['t-checked', 'checked']]) {
      $('#' + id).addEventListener('change', (e) => { flushInputs(); S[key] = e.target.checked; S.id = ''; S.shown = PAGE; render(); });
    }
    $('#clear').addEventListener('click', clearAll);
    $('#more').addEventListener('click', () => { S.shown += PAGE; renderAcervo(); });
    $('#csv').addEventListener('click', csv);
    $('#copy').addEventListener('click', copyLink);
    $('#toggle-filters').addEventListener('click', (e) => {
      const open = $('#filters').classList.toggle('open');
      e.currentTarget.setAttribute('aria-expanded', String(open));
    });
    $('#mq').addEventListener('input', debounce((e) => { S.mq = e.target.value; render(); }, 120));
    $('#mapproach').addEventListener('change', (e) => { flushInputs(); S.mapproach = e.target.value; render(); });
    $('#mstatus').addEventListener('change', (e) => { flushInputs(); S.mstatus = e.target.value; render(); });

    document.addEventListener('keydown', (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const tag = (document.activeElement && document.activeElement.tagName) || '';
      if (/INPUT|SELECT|TEXTAREA/.test(tag)) return;
      e.preventDefault();
      if (S.tab === 'metodos') $('#mq').focus(); else if (S.tab === 'acervo') $('#q').focus();
    });
    window.addEventListener('hashchange', onHash);
    onHash();
  }

  init();
})();
