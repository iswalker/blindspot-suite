# Tests

Playwright suites that load `../index.html` in Chromium with YNAB, the config database and the tax-figure source mocked,
then check what the page shows and stores. One file per feature (`tax_*` Taxes, `rw_*` Runway, `cf_*` Cash Flow).

    cd tests && npm install      # once (or use a global Playwright; Chromium must be installed)
    node run.js                  # everything
    node run.js tax_cg           # suites whose name contains "tax_cg"
    node tax_cg_test.js          # a single suite

- The page's clock is pinned to 4 Dec 2026 (`lib.js`), so "this year" is 2026 whatever day the tests run.
- `fixtures/pe/` holds the few PolicyEngine parameter files the figure-loading suites read; `fixtures/js-yaml.min.js` parses them.
- Screenshots some suites take for eyeballing go to the OS temp folder, not the repo.
- Each suite uses its own port, so they can also be run in parallel from separate shells.
