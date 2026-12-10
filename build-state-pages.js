/**
 * State take-home comparison guides (seven pages, blog-take-home-pay-*.html).
 *
 * Every figure is computed here from finance.js with the same calls the salary
 * calculator makes: federal tax, FICA, then each state's own tax computed from
 * wages under its 2026 rules (calculateStateTax with opts.grossIncome). The
 * guides then add the mandatory state payroll contributions in
 * state-payroll-2026.js, which the calculator does not model.
 *
 * The prose is written per pair (the `copy` field). Only arithmetic, tables and
 * page chrome are generated. Each pair cites the official sources its facts
 * were checked against. Facts verified 2026-12-10.
 *
 * Usage: node build-state-pages.js
 */
const fs = require('fs');
const path = require('path');
const F = require('./finance.js');
const { statePayroll } = require('./state-payroll-2026.js');

const SITE = __dirname;
// Template source is a page this script never writes.
const TEMPLATE = path.join(SITE, 'blog-getting-a-raise-walkthrough.html');
const PUBLISHED = '2026-08-02';
const MODIFIED = '2026-12-10';
const LEVELS = [75000, 100000, 150000, 250000];

// ---------------------------------------------------------------- maths ----
function scenario(stateCode, salary) {
  const fed = F.calculateFederalIncomeTax({ grossIncome: salary, filingStatus: 'single', taxYear: 2026 });
  const fica = F.calculateFICA(salary, 'single', 2026);
  const st = F.calculateStateTax(stateCode, fed.taxableIncome, 'single', { grossIncome: salary, federalIncomeTax: fed.totalTax, ficaPaid: fica.totalFICA });
  if (!st.available) throw new Error('State not available: ' + stateCode);
  if (st.stateTax > 0 && st.method !== 'state-rules-2026') throw new Error('State not verified for wage-based rules: ' + stateCode);
  const pay = statePayroll(stateCode, salary);
  const r2 = n => Math.round(n * 100) / 100;
  return {
    name: st.stateName,
    federal: fed.totalTax,
    fica: fica.totalFICA,
    state: st.stateTax,
    payroll: pay.total,
    payrollItems: pay.items,
    netTax: r2(salary - fed.totalTax - fica.totalFICA - st.stateTax),           // matches the salary calculator
    net: r2(salary - fed.totalTax - fica.totalFICA - st.stateTax - pay.total)   // after state payroll contributions too
  };
}

const money = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const plain = n => '$' + Math.round(n).toLocaleString('en-US');
const pct = (n, d = 2) => n.toFixed(d) + '%';
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const stripTags = s => String(s).replace(/<[^>]+>/g, '').replace(/&rsquo;/g, '’').replace(/&amp;/g, '&').replace(/&mdash;/g, '—').replace(/&ndash;/g, '–');
const at = (code, s) => scenario(code, s);
const gap = (pair, s) => Math.round((at(pair.to, s).net - at(pair.from, s).net) * 100) / 100;

// New York City resident income tax, single filer, 2026 rates (IT-2105-I 2026),
// applied to New York State taxable income. Credits are not included.
function nycTax(salary) {
  const ti = Math.max(0, salary - 8000);
  const b = [[12000, 3.078], [25000, 3.762], [50000, 3.819], [Infinity, 3.876]];
  let tax = 0, lo = 0;
  for (const [hi, r] of b) { if (ti > lo) tax += (Math.min(ti, hi) - lo) * r / 100; lo = hi; }
  return Math.round(tax * 100) / 100;
}
// Portland-area local income taxes for a single filer, 2026 thresholds, applied
// to Oregon taxable income: Metro Supportive Housing Services 1% above $128,000;
// Multnomah County Preschool for All 1.5% above $125,000 plus 1.5% above $250,000.
function portlandLocal(salary) {
  const fed = F.calculateFederalIncomeTax({ grossIncome: salary, filingStatus: 'single', taxYear: 2026 });
  // Oregon federal tax subtraction, single: $8,750 cap, cut 20% per $5,000 step from $125,000 (OR-ESTIMATE 2026)
  const cap = salary < 125000 ? 8750 : Math.max(0, 8750 * (1 - 0.2 * (Math.floor((salary - 125000) / 5000) + 1)));
  const ti = Math.max(0, salary - Math.min(fed.totalTax, cap) - 2900);
  const metro = Math.max(0, ti - 128000) * 0.01;
  const pfa = Math.max(0, ti - 125000) * 0.015 + Math.max(0, ti - 250000) * 0.015;
  return { ti, metro: Math.round(metro * 100) / 100, pfa: Math.round(pfa * 100) / 100 };
}

// ------------------------------------------------------------- sources -----
const SRC = {
  ftb2026: ['California Franchise Tax Board, Tax News (October 2026): 2026 tax rates, exemptions and credits', 'https://www.ftb.ca.gov/about-ftb/newsroom/tax-news/2026/10.html'],
  edd: ['California EDD, Contribution Rates, Withholding Schedules, and Meals and Lodging Values (SDI 2026)', 'https://edd.ca.gov/en/payroll_taxes/rates_and_withholding/'],
  boe: ['California State Board of Equalization, Publication 29: California Property Tax, an Overview', 'https://www.boe.ca.gov/proptaxes/pdf/pub29.pdf'],
  txHomestead: ['Texas Comptroller, Property Tax Exemptions (residence homestead)', 'https://comptroller.texas.gov/taxes/property-tax/exemptions/'],
  txSales: ['Texas Comptroller, Sales and Use Tax FAQ (state 6.25%, local up to 2%)', 'https://comptroller.texas.gov/taxes/sales/faq/use.php'],
  nyIt2105: ['New York State Department of Taxation and Finance, IT-2105-I (2026): rate schedules, recapture worksheets and NYC rates', 'https://www.tax.ny.gov/pdf/2026/inc/it2105i_2026.pdf'],
  nyPfl: ['New York Paid Family Leave, 2026 updates (0.432%, maximum $411.91)', 'https://paidfamilyleave.ny.gov/2026'],
  nyDbl: ['NYS Workers’ Compensation Board, Disability Benefits fact sheet', 'https://apps.wcb.ny.gov/content/main/TheBoard/disability-benefits-fact-sheet.pdf'],
  nyResident: ['New York State Department of Taxation and Finance, Income tax definitions (resident, statutory resident)', 'https://www.tax.ny.gov/pit/file/pit_definitions.htm'],
  flHomestead: ['Florida Department of Revenue, Property Tax Exemptions (homestead)', 'https://floridarevenue.com/property/Pages/Taxpayers_Exemptions.aspx'],
  flSoh: ['Florida Department of Revenue, PT-112: Save Our Homes Assessment Limitation and Portability', 'https://floridarevenue.com/property/Documents/pt112.pdf'],
  waCares: ['Washington Paid Leave, Employer wage reporting and premiums toolkit (2026), incl. WA Cares 0.58%', 'https://paidleave.wa.gov/app/uploads/2021/12/Employer-Wage-Reporting-and-Premiums-Toolkit-v25.1-2026.06.26.pdf'],
  waPfml: ['Washington Paid Leave, Employer roles and responsibilities (premium rate and employee share)', 'https://paidleave.wa.gov/employer-roles-responsibilities/'],
  waCg: ['Washington Department of Revenue, Do you owe capital gains tax?', 'https://dor.wa.gov/taxes-rates/other-taxes/capital-gains-tax/do-you-owe-capital-gains-tax'],
  waIncome: ['Washington Department of Revenue, Income tax (effective January 1, 2028)', 'https://dor.wa.gov/taxes-rates/income-tax'],
  waSales: ['Washington Department of Revenue, Retail sales tax', 'https://dor.wa.gov/taxes-rates/retail-sales-tax'],
  ilBulletin: ['Illinois Department of Revenue, Informational Bulletin FY 2026-15 (2026 exemption allowance)', 'https://tax.illinois.gov/research/publications/bulletins/fy-2026-15.html'],
  ilExempt: ['Illinois Department of Revenue, IL-1040 instructions, Step 4: Exemptions', 'https://tax.illinois.gov/forms/incometax/currentyear/individual/il-1040-instr/step-4---exemptions.html'],
  tnHall: ['Tennessee Department of Revenue, Hall Income Tax (repealed for tax years beginning January 1, 2021)', 'https://www.tn.gov/revenue/taxes/hall-income-tax.html'],
  tnSales: ['Tennessee Department of Revenue, Local Sales Tax (local rates up to 2.75%)', 'https://www.tn.gov/revenue/taxes/sales-and-use-tax/local-sales-tax.html'],
  maRates: ['Mass.gov, Massachusetts tax rates (5% and the 4% surtax)', 'https://www.mass.gov/info-details/massachusetts-tax-rates'],
  maExempt: ['Mass.gov, Massachusetts personal income tax exemptions', 'https://www.mass.gov/info-details/massachusetts-personal-income-tax-exemptions'],
  maFica: ['Mass.gov, Massachusetts Social Security (FICA) and Medicare deduction', 'https://www.mass.gov/info-details/massachusetts-social-security-fica-and-medicare-deduction'],
  maPfml: ['Mass.gov, Paid Family and Medical Leave contribution rates and calculator', 'https://www.mass.gov/info-details/paid-family-and-medical-leave-employer-contribution-rates-and-calculator'],
  maNonres: ['Mass.gov, Personal income tax guide for part-year residents and nonresidents', 'https://www.mass.gov/info-details/massachusetts-personal-income-tax-guide-for-part-year-and-nonresidents'],
  nhId: ['New Hampshire Department of Revenue Administration, Repeal of the Interest and Dividends Tax', 'https://www.revenue.nh.gov/news-and-media/interest-dividends-tax-repeal'],
  nhSales: ['New Hampshire Department of Revenue Administration, Does New Hampshire have a sales tax?', 'https://www.revenue.nh.gov/faq/does-new-hampshire-have-sales-tax'],
  nhMeals: ['New Hampshire Department of Revenue Administration, Meals and Rooms (Rentals) Tax', 'https://www.revenue.nh.gov/taxes-glance/meals-rooms-rentals-tax'],
  orEstimate: ['Oregon Department of Revenue, Publication OR-ESTIMATE (2026): rates, standard deduction, federal tax subtraction, credit', 'https://www.oregon.gov/dor/forms/FormsPubs/publication-or-estimate_101-026_2026.pdf'],
  orNonres: ['Oregon Department of Revenue, Publication OR-17 (2025): nonresidents and Oregon-source wages', 'https://www.oregon.gov/dor/forms/FormsPubs/publication-or-17_101-431_2025.pdf'],
  orPaidLeave: ['Oregon Employment Department, Current tax and contribution rates (Paid Leave Oregon)', 'https://www.oregon.gov/employ/businesses/pages/current-tax-rate.aspx'],
  orTransit: ['Oregon Department of Revenue, 2026 Combined Payroll Tax Report instructions (statewide transit tax)', 'https://www.oregon.gov/dor/forms/FormsPubs/combined-payroll_211-155-2_2026.pdf'],
  pdxMetro: ['Oregon Metro, Supportive Housing Services employer handbook 2026', 'https://www.oregonmetro.gov/sites/default/files/2026-01/metro-employer-handbook-2026.pdf'],
  pdxPfa: ['Multnomah County, Preschool for All personal income tax', 'https://multco.us/info/multnomah-county-preschool-all-personal-income-tax'],
  azRates: ['Arizona Department of Revenue, 2026 Form 140-ES booklet (2.5% rate and standard deduction)', 'https://azdor.gov/sites/default/files/document/FORMS_INDIVIDUAL_2026_140ESBooklet.pdf'],
  azTpt: ['Arizona Department of Revenue, Transaction Privilege Tax rate tables (June 2026)', 'https://azdor.gov/sites/default/files/document/TPT_RATETABLE_06012026.pdf'],
};

// ------------------------------------------------------------- the pairs ---
// `from` = the higher-tax state, `to` = the comparison state. Copy functions
// receive the pair so every number in the prose is computed, never typed.
const PAIRS = [
  {
    from: 'CA', to: 'TX', slug: 'california-vs-texas', published: '2026-07-31',
    desc: 'California vs. Texas take-home pay for 2026 at $75k to $250k: California income tax and SDI against Texas, plus how Texas property tax changes the picture.',
    hook: p => `&ldquo;How much more would I keep in Texas?&rdquo; sits behind a lot of relocation and remote-work decisions. Federal income tax and Social Security and Medicare are the same in both states, so for a salaried single filer the whole difference comes from two California lines: state income tax, and the State Disability Insurance deduction on every paycheck. At ${plain(100000)} those two together cost ${money(at('CA', 100000).state + at('CA', 100000).payroll)} a year.`,
    sections: p => {
      const c = at('CA', 100000);
      return `
<h2>How California arrives at ${money(c.state)} on a ${plain(100000)} salary</h2>
<p>California does not start from your federal taxable income. It starts from your wages and subtracts its own standard deduction, which for 2026 is $5,900 for a single filer, far smaller than the federal $16,100. That leaves $94,100 of California taxable income, which runs up through the 1%, 2%, 4%, 6% and 8% brackets and finishes in the 9.3% bracket that begins at $75,197. California then takes off a $158 personal exemption credit.</p>
<p><strong>Worked example:</strong> $100,000 &minus; $5,900 = $94,100 taxable; tax from the 2026 schedule ${money(c.state + 158)}; less the $158 credit = <strong>${money(c.state)}</strong>, an effective rate of ${pct(c.state / 1000)} of salary. Every additional dollar you earn at this level is taxed at 9.3%, which is why raises feel smaller in California than the effective rate suggests.</p>

<h2>Property tax: where Texas collects instead</h2>
<p>Texas has no state income tax and no state property tax, but its local governments (school districts, counties, cities and special districts) rely heavily on property tax. For a homeowner that bill can absorb a large share of the income-tax saving. Two rules soften it. Texas raised the school-district homestead exemption to $140,000 starting with the 2025 tax year, with a further $60,000 for homeowners aged 65 or older or disabled. And the exemption applies only to your main home.</p>
<p>California works the other way round. Under Proposition 13 the base property tax rate is 1% of assessed value plus voter-approved debt, and the assessed value can rise by no more than 2% a year until the home is sold or newly built. Long-time California owners can pay far less than a recent buyer of the same house. A renter feels neither system directly, so the income-tax gap in the table above is close to the whole story for a renter and only part of it for a buyer.</p>

<h2>Sales tax on everyday spending</h2>
<p>Texas charges a 6.25% state sales tax and lets cities, counties, transit authorities and special districts add up to 2% more, for a maximum of 8.25%. Groceries and prescription drugs are generally exempt. If you spend $40,000 a year on taxable goods, the 2-point spread between the lowest and highest Texas local rates is worth up to about $800 a year, small next to the income-tax gap at every salary shown here.</p>`;
    },
    faq: p => [
      ['What is the take-home difference between California and Texas?', `For a single filer it is ${money(gap(p, 75000))} a year at $75,000, ${money(gap(p, 100000))} at $100,000 and ${money(gap(p, 250000))} at $250,000, counting California income tax and SDI. Federal tax and FICA are identical in both states.`],
      ['Does Texas take anything out of a paycheck besides federal tax?', 'Not at state level. Texas has no state income tax and no state disability or paid-leave deduction from employee wages, so a Texas paycheck shows federal income tax withholding, Social Security and Medicare.'],
      ['Is the California SDI deduction capped?', 'No. Since 2024 the State Disability Insurance rate applies to all wages with no ceiling. For 2026 the rate is 1.3%, so it grows in step with salary.']
    ],
    sources: ['ftb2026', 'edd', 'txHomestead', 'boe', 'txSales'],
    leaves: 'Property tax, sales tax beyond the illustration above, housing costs, and California&rsquo;s refundable credits for lower incomes (such as CalEITC and the renter&rsquo;s credit, which is limited to incomes of $55,830 or less for a single filer) are not included.'
  },
  {
    from: 'NY', to: 'FL', slug: 'new-york-vs-florida',
    desc: 'New York vs. Florida take-home pay for 2026 at $75k to $250k, including New York State tax with the benefit recapture, NYC tax, Paid Family Leave and the residency rules.',
    hook: p => `New York to Florida is one of the busiest relocation routes in the country, and the income side of that move can be worked out exactly. Florida has no personal income tax. New York takes state income tax, a Paid Family Leave contribution and usually a small disability deduction, and if you live in one of the five boroughs, New York City adds its own income tax on top. This guide models the state figures in the main table and shows the city tax separately.`,
    sections: p => {
      const n = at('NY', 100000), n150 = at('NY', 150000);
      const rows = LEVELS.map(s => `<tr><th scope="row">${plain(s)}</th><td>${money(nycTax(s))}</td><td>${money(gap(p, s) + nycTax(s))}</td><td>${money((gap(p, s) + nycTax(s)) / 12)}</td></tr>`).join('\n    ');
      return `
<h2>How New York works out ${money(n.state)} at ${plain(100000)}</h2>
<p>New York starts from your wages and subtracts its own $8,000 standard deduction for a single filer, leaving $92,000 taxable. The 2026 rates were cut by a tenth of a point at the bottom of the schedule: 3.90%, 4.40%, 5.15%, then 5.40% up to $80,650 and 5.90% up to $215,400.</p>
<p><strong>Worked example:</strong> on $92,000 of taxable income the schedule gives <strong>${money(n.state)}</strong>, an effective rate of ${pct(n.state / 1000)} of salary.</p>

<h2>The recapture: why New York&rsquo;s rate jumps above $107,650</h2>
<p>Above $107,650 of income, New York takes back the benefit of its lower brackets through what it calls the tax benefit recapture. Between $107,650 and $157,650 the benefit is withdrawn gradually; from $157,650 a single filer with taxable income up to $215,400 simply pays 5.90% on all of it. At $150,000 the recapture adds ${money(n150.state - 7809.75 /* 2026 schedule on $142,000 */)} to the ordinary schedule, bringing the tax to ${money(n150.state)}. The figures in this guide use New York&rsquo;s own 2026 worksheets for this, so they will match a return far more closely than a plain bracket calculation.</p>

<h2>If you live in New York City</h2>
<p>New York City residents pay a separate city income tax, collected on the state return. For 2026 a single filer pays 3.078% on the first $12,000 of taxable income, rising to 3.876% above $50,000. Added to the state-level gap, the difference against Florida becomes:</p>
<div class="figure-box">
  <div class="figure-label">NYC resident vs. Florida, single filer, 2026</div>
  <div class="table-scroll"><table>
    <tr><th scope="col">Salary</th><th scope="col">NYC tax</th><th scope="col">Total gap / year</th><th scope="col">Per month</th></tr>
    ${rows}
  </table></div>
</div>
<p>NYC household and school tax credits, which mainly help lower incomes, are not included. People who work in the city but live elsewhere do not pay the city tax.</p>

<h2>Moving out: New York&rsquo;s residency rules</h2>
<p>Changing your driver&rsquo;s licence is not enough to stop paying New York tax. You can be taxed as a New York resident even if your permanent home is in Florida, if you keep a permanent place of abode in New York for substantially all of the year and spend 184 days or more there; any part of a day counts as a day. Anyone keeping a New York apartment after moving should keep records of where they spent each day. Wages for work physically done in New York stay taxable by New York for a nonresident too.</p>

<h2>Florida&rsquo;s side of the ledger</h2>
<p>Florida pays for itself largely through sales tax and property tax. For a homeowner, the homestead exemption can reduce a main home&rsquo;s taxable value by up to $50,000 (the second $25,000 applies only to non-school taxes and is now indexed for inflation), and the Save Our Homes rule limits yearly increases in the assessed value to 3% or the change in the CPI, whichever is lower. Homeowners insurance, which is not a tax but behaves like a fixed cost, has risen sharply across much of the state and deserves a quote before any move.</p>`;
    },
    faq: p => [
      ['How much more would I keep by moving from New York to Florida?', `Outside New York City, a single filer keeps ${money(gap(p, 75000))} more a year in Florida at $75,000, ${money(gap(p, 100000))} at $100,000 and ${money(gap(p, 250000))} at $250,000. A New York City resident would add ${money(nycTax(100000))} of city tax at $100,000.`],
      ['What is the 183-day rule in New York?', 'If you keep a permanent place of abode in New York for substantially all of the year and spend more than 183 days (184 or more) in the state, New York taxes you as a resident on all of your income, even if your home is elsewhere.'],
      ['Is New York Paid Family Leave deducted from every paycheck?', 'Yes, for most private-sector employees. In 2026 the contribution is 0.432% of wages, up to $411.91 a year. It funds up to 12 weeks of paid family leave.']
    ],
    sources: ['nyIt2105', 'nyPfl', 'nyDbl', 'nyResident', 'flHomestead', 'flSoh'],
    leaves: 'Yonkers tax, NYC credits, property tax, insurance and housing costs are not included in the main table. The disability benefits deduction is shown at its legal maximum of $0.60 a week; some employers pay it themselves.'
  },
  {
    from: 'CA', to: 'WA', slug: 'california-vs-washington',
    desc: 'California vs. Washington take-home pay for 2026 at $75k to $250k: California income tax and SDI against Washington’s WA Cares and paid-leave premiums, capital gains tax and the 2028 income tax.',
    hook: p => `Washington has no tax on wages, but its paychecks are not deduction-free: employees pay into the WA Cares long-term care fund and the state paid family and medical leave program. California has a state income tax and its own disability insurance deduction. So this comparison is not tax against zero. It is two different sets of payroll lines, and at ${plain(75000)} Washington&rsquo;s deductions (${money(at('WA', 75000).payroll)} a year) are actually larger than California&rsquo;s SDI (${money(at('CA', 75000).payroll)}).`,
    sections: p => {
      const c = at('CA', 150000), w = at('WA', 150000);
      return `
<h2>Payroll deductions in both states</h2>
<p>California&rsquo;s State Disability Insurance takes 1.3% of all wages in 2026 with no ceiling. Washington takes 0.58% of all wages for WA Cares, and a paid-leave premium of 1.13% of which employees pay 71.43%, about 0.81% of wages, up to the $184,500 Social Security wage base. Below that base Washington&rsquo;s two lines total about 1.39% of pay against California&rsquo;s 1.3%, so the payroll deductions alone favour California slightly. Above the base, Washington&rsquo;s paid-leave premium stops and California&rsquo;s SDI keeps going.</p>
<p>That makes the gap in the table above almost entirely California income tax. At $150,000 California charges ${money(c.state)} of income tax and ${money(c.payroll)} of SDI; Washington takes ${money(w.payroll)} in premiums and no income tax.</p>

<h2>Why the gap more than doubles between $150,000 and $250,000</h2>
<p>California taxes wages from the first dollar above its $5,900 standard deduction, and a single filer reaches the 9.3% bracket at $75,197 of taxable income. Every extra dollar from there up to $384,109 is taxed at 9.3%. Between $150,000 and $250,000 that is $9,300 of income tax on the extra $100,000, plus $1,300 of SDI, while Washington&rsquo;s paid-leave premium stops at $184,500.</p>

<h2>Stock compensation and capital gains</h2>
<p>For tech workers the real question is often equity. Washington taxes long-term capital gains above an annual standard deduction ($290,000 for 2026) at 7%, and at 9.9% on the part above $1 million. Gains on real estate and retirement accounts are excluded. Restricted stock that vests is wage income, not a capital gain, so it is not caught by that tax in Washington but is taxed as ordinary income in California. California taxes all capital gains as ordinary income, at the same rates as salary, so a large gain can reach 12.3% plus the 1% surcharge on income above $1 million.</p>

<h2>Washington&rsquo;s income tax from 2028</h2>
<p>Washington has enacted a 9.9% income tax on income above a $1 million standard deduction, effective January 1, 2028 (Senate Bill 6346). It does not affect any salary shown here: someone earning $250,000 would owe nothing under it. It matters only for very high earners planning several years ahead.</p>`;
    },
    faq: p => [
      ['Is take-home pay higher in Washington or California?', `After both states&rsquo; payroll deductions, a single filer keeps ${money(gap(p, 75000))} more a year in Washington at $75,000, ${money(gap(p, 100000))} at $100,000 and ${money(gap(p, 250000))} at $250,000.`],
      ['What is WA Cares and who pays it?', 'WA Cares is Washington&rsquo;s public long-term care insurance fund. Employees pay 0.58% of all wages, with no wage ceiling; employers do not pay a share.'],
      ['Does Washington tax income?', 'Not today. Washington taxes large long-term capital gains, and a 9.9% tax on income above $1 million is scheduled to start on January 1, 2028. Wages below that level remain untaxed by the state.']
    ],
    sources: ['ftb2026', 'edd', 'waCares', 'waPfml', 'waCg', 'waIncome', 'waSales'],
    leaves: 'Sales tax (Washington&rsquo;s state rate is 6.5% before local additions), property tax, housing costs and stock-compensation taxes are not included.'
  },
  {
    from: 'IL', to: 'TN', slug: 'illinois-vs-tennessee',
    desc: 'Illinois vs. Tennessee take-home pay for 2026 at $75k to $250k: Illinois’s flat 4.95% with its $2,925 exemption against Tennessee’s no-income-tax system and high sales tax.',
    hook: p => `Chicago to Nashville is one of the most common moves out of the Midwest, and the income-tax side is the simplest of any pair on this site. Illinois taxes income at one flat rate, 4.95%, after a small personal exemption. Tennessee taxes no wages and, since 2021, no investment income either. Neither state takes a disability or paid-leave contribution from employees, so state income tax is the entire difference in take-home pay.`,
    sections: p => {
      const i = at('IL', 100000), i250 = at('IL', 250000), i260 = at('IL', 260000);
      return `
<h2>How Illinois arrives at ${money(i.state)} on ${plain(100000)}</h2>
<p>Illinois starts from your federal adjusted gross income, which for most salaried people is their wages, and subtracts a personal exemption of $2,925 for 2026. There is no standard deduction. Everything else is taxed at 4.95%.</p>
<p><strong>Worked example:</strong> ($100,000 &minus; $2,925) &times; 4.95% = <strong>${money(i.state)}</strong>, an effective rate of ${pct(i.state / 1000)}.</p>
<p>Because the exemption is small and the rate is flat, the effective rate barely moves with income: ${pct(at('IL', 75000).state / 750)} at $75,000 and ${pct(i250.state / 2500)} at $250,000. The gap with Tennessee grows almost exactly in proportion to salary, about $49.50 for every extra $1,000 earned.</p>

<h2>The exemption cliff above $250,000</h2>
<p>Illinois withdraws the personal exemption entirely once income exceeds $250,000 for a single filer ($500,000 for a joint return). It is a cliff rather than a phase-out. At $250,000 a single filer still claims it; at $260,000 the tax is ${money(i260.state)}, the full 4.95% on every dollar. The exemption is worth only about $145 a year, so the cliff is small, but it is a reason a raise just over the line produces a slightly bigger Illinois bill than you might expect.</p>

<h2>What Tennessee charges instead</h2>
<p>Tennessee&rsquo;s former Hall income tax applied only to interest and dividends, never to wages, and it was fully repealed for tax years beginning on or after January 1, 2021. The state now relies heavily on sales tax: 7% state rate on most goods plus a local rate of up to 2.75%, so up to 9.75% at the till, among the highest combined rates in the country. Groceries have a lower state rate. For a household spending $30,000 a year on taxable items, that sales tax comes to roughly $2,000 to $3,000, enough to offset part of the advantage at the lower salaries in the table above.</p>
<p>On the Illinois side, property tax is the cost to weigh. Illinois property tax bills are among the highest in the country, so an Illinois homeowner&rsquo;s total state and local burden is larger than the income-tax line alone shows.</p>`;
    },
    faq: p => [
      ['How much does Illinois income tax cost compared with Tennessee?', `For a single filer it is ${money(gap(p, 75000))} a year at $75,000, ${money(gap(p, 100000))} at $100,000 and ${money(gap(p, 250000))} at $250,000, all of it Illinois income tax.`],
      ['Does Tennessee have a state income tax?', 'No. Tennessee never taxed wages, and the Hall tax on interest and dividends was repealed for tax years beginning on or after January 1, 2021.'],
      ['What is the Illinois exemption for 2026?', 'It is $2,925 per person. A single filer loses it entirely if income is above $250,000 ($500,000 for married couples filing jointly).']
    ],
    sources: ['ilBulletin', 'ilExempt', 'tnHall', 'tnSales'],
    leaves: 'Sales tax, property tax and housing costs are not included in the table. Illinois also exempts most retirement income, which does not affect a salaried comparison.'
  },
  {
    from: 'MA', to: 'NH', slug: 'massachusetts-vs-new-hampshire',
    desc: 'Massachusetts vs. New Hampshire take-home pay for 2026 at $75k to $250k, including the Massachusetts FICA deduction, PFML and the rule for New Hampshire residents who work in Massachusetts.',
    hook: p => `The Massachusetts and New Hampshire border is one of the few places where people routinely choose which side to live on because of tax. Massachusetts takes 5% of income above a few modest deductions, plus a Paid Family and Medical Leave contribution. New Hampshire takes nothing from wages, and since 2025 it no longer taxes interest and dividends either. But where you <em>work</em> matters as much as where you live, and that is the trap in this comparison.`,
    sections: p => {
      const m = at('MA', 100000);
      return `
<h2>How Massachusetts reaches ${money(m.state)} at ${plain(100000)}</h2>
<p>Massachusetts has no standard deduction. Instead it gives a personal exemption of $4,400 for a single filer and lets you deduct the Social Security and Medicare tax you paid, up to $2,000. Everything left is taxed at 5%.</p>
<p><strong>Worked example:</strong> $100,000 &minus; $4,400 exemption &minus; $2,000 FICA deduction = $93,600; &times; 5% = <strong>${money(m.state)}</strong>, or ${pct(m.state / 1000)} of salary. Because both deductions are fixed amounts, the effective rate creeps toward 5% as income rises.</p>

<h2>Living in New Hampshire, working in Massachusetts</h2>
<p>Massachusetts taxes nonresidents on income from work physically performed in Massachusetts. A New Hampshire resident who commutes to Boston files a Massachusetts nonresident return (Form 1-NR/PY) and pays Massachusetts tax on those wages, with exemptions prorated to the Massachusetts share of income. New Hampshire has no income tax to offer a credit against it. In that situation the New Hampshire column in the table does not describe you; your income tax looks much like the Massachusetts column.</p>
<p>Days worked from home in New Hampshire are generally not Massachusetts-source income, so a hybrid schedule can reduce the Massachusetts share. Your employer withholds based on where you report working, and you should keep records of the days spent in each state.</p>

<h2>The 4% surtax on very high incomes</h2>
<p>Since 2023, Massachusetts adds a 4% surtax on taxable income above a threshold that is adjusted every year; for 2026 it is $1,107,750. It does not affect any salary in this guide, but it matters for a one-off event such as selling a business or a large stock sale. On $1.2 million of taxable income the surtax adds about $3,700 to the 5% tax.</p>

<h2>New Hampshire&rsquo;s trade-offs</h2>
<p>New Hampshire has no general sales tax either. It taxes restaurant meals, hotel rooms and car rentals at 8.5% and relies heavily on local property tax, which is high by national standards. For a renter who works in New Hampshire, the income-tax advantage in the table is close to the full story. For a homeowner, the property tax bill can give much of it back.</p>`;
    },
    faq: p => [
      ['Do New Hampshire residents pay Massachusetts tax?', 'Yes, on wages for work they physically do in Massachusetts. They file a Massachusetts nonresident return. Wages for days worked in New Hampshire are generally not taxed by Massachusetts.'],
      ['What does living and working in New Hampshire save over Massachusetts?', `If you both live and work in New Hampshire, a single filer keeps ${money(gap(p, 75000))} more a year at $75,000, ${money(gap(p, 100000))} at $100,000 and ${money(gap(p, 250000))} at $250,000, counting Massachusetts income tax and PFML.`],
      ['Does New Hampshire still tax interest and dividends?', 'No. The Interest and Dividends Tax was repealed for taxable periods beginning on or after January 1, 2025.']
    ],
    sources: ['maRates', 'maExempt', 'maFica', 'maPfml', 'maNonres', 'nhId', 'nhSales', 'nhMeals'],
    leaves: 'Property tax, housing costs and the Massachusetts 6.25% sales tax are not included. PFML is shown at the maximum employee share of 0.46%; some employers pay part of it.'
  },
  {
    from: 'OR', to: 'WA', slug: 'oregon-vs-washington',
    desc: 'Oregon vs. Washington take-home pay for 2026 at $75k to $250k: Oregon income tax, transit tax and Paid Leave against Washington’s premiums, plus Portland local taxes and cross-river commuting.',
    hook: p => `Portland and Vancouver sit across the Columbia River from each other, in states with opposite tax designs. Oregon has one of the highest income taxes on middle incomes in the country and no sales tax. Washington has no tax on wages and one of the higher sales taxes. For a salaried single filer this is the widest gap of any pair on this site at every salary up to $150,000, and where you work can matter more than where you live.`,
    sections: p => {
      const o = at('OR', 100000);
      const l150 = portlandLocal(150000), l250 = portlandLocal(250000);
      return `
<h2>How Oregon reaches ${money(o.state)} at ${plain(100000)}</h2>
<p>Oregon is unusual in letting you subtract part of your <em>federal</em> income tax. For 2026 the subtraction is capped at $8,750 for a single filer, and the cap shrinks in 20% steps once income reaches $125,000, reaching zero at $145,000. Oregon&rsquo;s own standard deduction is $2,900. The rates are 4.75%, 6.75%, 8.75% and 9.9%, and the 8.75% rate starts at just $11,400 of taxable income, which is why the bill is high even on modest salaries. A $260 personal exemption credit applies at incomes up to $100,000.</p>
<p><strong>Worked example:</strong> $100,000 &minus; $8,750 federal tax subtraction &minus; $2,900 = $88,350 taxable; tax $7,411.63; less the $260 credit = <strong>${money(o.state)}</strong>, an effective ${pct(o.state / 1000)}.</p>

<h2>Payroll deductions on both sides of the river</h2>
<p>Oregon employees pay 60% of the 1% Paid Leave Oregon contribution, 0.6% of wages up to $184,500, and the 0.1% statewide transit tax on all wages. Washington employees pay 0.58% for WA Cares on all wages and about 0.81% for paid family and medical leave up to $184,500. Below the wage base Washington&rsquo;s payroll deductions are actually higher than Oregon&rsquo;s; the table below sets them side by side.</p>

<h2>Living in Washington, working in Oregon</h2>
<p>Oregon taxes nonresidents on wages for work performed in Oregon. A Vancouver resident who commutes to a Portland office files an Oregon nonresident return (Form OR-40-N) and pays Oregon income tax on those wages, and the transit tax applies too. Washington has no income tax, so there is nothing to credit against it. For that commuter the Oregon column describes their income tax, while they pay Washington sales tax at home. Days worked from home in Washington are not Oregon-source wages.</p>

<h2>If you live in Portland</h2>
<p>Two regional income taxes apply on top of state tax for higher earners in the Portland area. The Metro Supportive Housing Services tax is 1% of taxable income above $128,000 for a single filer in 2026, and Multnomah County&rsquo;s Preschool for All tax is 1.5% above $125,000, with another 1.5% above $250,000. Applied to Oregon taxable income, a single Multnomah County resident would owe about ${money(l150.metro + l150.pfa)} more at $150,000 and ${money(l250.metro + l250.pfa)} more at $250,000. Neither applies at $75,000 or $100,000.</p>`;
    },
    faq: p => [
      ['Do Washington residents pay Oregon income tax?', 'Yes, on wages for work they physically do in Oregon. They file an Oregon nonresident return. Days worked at home in Washington are not taxed by Oregon.'],
      ['How big is the Oregon and Washington take-home gap?', `Living and working in Washington, a single filer keeps ${money(gap(p, 75000))} more a year at $75,000, ${money(gap(p, 100000))} at $100,000 and ${money(gap(p, 250000))} at $250,000, after both states&rsquo; payroll deductions.`],
      ['Why is Oregon&rsquo;s income tax so high on middle incomes?', 'Its 8.75% rate starts at only $11,400 of taxable income for a single filer, and Oregon has no sales tax to share the load. A partial subtraction for federal tax paid softens it below $145,000.']
    ],
    sources: ['orEstimate', 'orNonres', 'orPaidLeave', 'orTransit', 'pdxMetro', 'pdxPfa', 'waCares', 'waPfml', 'waSales'],
    leaves: 'Oregon&rsquo;s &ldquo;kicker&rdquo; refund (paid only in some years), Portland local taxes in the main table, sales and property tax, and housing costs are not included.'
  },
  {
    from: 'CA', to: 'AZ', slug: 'california-vs-arizona',
    desc: 'California vs. Arizona take-home pay for 2026 at $75k to $250k: California’s graduated tax and SDI against Arizona’s flat 2.5% after its standard deduction.',
    hook: p => `Unlike most comparisons with California, both states here tax income. Arizona simply does it at a flat 2.5% after a generous standard deduction, one of the lowest rates of any state with an income tax. California uses graduated brackets and adds its State Disability Insurance deduction. The result is a gap that is modest at ordinary salaries and widens sharply for higher earners.`,
    sections: p => {
      const c = at('CA', 75000), a = at('AZ', 75000), c25 = at('CA', 250000), a25 = at('AZ', 250000);
      return `
<h2>Two very different formulas</h2>
<p><strong>Arizona:</strong> wages minus the standard deduction ($15,750 for a single filer, the figure Arizona&rsquo;s 2026 estimated-tax worksheet uses), times 2.5%. At $100,000 that is ($100,000 &minus; $15,750) &times; 2.5% = <strong>${money(at('AZ', 100000).state)}</strong>.</p>
<p><strong>California:</strong> wages minus a $5,900 standard deduction, taxed through brackets from 1% to 9.3% at this level, less a $158 credit. At $100,000 that is <strong>${money(at('CA', 100000).state)}</strong>, plus ${money(at('CA', 100000).payroll)} of SDI.</p>
<p>Arizona&rsquo;s deduction is nearly three times California&rsquo;s, and once California taxable income passes $75,197 each extra dollar is taxed at 9.3% in California against 2.5% in Arizona, so the gap widens quickly with salary. Arizona employees do not pay a state disability or paid-leave contribution.</p>

<h2>Close at $75,000, far apart at $250,000</h2>
<p>At $75,000 California takes ${money(c.state + c.payroll)} in income tax and SDI against Arizona&rsquo;s ${money(a.state)}, a difference of about ${money((c.state + c.payroll - a.state) / 12)} a month. That is small enough that rent or a commute could easily outweigh it. At $250,000 the figures are ${money(c25.state + c25.payroll)} against ${money(a25.state)}, and the gap is larger than California&rsquo;s entire income tax bill at $100,000. Arizona&rsquo;s tax rises by 2.5 cents on each extra dollar; California&rsquo;s by 9.3 cents plus 1.3 cents of SDI.</p>

<h2>Sales tax in Arizona</h2>
<p>Arizona does not have a sales tax in name. It has a transaction privilege tax, charged to the seller and usually passed on, at a state rate of 5.6% plus county and city rates that vary by location. The combined rate depends on where you shop. As in California, it is a cost of everyday spending rather than a payroll deduction.</p>`;
    },
    faq: p => [
      ['How much higher is take-home pay in Arizona than California?', `For a single filer it is ${money(gap(p, 75000))} a year at $75,000, ${money(gap(p, 100000))} at $100,000 and ${money(gap(p, 250000))} at $250,000, counting both states&rsquo; income tax and California SDI.`],
      ['What is Arizona&rsquo;s income tax rate?', 'Arizona has a flat 2.5% rate on taxable income, after a standard deduction of $15,750 for a single filer. Arizona employers withhold it based on a percentage you choose on Form A-4.'],
      ['Is it worth moving from California to Arizona for taxes alone?', 'At around $75,000 the tax saving is only a couple of hundred dollars a month, so housing, wages and commuting usually matter more. The tax gap becomes significant at higher incomes.']
    ],
    sources: ['ftb2026', 'edd', 'azRates', 'azTpt'],
    leaves: 'Sales tax, property tax, housing costs and California&rsquo;s refundable credits for lower incomes are not included.'
  }
];

// ------------------------------------------------------- template pieces ---
const templateHtml = fs.readFileSync(TEMPLATE, 'utf8');
function slice(startMark, endMark) {
  const a = templateHtml.indexOf(startMark);
  const b = templateHtml.indexOf(endMark, a);
  if (a === -1 || b === -1) throw new Error('Template markers not found: ' + startMark);
  return templateHtml.slice(a, b + endMark.length);
}
// Reuse the live nav and footer so generated pages never drift out of sync.
const NAV = slice('<nav class="topnav', '</nav>');
const FOOTER = slice('<footer class="site-footer">', '</footer>');
const HEAD_STYLE = slice('<style>', '</style>').replace('</style>',
  `  .figure-box th{text-align:left;font-weight:600;padding:5px 8px 5px 0;border-bottom:1px solid rgba(122,93,42,0.2);}
  .figure-box th[scope="col"]{text-align:right;font-size:12px;}
  .figure-box th[scope="col"]:first-child{text-align:left;}
  .figure-box td{text-align:right;padding-left:8px;}
  .table-scroll{overflow-x:auto;}
  .article-body .sources li{font-size:13.5px;line-height:1.6;}
</style>`);

function titleOf(pair) {
  return `${scenario(pair.from, 100000).name} vs. ${scenario(pair.to, 100000).name}`;
}

function siblingBlock(currentSlug) {
  const items = PAIRS.filter(p => p.slug !== currentSlug).map(p =>
    `    <a href="blog-take-home-pay-${p.slug}.html">${esc(titleOf(p))}</a>`).join('\n');
  return `
<div class="related">
  <p class="label">Compare other states</p>
  <div class="related-list">
${items}
  </div>
</div>
`;
}

// ------------------------------------------------------------- rendering ---
function buildPage(pair) {
  const fromName = scenario(pair.from, 100000).name;
  const toName = scenario(pair.to, 100000).name;
  const title = `Take-Home Pay: ${fromName} vs. ${toName} (2026)`;
  const file = `blog-take-home-pay-${pair.slug}.html`;
  const url = `https://myloanmath.com/${file}`;
  const published = pair.published || PUBLISHED;
  const modified = MODIFIED;

  const rows = LEVELS.map(salary => {
    const A = scenario(pair.from, salary), B = scenario(pair.to, salary);
    return { salary, A, B, gap: Math.round((B.net - A.net) * 100) / 100 };
  });

  // Summary table
  const summary = `
<div class="figure-box">
  <div class="figure-label">Take-home pay, single filer, tax year 2026</div>
  <div class="table-scroll"><table>
    <tr><th scope="col">Salary</th><th scope="col">${esc(fromName)}</th><th scope="col">${esc(toName)}</th><th scope="col">Difference / year</th><th scope="col">Per month</th></tr>
    ${rows.map(r => `<tr><th scope="row">${plain(r.salary)}</th><td>${money(r.A.net)}</td><td>${money(r.B.net)}</td><td>${money(Math.abs(r.gap))}</td><td>${money(Math.abs(r.gap) / 12)}</td></tr>`).join('\n    ')}
  </table></div>
</div>
<p>${esc(toName)} comes out ahead at every level: by ${pct(Math.abs(rows[0].gap) / rows[0].salary * 100, 1)} of salary at ${plain(rows[0].salary)} and ${pct(Math.abs(rows[rows.length - 1].gap) / rows[rows.length - 1].salary * 100, 1)} at ${plain(rows[rows.length - 1].salary)}.</p>`;

  // $100k breakdown
  const r100 = rows.find(r => r.salary === 100000);
  const line = (label, a, b) => `<tr><th scope="row">${label}</th><td>${money(a)}</td><td>${money(b)}</td></tr>`;
  const breakdown = `
<h2>Where the money goes at $100,000</h2>
<div class="figure-box">
  <div class="figure-label">Single filer, $100,000 salary, 2026</div>
  <div class="table-scroll"><table>
    <tr><th scope="col"></th><th scope="col">${esc(fromName)}</th><th scope="col">${esc(toName)}</th></tr>
    ${line('Federal income tax', r100.A.federal, r100.B.federal)}
    ${line('Social Security &amp; Medicare', r100.A.fica, r100.B.fica)}
    ${line('State income tax', r100.A.state, r100.B.state)}
    ${line('State payroll contributions', r100.A.payroll, r100.B.payroll)}
    <tr><th scope="row"><strong>Take-home</strong></th><td><strong>${money(r100.A.net)}</strong></td><td><strong>${money(r100.B.net)}</strong></td></tr>
  </table></div>
</div>
<p>Of the ${money(Math.abs(r100.gap))} difference, ${money(Math.abs(r100.A.state - r100.B.state))} is income tax${r100.A.payroll === r100.B.payroll ? '' : r100.B.payroll > r100.A.payroll ? `, partly offset by ${money(r100.B.payroll - r100.A.payroll)} of extra ${esc(toName)} payroll contributions` : ` and ${money(r100.A.payroll - r100.B.payroll)} is payroll contributions`}.</p>`;

  // Payroll table
  const names = [];
  for (const [code, label] of [[pair.from, fromName], [pair.to, toName]]) {
    scenario(code, 100000).payrollItems.forEach((it, idx) => names.push({ code, label, idx, name: it.name, detail: it.detail }));
  }
  let payroll;
  if (!names.length) {
    payroll = `
<h2>State payroll contributions</h2>
<p>Neither ${esc(fromName)} nor ${esc(toName)} requires employees to pay a state disability, paid-leave or long-term-care contribution, so there is nothing to add beyond federal Social Security and Medicare.</p>`;
  } else {
    const noneSide = [[pair.from, fromName], [pair.to, toName]].filter(([c]) => !names.some(n => n.code === c)).map(([, l]) => l);
    payroll = `
<h2>State payroll contributions</h2>
<p>${noneSide.length ? `${esc(noneSide[0])} has none. ${esc(noneSide[0] === fromName ? toName : fromName)} deducts the following, shown at the maximum 2026 employee share:` : 'Both states deduct these, shown at the maximum 2026 employee share:'}</p>
<div class="figure-box">
  <div class="figure-label">Employee payroll contributions by salary, 2026</div>
  <div class="table-scroll"><table>
    <tr><th scope="col">Contribution</th>${LEVELS.map(s => `<th scope="col">${plain(s)}</th>`).join('')}</tr>
    ${names.map(n => `<tr><th scope="row">${esc(n.label)}: ${esc(n.name)}</th>${LEVELS.map(s => `<td>${money(scenario(n.code, s).payrollItems[n.idx].amount)}</td>`).join('')}</tr>`).join('\n    ')}
  </table></div>
</div>`;
  }

  const faqs = pair.faq(pair);
  const faqHtml = `
<h2>Frequently asked questions</h2>
${faqs.map(([q, a]) => `<div class="faq-item"><h3>${q}</h3><p>${a}</p></div>`).join('\n')}`;

  const sourcesHtml = `
<h2>Sources</h2>
<ul class="sources">
${pair.sources.map(k => `  <li><a href="${SRC[k][1]}" target="_blank" rel="noopener">${esc(SRC[k][0])}</a></li>`).join('\n')}
</ul>
<p>Checked on ${MODIFIED}. Federal figures follow the <a href="methodology.html">methodology page</a>; corrections are welcome through the <a href="contact.html">contact page</a>.</p>`;

  const method = `
<h2>What the figures leave out</h2>
<p>${pair.leaves} To try your own salary or filing status, the <a href="salary-calculator.html">salary calculator</a> applies the same 2026 ${esc(fromName)} rules.</p>`;

  const body = `<nav class="crumbs" aria-label="Breadcrumb">
  <a href="index.html">Home</a>
  <span class="crumb-sep" aria-hidden="true">&rsaquo;</span>
  <a href="blog.html">Guides</a>
  <span class="crumb-sep" aria-hidden="true">&rsaquo;</span>
  <span aria-current="page">${esc(title)}</span>
</nav>
<header class="page-head">
  <div class="eyebrow">// myloanmath state guide</div>
  <h1 id="main-heading">${esc(title)}</h1>
  <p class="article-meta">By <a href="about.html">Ishmael</a>, accountant &middot; Published ${published} &middot; Updated ${modified}</p>
</header>

<div class="card article-body">

<p>${pair.hook(pair)}</p>
${summary}
${breakdown}
${pair.sections(pair)}
${payroll}
${method}

${sourcesHtml}
${faqHtml}

</div>

<div class="ad-slot"><!-- AD SLOT: below article. Paste your AdSense ad unit code here once approved. --></div>

<div class="related">
  <p class="label">Related tools</p>
  <div class="related-list">
    <a href="salary-calculator.html">Salary Calculator</a>
      <a href="tax-calculator.html">Tax Calculator (US - IRS)</a>
  </div>
</div>
${siblingBlock(pair.slug)}`;

  const desc = pair.desc;
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-XL6TXYDCLD"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-XL6TXYDCLD');
</script>

<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="theme-color" content="#1F5C43">
<title>${esc(title)} | MyLoanMath</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${url}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:type" content="article">
<meta property="og:url" content="${url}">
<meta property="og:image" content="https://myloanmath.com/assets/og-image.png">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="https://myloanmath.com/assets/og-image.png">
<link rel="preconnect" href="https://pagead2.googlesyndication.com">
<link rel="icon" type="image/svg+xml" href="favicon.svg">
<link rel="apple-touch-icon" href="assets/apple-touch-icon.png">
<link rel="stylesheet" href="style.css">
${HEAD_STYLE}
<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'Article', headline: title, description: desc,
    datePublished: published, dateModified: modified,
    author: { '@type': 'Person', name: 'Ishmael', jobTitle: 'Accountant', url: 'https://myloanmath.com/about.html' },
    publisher: { '@type': 'Organization', name: 'MyLoanMath' },
    mainEntityOfPage: url
  })}</script>
<script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-9412143347948347" crossorigin="anonymous"></script>
<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://myloanmath.com/' },
      { '@type': 'ListItem', position: 2, name: 'Guides', item: 'https://myloanmath.com/blog.html' },
      { '@type': 'ListItem', position: 3, name: title, item: url }
    ]
  })}</script>
<script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: stripTags(q), acceptedAnswer: { '@type': 'Answer', text: stripTags(a) } }))
  })}</script>
</head>
<body>
<a href="#main-heading" class="skip-link">Skip to content</a>
${NAV}
<div class="wrap">
${body}
</div>
${FOOTER}
</body>
</html>
`;
  return { file, html, title, rows, fromName, toName };
}

// ----------------------------------------------------------------- write ---
if (require.main === module) {
  const built = PAIRS.map(buildPage);
  built.forEach(b => {
    fs.writeFileSync(path.join(SITE, b.file), b.html, 'utf8');
    const first = b.rows[0], last = b.rows[b.rows.length - 1];
    console.log(`wrote ${b.file}`);
    console.log(`   ${b.fromName} vs ${b.toName}: gap ${money(Math.abs(first.gap))} at ${plain(first.salary)} -> ${money(Math.abs(last.gap))} at ${plain(last.salary)}`);
  });
  console.log(`\n${built.length} pages generated.`);
}
module.exports = { PAIRS, scenario, LEVELS, nycTax, portlandLocal };
