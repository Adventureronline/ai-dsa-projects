/*
 * Search Engine From Scratch — browser UI.
 * Vanilla JS, no network calls. All ranking/evaluation runs locally via
 * core.js (window.SearchCore) over corpus.js (window.SearchCorpus).
 */
(function () {
  'use strict';

  var core = window.SearchCore;
  var corpus = window.SearchCorpus;

  var buildStart = performance.now();
  var index = core.buildIndex(corpus.documents);
  var buildMs = performance.now() - buildStart;

  var form = document.getElementById('search-form');
  var input = document.getElementById('query');
  var suggestionsEl = document.getElementById('suggestions');
  var statusEl = document.getElementById('status');
  var resultsEl = document.getElementById('results');
  var summaryEl = document.getElementById('results-summary');

  function fmt(n, digits) {
    return Number(n).toFixed(digits == null ? 3 : digits);
  }

  /* ------------------------------------------------------------ index stats */
  document.getElementById('stat-docs').textContent = index.stats.documentCount;
  document.getElementById('stat-terms').textContent =
    index.stats.termCount.toLocaleString('en-US');
  document.getElementById('stat-avglen').textContent =
    fmt(index.stats.avgDocLength, 1) + ' tokens';
  document.getElementById('stat-tokens').textContent =
    index.stats.totalTokens.toLocaleString('en-US');
  document.getElementById('stat-build').textContent = fmt(buildMs, 2) + ' ms';
  document.getElementById('corpus-note').textContent =
    'Corpus: ' + corpus.description;

  /* -------------------------------------------------------------- evaluation */
  (function renderEvaluation() {
    var report = core.evaluate(index, corpus.labelledQueries);
    document.getElementById('eval-intro').textContent =
      'Computed live in your browser over ' + report.queryCount +
      ' labelled queries (8 judged-relevant documents each, so recall@5 ' +
      'is capped at 5/8 = 0.625 by construction). MRR uses the top 10.';
    document.getElementById('eval-p5').textContent = fmt(report.precisionAt5);
    document.getElementById('eval-r5').textContent = fmt(report.recallAt5);
    document.getElementById('eval-mrr').textContent = fmt(report.mrr);

    var rows = report.perQuery.map(function (q) {
      return '<tr><td>' + escapeHtml(q.query) + '</td>' +
        '<td class="num">' + fmt(q.precisionAt5, 2) + '</td>' +
        '<td class="num">' + fmt(q.recallAt5, 3) + '</td>' +
        '<td class="num">' + fmt(q.reciprocalRank, 2) + '</td></tr>';
    }).join('');
    document.getElementById('eval-table-wrap').innerHTML =
      '<table><thead><tr><th scope="col">Labelled query</th>' +
      '<th scope="col" class="num">P@5</th><th scope="col" class="num">R@5</th>' +
      '<th scope="col" class="num">RR</th></tr></thead><tbody>' + rows +
      '</tbody></table>';

    var failuresEl = document.getElementById('eval-failures');
    if (!report.failures.length) {
      failuresEl.innerHTML = '<li>None — no non-relevant document displaced a relevant one from the top 5.</li>';
    } else {
      failuresEl.innerHTML = report.failures.map(function (q) {
        return '<li>“' + escapeHtml(q.query) + '” missed ' +
          q.missedRelevant.length + ' of ' + q.relevantCount +
          ' relevant: ' + q.missedRelevant.map(function (id) {
            return '<code>' + escapeHtml(id) + '</code>';
          }).join(', ') + '</li>';
      }).join('');
    }
    document.getElementById('eval-note').textContent =
      'These numbers are measured on this bundled corpus with the current ' +
      'ranking weights; they are not claims about web-scale search quality.';
  })();

  /* ---------------------------------------------------------------- helpers */
  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function highlight(text, terms) {
    var html = escapeHtml(text);
    terms.forEach(function (term) {
      var pattern = new RegExp(
        '\\b(' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '[a-z0-9]*)', 'gi');
      html = html.replace(pattern, '<mark>$1</mark>');
    });
    return html;
  }

  /* ----------------------------------------------------------------- search */
  function runSearch(rawQuery) {
    var query = String(rawQuery || '').trim();
    hideSuggestions();
    if (!query) {
      statusEl.textContent = 'Type a query to search ' +
        index.stats.documentCount + ' documents.';
      resultsEl.innerHTML = '';
      summaryEl.textContent = 'Run a search to see ranked results with per-document score breakdowns.';
      return;
    }

    var start = performance.now();
    var outcome = core.search(index, query, 10);
    var elapsed = performance.now() - start;

    document.getElementById('stat-query').textContent = fmt(elapsed, 2) + ' ms';
    document.getElementById('stat-candidates').textContent =
      outcome.candidateCount + ' of ' + index.stats.documentCount;

    if (outcome.corrections.length) {
      var fixes = outcome.corrections.map(function (c) {
        return '“' + c.from + '” → “' + c.to + '”';
      }).join(', ');
      statusEl.innerHTML = '';
      var span = document.createElement('span');
      span.className = 'correction';
      span.textContent = 'Did you mean: ' + fixes +
        '? Showing results for the corrected query.';
      statusEl.appendChild(span);
    } else {
      statusEl.textContent = outcome.results.length
        ? 'Found ' + outcome.results.length + ' results in ' + fmt(elapsed, 2) +
          ' ms (scored ' + outcome.candidateCount + ' candidate documents from posting lists).'
        : 'No documents match “' + query + '”. Try different terms.';
    }

    summaryEl.textContent = outcome.results.length
      ? 'Top ' + outcome.results.length + ' results for “' + query + '”, ' +
        'ranked by hybrid score = 0.7 × normalised BM25 + 0.3 × TF-IDF cosine.'
      : 'No results for “' + query + '”.';

    if (!outcome.results.length) {
      resultsEl.innerHTML = '<li class="empty">No matching documents in the bundled corpus.</li>';
      return;
    }

    resultsEl.innerHTML = outcome.results.map(function (r) {
      var snippet = core.makeSnippet(r.doc.body, outcome.queryTerms);
      return '<li>' +
        '<p class="result-title">' + highlight(r.doc.title, outcome.queryTerms) + '</p>' +
        '<p class="result-meta"><span class="category">' + escapeHtml(r.doc.category) +
          '</span> · <span class="mono">' + escapeHtml(r.doc.id) + '</span></p>' +
        '<p class="result-snippet">' + highlight(snippet, outcome.queryTerms) + '</p>' +
        '<div class="scores" aria-label="Score breakdown">' +
          '<span>Hybrid <b>' + fmt(r.hybrid) + '</b></span>' +
          '<span>BM25 <b>' + fmt(r.bm25) + '</b></span>' +
          '<span>TF-IDF cosine <b>' + fmt(r.tfidfCosine) + '</b></span>' +
        '</div></li>';
    }).join('');
  }

  form.addEventListener('submit', function (event) {
    event.preventDefault();
    runSearch(input.value);
  });

  document.querySelectorAll('button.example').forEach(function (button) {
    button.addEventListener('click', function () {
      input.value = button.textContent.trim();
      runSearch(input.value);
      input.focus();
    });
  });

  /* ------------------------------------------------------------ autocomplete */
  var activeIndex = -1;
  var currentSuggestions = [];

  function hideSuggestions() {
    suggestionsEl.hidden = true;
    suggestionsEl.innerHTML = '';
    input.setAttribute('aria-expanded', 'false');
    activeIndex = -1;
    currentSuggestions = [];
  }

  function currentPrefix() {
    var value = input.value;
    var match = value.toLowerCase().match(/([a-z0-9]+)$/);
    return match ? match[1] : '';
  }

  function showSuggestions() {
    var prefix = currentPrefix();
    if (prefix.length < 2) { hideSuggestions(); return; }
    currentSuggestions = index.trie.suggest(prefix, 8)
      .filter(function (s) { return s.term !== prefix; });
    if (!currentSuggestions.length) { hideSuggestions(); return; }
    activeIndex = -1;
    suggestionsEl.innerHTML = currentSuggestions.map(function (s, i) {
      return '<li role="option" id="suggestion-' + i + '" aria-selected="false" ' +
        'data-term="' + escapeHtml(s.term) + '"><span>' + escapeHtml(s.term) +
        '</span><span class="freq">×' + s.frequency + ' in corpus</span></li>';
    }).join('');
    suggestionsEl.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  function setActive(i) {
    var items = suggestionsEl.querySelectorAll('li');
    items.forEach(function (item, j) {
      item.classList.toggle('active', j === i);
      item.setAttribute('aria-selected', j === i ? 'true' : 'false');
    });
    activeIndex = i;
    if (i >= 0) input.setAttribute('aria-activedescendant', 'suggestion-' + i);
    else input.removeAttribute('aria-activedescendant');
  }

  function acceptSuggestion(term) {
    var prefix = currentPrefix();
    input.value = input.value.slice(0, input.value.length - prefix.length) + term + ' ';
    hideSuggestions();
    input.focus();
  }

  input.addEventListener('input', showSuggestions);
  input.addEventListener('keydown', function (event) {
    if (suggestionsEl.hidden) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive(Math.min(activeIndex + 1, currentSuggestions.length - 1));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive(Math.max(activeIndex - 1, -1));
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      acceptSuggestion(currentSuggestions[activeIndex].term);
    } else if (event.key === 'Escape') {
      hideSuggestions();
    }
  });
  suggestionsEl.addEventListener('mousedown', function (event) {
    var item = event.target.closest('li[data-term]');
    if (item) {
      event.preventDefault();
      acceptSuggestion(item.getAttribute('data-term'));
    }
  });
  document.addEventListener('click', function (event) {
    if (!event.target.closest('.autocomplete')) hideSuggestions();
  });

  /* ------------------------------------------------------------ initial run */
  input.value = 'inverted index posting lists';
  runSearch(input.value);
})();
