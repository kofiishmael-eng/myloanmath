/**
 * Calculator usage measurement.
 * Sends ONE Google Analytics event per page view, the first time a visitor
 * actually uses the calculator (types in a field, changes an option or
 * presses a button inside the tool). It sends only the calculator's name:
 * never any number, amount or other value the visitor enters.
 * Does nothing where Google Analytics isn't loaded (e.g. embedded widgets).
 */
(function(){
  var sent = false;
  function report(e){
    if (sent || typeof window.gtag !== 'function') return;
    var t = e.target;
    if (!t || !t.closest || !t.closest('.card')) return;
    if (!/^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(t.tagName)) return;
    sent = true;
    var name = location.pathname.replace(/^\/+/, '').replace(/\.html$/, '') || 'home';
    window.gtag('event', 'calculator_use', { calculator: name });
  }
  document.addEventListener('input', report, true);
  document.addEventListener('change', report, true);
  document.addEventListener('click', report, true);
})();
