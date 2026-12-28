/** Explicit scenario links use fragments. Legacy query links still open.
 * Security note: the incoming URL is untrusted (anyone can craft a link and
 * send it to someone). Values are only ever assigned to element .value — never
 * to innerHTML — and every value is validated against the target element's own
 * type before being applied. Unknown parameters are ignored entirely.
 *
 * Usage on a calculator page, AFTER that page's own script has registered its
 * input listeners:
 *
 *   ShareState.init({
 *     buttonId: 'loanShareBtn',
 *     fields: { amount: 'loanPrincipal', rate: 'loanRate' }   // param -> element id
 *   });
 */
(function (window, document) {
  'use strict';

  // Accepts plain numbers with optional sign, thousands separators, and decimals.
  // Deliberately strict: anything else is discarded rather than "cleaned up".
  var NUMERIC = /^-?[0-9]{1,3}(,[0-9]{3})*(\.[0-9]+)?$|^-?[0-9]*(\.[0-9]+)?$/;
  var MAX_VALUE_LENGTH = 20;
  var MAX_PARAMS = 30;

  function isNumericField(elementNode) {
    var type = (elementNode.getAttribute('type') || 'text').toLowerCase();
    return elementNode.tagName === 'INPUT' && (type === 'text' || type === 'number');
  }

  function isCheckbox(elementNode) {
    return elementNode.tagName === 'INPUT' && (elementNode.getAttribute('type') || '').toLowerCase() === 'checkbox';
  }

  /** Returns true only if the value is safe and meaningful for this element. */
  function isAcceptable(elementNode, rawValue) {
    if (typeof rawValue !== 'string') return false;
    if (rawValue.length === 0 || rawValue.length > MAX_VALUE_LENGTH) return false;

    if (elementNode.tagName === 'SELECT') {
      // Only accept a value that is actually one of this select's own options.
      for (var i = 0; i < elementNode.options.length; i++) {
        if (elementNode.options[i].value === rawValue) return true;
      }
      return false;
    }
    if (isCheckbox(elementNode)) {
      return rawValue === '0' || rawValue === '1';
    }
    if (isNumericField(elementNode)) {
      if (elementNode.dataset && elementNode.dataset.numberKind && window.FinanceTools) {
        return Number.isFinite(window.FinanceTools.parseInput(rawValue, elementNode.dataset.numberKind));
      }
      return NUMERIC.test(rawValue) && /[0-9]/.test(rawValue);
    }
    return false;
  }

  function readValue(elementNode) {
    if (isCheckbox(elementNode)) return elementNode.checked ? '1' : '0';
    return elementNode.value;
  }

  function writeValue(elementNode, rawValue) {
    if (isCheckbox(elementNode)) elementNode.checked = (rawValue === '1');
    else elementNode.value = rawValue;
  }

  function fireChange(elementNode) {
    // Calculator pages listen on 'input', 'change', or both — send both so the
    // page recalculates exactly as if the visitor had typed the value.
    ['input', 'change'].forEach(function (eventName) {
      var evt;
      try {
        evt = new window.Event(eventName, { bubbles: true });
      } catch (e) {
        evt = document.createEvent('Event');
        evt.initEvent(eventName, true, false);
      }
      elementNode.dispatchEvent(evt);
    });
  }

  function currentParams() {
    var search = window.location.hash.indexOf('#scenario=') === 0
      ? '?' + window.location.hash.slice(10) : window.location.search;
    if (search && search.length > 1 && window.history.replaceState && (window.scenarioVisit || window.location.hash.indexOf('#scenario=') === 0 || !window.gtag)) {
      try { window.history.replaceState(null, '', window.location.pathname); } catch (ignore) {}
    }
    var out = {};
    if (!search || search.length < 2) return out;
    var pairs = search.slice(1).split('&');
    var count = Math.min(pairs.length, MAX_PARAMS);
    for (var i = 0; i < count; i++) {
      var eq = pairs[i].indexOf('=');
      if (eq < 1) continue;
      try {
        var key = decodeURIComponent(pairs[i].slice(0, eq).replace(/\+/g, ' '));
        var val = decodeURIComponent(pairs[i].slice(eq + 1).replace(/\+/g, ' '));
        out[key] = val;
      } catch (e) { /* malformed percent-encoding — skip this pair */ }
    }
    return out;
  }

  function buildQuery(fields, config) {
    var parts = [];
    Object.keys(fields).forEach(function (param) {
      var node = document.getElementById(fields[param]);
      if (!node) return;
      var value = config && config.readValue ? config.readValue(node) : undefined;
      if (value === undefined) value = readValue(node);
      // Validate the exact text using the same field parser as the calculator.
      if (value !== '' && node.dataset && node.dataset.numberKind && window.FinanceTools) {
        // A page override already returns a canonical value in its stored unit.
        var parsed = window.FinanceTools.parseInput(value, node.dataset.numberKind);
        if (!Number.isFinite(parsed)) return;
        // Keep the validated spelling: even small decimals must not become exponent notation.
      }
      if (value === '' || value === null || typeof value === 'undefined') return;
      parts.push(encodeURIComponent(param) + '=' + encodeURIComponent(value));
    });
    return parts.length ? '?shared=1#scenario=' + parts.join('&') : '';
  }

  function shareUrl(fields, config) {
    return window.location.origin + window.location.pathname + buildQuery(fields, config);
  }

  function copyText(text) {
    if (window.navigator && window.navigator.clipboard && window.navigator.clipboard.writeText) {
      return window.navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      try {
        var scratch = document.createElement('textarea');
        scratch.value = text;
        scratch.setAttribute('readonly', '');
        scratch.style.position = 'fixed';
        scratch.style.top = '-1000px';
        document.body.appendChild(scratch);
        scratch.select();
        var ok = document.execCommand('copy');
        document.body.removeChild(scratch);
        ok ? resolve() : reject(new Error('copy rejected'));
      } catch (err) { reject(err); }
    });
  }

  function init(config) {
    if (!config || !config.fields) return;
    var fields = config.fields;
    var applied = 0;

    // 1. Apply any inputs supplied in the URL.
    var incoming = currentParams();
    Object.keys(fields).forEach(function (param) {
      if (!Object.prototype.hasOwnProperty.call(incoming, param)) return;
      var node = document.getElementById(fields[param]);
      if (!node) return;
      var value = incoming[param];
      if (!isAcceptable(node, value)) return;
      writeValue(node, value);
      fireChange(node);
      applied++;
    });

    // Wire the copy-link button.
    var button = config.buttonId ? document.getElementById(config.buttonId) : null;
    if (button) {
      var idleLabel = button.textContent;
      button.addEventListener('click', function () {
        if (!window.confirm('Anyone with this link can read the calculator inputs. Only share values you are comfortable disclosing. Copy this scenario?')) return;
        var url = shareUrl(fields, config);
        copyText(url).then(function () {
          button.textContent = 'Link copied!';
          if (window.toolEvent) window.toolEvent('calculator_share');
        })['catch'](function () {
          // Clipboard blocked (common on insecure origins) — put the link on
          // screen so it can still be copied by hand.
          button.textContent = 'Copy failed';
          window.prompt('Copy this link:', url);
        });
        window.setTimeout(function () { button.textContent = idleLabel; }, 1800);
      });
    }

    return { applied: applied, shareUrl: function () { return shareUrl(fields, config); } };
  }

  window.ShareState = { init: init };
})(window, document);
