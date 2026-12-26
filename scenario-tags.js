// Synchronous first-party entry point before any third-party tags.
// Shared scenarios (including legacy query links) and unknown query fields
// bypass these services. Never include user-supplied amounts in telemetry.
(function () {
  window.scenarioVisit = location.search === '?shared=1' || location.hash.indexOf('#scenario=') === 0 ||
    Array.from(new URLSearchParams(location.search).keys()).some(function (key) {
      return !/^(utm_[a-z_]+|gclid|fbclid|msclkid|gbraid|wbraid)$/i.test(key);
    });
  if (window.scenarioVisit) return;
  function load(src, anonymous) {
    var node = document.createElement('script');
    node.async = true;
    if (anonymous) node.crossOrigin = 'anonymous';
    node.src = src;
    document.head.appendChild(node);
  }
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  window.gtag('js', new Date());
  window.gtag('config', 'G-XL6TXYDCLD', {
    page_location: location.origin + location.pathname,
    page_referrer: document.referrer.split(/[?#]/)[0]
  });
  load('https://www.googletagmanager.com/gtag/js?id=G-XL6TXYDCLD');
  load('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9412143347948347', true);
})();
