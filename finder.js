/* In-page finder — Ctrl+F simulation */
(function () {
  'use strict';

  var MARK_CLASS   = 'finder-highlight';
  var ACTIVE_CLASS = 'finder-highlight--active';
  var DEBOUNCE_MS  = 120;

  var SKIP_TAGS = {
    SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEMPLATE: 1, TEXTAREA: 1,
    INPUT: 1, SELECT: 1, OPTION: 1, IFRAME: 1, CANVAS: 1,
    SVG: 1, VIDEO: 1, AUDIO: 1
  };

  var SKIP_SELECTOR = [
    '#finder', '#finderToggle', '.' + MARK_CLASS,
    '[data-finder-ignore]', '[hidden]', '[aria-hidden="true"]'
  ].join(', ');

  var reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var finder   = document.getElementById('finder');
  var toggle   = document.getElementById('finderToggle');
  var input    = document.getElementById('finderInput');
  var countEl  = document.getElementById('finderCount');
  var prevBtn  = document.getElementById('finderPrev');
  var nextBtn  = document.getElementById('finderNext');
  var closeBtn = document.getElementById('finderClose');

  if (!finder || !toggle || !input) return;

  var marks = [];
  var activeIndex = -1;
  var lastQuery = '';
  var timer = null;
  var writeLock = false;
  var observer = null;

  function clearHighlights() {
    if (!marks.length) return;
    var parents = [];
    for (var i = 0; i < marks.length; i++) {
      var mark = marks[i];
      var parent = mark.parentNode;
      if (!parent) continue;
      parent.replaceChild(document.createTextNode(mark.textContent), mark);
      if (parents.indexOf(parent) === -1) parents.push(parent);
    }
    for (var j = 0; j < parents.length; j++) parents[j].normalize();
    marks = [];
    activeIndex = -1;
  }

  function isVisible(el) {
    if (el.closest(SKIP_SELECTOR)) return false;
    if (typeof el.checkVisibility === 'function') {
      return el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true });
    }
    return !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length);
  }

  function collectTextNodes() {
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var parent = node.parentNode;
        if (!parent || parent.nodeType !== 1) return NodeFilter.FILTER_REJECT;
        if (SKIP_TAGS[parent.nodeName]) return NodeFilter.FILTER_REJECT;
        if (!isVisible(parent)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    return nodes;
  }

  function reconnectObserver() {
    if (!observer) return;
    var roots = [
      document.getElementById('posts'),
      document.getElementById('post-view')
    ].filter(Boolean);
    roots.forEach(function (root) {
      observer.observe(root, { childList: true, subtree: true });
    });
  }

  function runSearch(term) {
    writeLock = true;

    // Our own highlight DOM edits must not re-trigger the observer.
    if (observer) observer.disconnect();

    clearHighlights();
    lastQuery = term;

    if (!term) {
      updateUI();
      writeLock = false;
      reconnectObserver();
      return;
    }

    var needle = term.toLowerCase();
    var nodes = collectTextNodes();

    for (var n = 0; n < nodes.length; n++) {
      var node = nodes[n];
      var text = node.nodeValue;
      var hay  = text.toLowerCase();

      var idx = hay.indexOf(needle);
      if (idx === -1) continue;

      var frag = document.createDocumentFragment();
      var cursor = 0;

      while (idx !== -1) {
        if (idx > cursor) frag.appendChild(document.createTextNode(text.slice(cursor, idx)));
        var mark = document.createElement('mark');
        mark.className = MARK_CLASS;
        mark.textContent = text.slice(idx, idx + term.length);
        frag.appendChild(mark);
        marks.push(mark);
        cursor = idx + term.length;
        idx = hay.indexOf(needle, cursor);
      }
      if (cursor < text.length) frag.appendChild(document.createTextNode(text.slice(cursor)));
      node.parentNode.replaceChild(frag, node);
    }

    if (marks.length) setActive(0, false);
    else updateUI();

    writeLock = false;
    reconnectObserver();
  }

  function setActive(index, smooth) {
    if (!marks.length) { activeIndex = -1; updateUI(); return; }
    if (activeIndex >= 0 && marks[activeIndex]) {
      marks[activeIndex].classList.remove(ACTIVE_CLASS);
    }
    activeIndex = ((index % marks.length) + marks.length) % marks.length;
    var el = marks[activeIndex];
    el.classList.add(ACTIVE_CLASS);
    el.scrollIntoView({
      block: 'center',
      inline: 'nearest',
      behavior: (smooth && !reducedMotion) ? 'smooth' : 'auto'
    });
    updateUI();
  }

  function step(delta) {
    if (!marks.length) return;
    setActive(activeIndex + delta, true);
  }

  function updateUI() {
    var total    = marks.length;
    var hasQuery = input.value.length > 0;
    var empty    = hasQuery && total === 0;
    countEl.textContent = total ? (activeIndex + 1) + '/' + total : '0/0';
    countEl.classList.toggle('is-empty', empty);
    input.classList.toggle('is-empty', empty);
    prevBtn.disabled = total === 0;
    nextBtn.disabled = total === 0;
  }

  function openFinder() {
    if (!finder.hidden) { input.focus(); input.select(); return; }
    finder.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    input.focus();
    input.select();
    if (input.value) runSearch(input.value);
    else updateUI();
  }

  function closeFinder() {
    if (finder.hidden) return;
    clearTimeout(timer);
    finder.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    writeLock = true;
    clearHighlights();
    writeLock = false;
    lastQuery = '';
    input.value = '';
    updateUI();
    toggle.focus();
  }

  function toggleFinder() {
    if (finder.hidden) openFinder(); else closeFinder();
  }

  input.addEventListener('input', function () {
    clearTimeout(timer);
    timer = setTimeout(function () { runSearch(input.value); }, DEBOUNCE_MS);
  });

  input.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (input.value !== lastQuery) {
        clearTimeout(timer);
        runSearch(input.value);
        return;
      }
      step(e.shiftKey ? -1 : 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeFinder();
    }
  });

  prevBtn.addEventListener('click', function () { step(-1); });
  nextBtn.addEventListener('click', function () { step(1); });
  closeBtn.addEventListener('click', closeFinder);
  toggle.addEventListener('click', toggleFinder);

  document.addEventListener('keydown', function (e) {
    var isFindShortcut = (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'f';
    if (isFindShortcut) {
      e.preventDefault();
      openFinder();
    } else if (e.key === 'Escape' && !finder.hidden) {
      e.preventDefault();
      closeFinder();
    }
  }, true);

  // Watch content roots for *real* content changes (post loaded, cards injected).
  if (typeof MutationObserver === 'function') {
    var contentRoots = [
      document.getElementById('posts'),
      document.getElementById('post-view')
    ].filter(Boolean);

    if (contentRoots.length) {
      observer = new MutationObserver(function () {
        if (writeLock || finder.hidden || !input.value) return;
        clearTimeout(timer);
        timer = setTimeout(function () {
          if (input.value) runSearch(input.value);
        }, DEBOUNCE_MS);
      });
      reconnectObserver();
    }
  }

  window.PageFinder = {
    open: openFinder,
    close: closeFinder,
    refresh: function () {
      if (!finder.hidden && input.value) runSearch(input.value);
    }
  };

  updateUI();
})();