// Only named actions and the static page slug. Never pass input or output text.
(function () {
  var started = false, completed = false, timer, hadError = false;
  function report(action) {
    if (window.scenarioVisit || typeof window.gtag !== 'function') return;
    window.gtag('event', action, {calculator: location.pathname.split('/').pop().replace(/\.html$/, '')});
  }
  window.toolEvent = report;
  function observe(e) {
    if (!e.isTrusted || !e.target.matches('input,select,textarea')) return;
    var card = e.target.closest('.card');
    if (!card) return;
    if (!started) {
      started = true;
      report('calculator_use'); // historical first-use series
      report('calculator_start');
    }
    clearTimeout(timer);
    timer = setTimeout(function () {
      var output = card.querySelector('.result-text');
      if (!output || !output.getClientRects().length) return;
      var error = output.classList.contains('error');
      if (error && !hadError) report('calculator_error');
      hadError = error;
      if (!completed && !error && /[0-9]/.test(output.textContent)) {
        completed = true;
        report('calculator_complete');
      }
    }, 650);
  }
  ['input','change'].forEach(function(name){ document.addEventListener(name,observe,true); });
  document.addEventListener('click', function(e){
    if (!e.isTrusted) return;
    if (e.target.closest('.related a, .content a[href$="-calculator.html"], .next-tools a')) report('related_tool_click');
    if (e.target.closest('[data-print]')) report('print_request');
    if (e.target.closest('.compare-box > summary') && !e.target.closest('details').open) report('scenario_compare');
    if (e.target.closest('button[id$="ScheduleBtn"]') && /show/i.test(e.target.textContent)) report('schedule_request');
  }, true);
})();
