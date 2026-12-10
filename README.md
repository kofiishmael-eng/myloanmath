# myloanmath
free loan, mortgage, and numbers -to- word calculators-myloanmath.com

## Before each release

1. `node --test tests/finance.test.js` must pass.
2. After changing any `.js` file or `style.css`, run `node stamp-assets.js`. It adds a content fingerprint (`?v=…`) to every page's links to those files, so visitors never get a new page with an engine file their browser cached before the release. `node stamp-assets.js --check` reports stale stamps.
3. After adding or removing a page, run `python build-sitemap.py`.
