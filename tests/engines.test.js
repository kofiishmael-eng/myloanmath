// Accuracy tests for calculator engines that had no automated coverage.
// Every expected value comes from an independent reference: a closed-form
// formula written out here (not copied from finance.js), a month-by-month
// simulation written separately, or a widely published benchmark figure.
// Run: node --test tests/
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../finance.js');

const near = (actual, expected, tol, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || ''} expected ${expected} ±${tol}, got ${actual}`);

// ---- independent references ------------------------------------------------
// Standard annuity payment: P·i / (1 − (1+i)^−n)
const pmt = (P, annualPct, n) => { const i = annualPct / 1200; return i === 0 ? P / n : P * i / (1 - Math.pow(1 + i, -n)); };
// Future value of a lump sum plus end-of-month deposits, monthly compounding
const fv = (PV, monthly, annualPct, n) => { const i = annualPct / 1200; return i === 0 ? PV + monthly * n : PV * Math.pow(1 + i, n) + monthly * (Math.pow(1 + i, n) - 1) / i; };
// Month-by-month payoff with a fixed payment (and optional extra), last payment partial
function payoff(P, annualPct, payment, extra = 0) {
  const i = annualPct / 1200; let bal = P, months = 0, interest = 0;
  while (bal > 0.005 && months < 2000) { const int = bal * i; interest += int; bal = bal + int - (payment + extra); months++; }
  return { months, interest };
}

// ---- mortgage ---------------------------------------------------------------
test('mortgage P&I matches the published benchmark: $200,000 at 6% for 30 years = $1,199.10', () => {
  const r = F.calculateMortgage({ homePrice: 250000, downPayment: 50000, annualRatePercent: 6, termYears: 30, propertyTaxAnnualPercent: 1.2, homeInsuranceAnnual: 1200 });
  assert.equal(r.loanPrincipal, 200000);
  near(r.principalAndInterest, 1199.10, 0.01);
  near(r.propertyTaxMonthly, 250, 0.01, 'tax 1.2% of 250k / 12');
  near(r.insuranceMonthly, 100, 0.01);
  assert.equal(r.pmiMonthly, 0, 'no PMI at 20% down');
  near(r.totalMonthly, 1549.10, 0.02);
  near(r.totalInterestOverLoan, 1199.10 * 360 - 200000, 3, 'total interest ≈ 360 payments − principal');
});

test('mortgage adds PMI below 20% down: 0.5% of a $270,000 loan = $112.50/month', () => {
  const r = F.calculateMortgage({ homePrice: 300000, downPayment: 30000, annualRatePercent: 6.5, termYears: 30, pmiAnnualPercent: 0.5 });
  near(r.pmiMonthly, 112.5, 0.01);
  near(r.principalAndInterest, pmt(270000, 6.5, 360), 0.01);
  near(r.downPaymentPercent, 10, 0.001);
});

test('mortgage rejects a down payment at or above the price', () => {
  assert.throws(() => F.calculateMortgage({ homePrice: 300000, downPayment: 300000, annualRatePercent: 6, termYears: 30 }));
});

test('detailed mortgage with no extras pays off in exactly 360 payments with the standard payment', () => {
  const r = F.calculateMortgageDetailed({ homePrice: 400000, downPayment: 80000, annualRatePercent: 6.75, termYears: 30 });
  near(r.principalAndInterest, pmt(320000, 6.75, 360), 0.01);
  assert.equal(r.numberOfPayments, 360);
});

test('detailed mortgage: $300 extra a month shortens the loan to the independently simulated term', () => {
  const P = 320000, rate = 6.75, base = pmt(P, rate, 360);
  const ref = payoff(P, rate, Math.round(base * 100) / 100, 300);
  const r = F.calculateMortgageDetailed({ homePrice: 400000, downPayment: 80000, annualRatePercent: rate, termYears: 30, extraMonthly: 300 });
  assert.ok(Math.abs(r.numberOfPayments - ref.months) <= 1, `months ${r.numberOfPayments} vs ${ref.months}`);
  assert.ok(r.numberOfPayments < 360);
});

// ---- extra payments ---------------------------------------------------------
test('extra payment: $100/month on $200,000 at 6%/30y matches an independent simulation', () => {
  const r = F.calculateExtraPayment({ principal: 200000, annualRatePercent: 6, termMonths: 360, extraMonthly: 100 });
  const ref = payoff(200000, 6, 1199.10, 100);
  assert.equal(r.baselineMonths, 360);
  assert.ok(Math.abs(r.newMonths - ref.months) <= 1, `months ${r.newMonths} vs ${ref.months}`);
  near(r.newTotalInterest, ref.interest, 5);
  assert.equal(r.monthsSaved, r.baselineMonths - r.newMonths);
  assert.ok(r.baselineTotalInterest > r.newTotalInterest);
});

test('extra payment of zero changes nothing', () => {
  const r = F.calculateExtraPayment({ principal: 50000, annualRatePercent: 5, termMonths: 120 });
  assert.equal(r.monthsSaved, 0);
  near(r.newTotalInterest, r.baselineTotalInterest, 0.01);
});

// ---- refinance --------------------------------------------------------------
test('refinance: monthly saving and break-even month follow from the two payments', () => {
  const r = F.calculateRefinanceBreakEven({ currentBalance: 250000, currentRatePercent: 7, remainingMonths: 300, newRatePercent: 6, newTermMonths: 300, closingCosts: 4000 });
  near(r.currentMonthlyPayment, pmt(250000, 7, 300), 0.01);
  near(r.newMonthlyPayment, pmt(250000, 6, 300), 0.01);
  near(r.monthlySaving, r.currentMonthlyPayment - r.newMonthlyPayment, 0.02);
  assert.equal(r.breakEvenMonths, Math.ceil(4000 / r.monthlySaving));
});

test('refinance rolling costs into the loan raises the new principal by the costs', () => {
  const r = F.calculateRefinanceBreakEven({ currentBalance: 250000, currentRatePercent: 7, remainingMonths: 300, newRatePercent: 6, newTermMonths: 300, closingCosts: 4000, rollCostsIntoLoan: true });
  near(r.newPrincipal, 254000, 0.01);
  near(r.newMonthlyPayment, pmt(254000, 6, 300), 0.01);
});

// ---- savings, investment, retirement ---------------------------------------
test('investment projection matches the future-value formula (monthly compounding)', () => {
  const r = F.investmentProjection({ initialAmount: 10000, monthlyContribution: 500, annualReturnPercent: 7, years: 20 });
  near(r.finalBalance, fv(10000, 500, 7, 240), 0.05);
  near(r.totalContributed, 10000 + 500 * 240, 0.01);
  near(r.totalGrowth, r.finalBalance - r.totalContributed, 0.02);
  assert.equal(r.yearRows.length, 20);
});

test('investment projection at 0% return is just the contributions; inflation deflates the real value', () => {
  const r = F.investmentProjection({ initialAmount: 1000, monthlyContribution: 100, annualReturnPercent: 0, years: 10, inflationPercent: 2 });
  near(r.finalBalance, 13000, 0.01);
  near(r.realFinalBalance, 13000 / Math.pow(1.02, 10), 0.02);
});

test('required monthly saving reaches the target when fed back into the future-value formula', () => {
  const m = F.requiredMonthlyContribution({ targetAmount: 50000, currentSavings: 5000, annualRatePercent: 4, years: 5 });
  const monthly = typeof m === 'number' ? m : (m.monthlyContribution ?? m.requiredMonthly ?? m.monthly);
  assert.ok(Number.isFinite(monthly), 'returns a monthly amount');
  near(fv(5000, monthly, 4, 60), 50000, 60, 'saving that amount hits the target (rounding of the payment allowed)');
});

test('retirement projection: saving phase matches the future-value formula', () => {
  const r = F.retirementProjection({ currentAge: 35, retirementAge: 65, currentSavings: 50000, monthlyContribution: 800, annualReturnPercent: 6, annualSpending: 40000, inflationPercent: 2.5, returnInRetirementPercent: 4, lifeExpectancy: 95 });
  near(r.balanceAtRetirement, fv(50000, 800, 6, 360), 0.5);
  near(r.totalContributed, 50000 + 800 * 360, 0.01);
  near(r.firstYearSpending, 40000 * Math.pow(1.025, 30), 0.01);
});

test('retirement projection flags running out of money when spending is far above savings', () => {
  const r = F.retirementProjection({ currentAge: 60, retirementAge: 65, currentSavings: 100000, monthlyContribution: 0, annualReturnPercent: 5, annualSpending: 60000, inflationPercent: 2, returnInRetirementPercent: 4, lifeExpectancy: 95 });
  assert.ok(r.ranOutAtAge !== null && r.ranOutAtAge < 70, `ran out at ${r.ranOutAtAge}`);
  assert.ok(r.shortfallYears > 20);
});

// ---- debt payoff ------------------------------------------------------------
test('months to payoff: $5,000 at 18% paying $200/month matches the closed-form n = −ln(1 − rB/P)/ln(1+r)', () => {
  const res = F.monthsToPayoff({ balance: 5000, annualRatePercent: 18, monthlyPayment: 200 });
  const months = typeof res === 'number' ? res : res.months;
  const i = 0.015, exact = -Math.log(1 - i * 5000 / 200) / Math.log(1 + i);
  assert.equal(months, Math.ceil(exact), `exact ${exact.toFixed(2)}`);
});

test('months to payoff refuses a payment that does not cover the interest', () => {
  assert.throws(() => F.monthsToPayoff({ balance: 10000, annualRatePercent: 24, monthlyPayment: 150 }), /interest/);
});

// ---- rates, schedules -------------------------------------------------------
test('solving the interest rate recovers the rate that produced the payment', () => {
  const r = F.solveInterestRate({ principal: 25000, monthlyPayment: pmt(25000, 7.25, 60), termMonths: 60 });
  const rate = typeof r === 'number' ? r : (r.annualRatePercent ?? r.ratePercent ?? r.apr);
  near(rate, 7.25, 0.001);
});

test('monthly amortization schedule: interest + principal = payment, ends at zero, interest sums to total', () => {
  const s = F.amortizationScheduleMonthly({ principal: 20000, annualRatePercent: 5, termMonths: 48 });
  const rows = s.rows;
  assert.equal(rows.length, 48);
  const p = pmt(20000, 5, 48);
  near(s.monthlyPayment, p, 0.01);
  near(rows[0].interestPortion, 20000 * 5 / 1200, 0.01, 'first month interest');
  for (const r of rows) near(r.interestPortion + r.principalPortion, r.payment, 0.011, 'month ' + r.month);
  near(rows[rows.length - 1].remainingBalance, 0, 0.005);
  near(rows[rows.length - 1].cumulativePrincipal, 20000, 0.005);
  near(s.totalInterest, p * 48 - 20000, 0.5, 'total interest vs closed form');
});

// ---- everyday money ---------------------------------------------------------
test('sales tax: adding 8.25% to $100 gives $108.25; extracting from $108.25 gives back $100', () => {
  const add = F.calculateSalesTax({ amount: 100, taxRatePercent: 8.25, mode: 'add' });
  const vals = Object.values(add).filter(v => typeof v === 'number');
  assert.ok(vals.some(v => Math.abs(v - 108.25) < 0.005) && vals.some(v => Math.abs(v - 8.25) < 0.005), JSON.stringify(add));
  const back = F.calculateSalesTax({ amount: 108.25, taxRatePercent: 8.25, mode: 'extract' });
  const bvals = Object.values(back).filter(v => typeof v === 'number');
  assert.ok(bvals.some(v => Math.abs(v - 100) < 0.005), JSON.stringify(back));
});

test('inflation at 3% for 10 years: factor 1.03^10; $100 later buys $74.41 of today’s goods', () => {
  const f = Math.pow(1.03, 10);
  const r = F.calculateInflation({ amount: 100, annualRatePercent: 3, years: 10, direction: 'future' });
  near(r.nominalNeeded, 100 * f, 0.005);
  near(r.equivalentAmount, 100 / f, 0.005);
  near(r.purchasingPowerLostPercent, (1 - 1 / f) * 100, 0.005);
  const past = F.calculateInflation({ amount: 100, annualRatePercent: 3, years: 10, direction: 'past' });
  near(past.equivalentAmount, 100 * f, 0.005, 'a past $100 restated in today’s money');
});

test('discounts stack multiplicatively: 20% then 10% off $50 is $36 (28% total, not 30%)', () => {
  const r = F.calculateDiscount({ originalPrice: 50, discountPercent: 20, secondDiscountPercent: 10 });
  assert.equal(r.finalPrice, 36);
  assert.equal(r.amountSaved, 14);
  assert.equal(r.effectiveDiscountPercent, 28);
  assert.equal(r.naiveAddedPercent, 30);
});

test('tip: 18% on $86.40 split 3 ways', () => {
  const r = F.calculateTip({ billAmount: 86.4, tipPercent: 18, numberOfPeople: 3 });
  assert.equal(r.tipAmount, 15.55);
  assert.equal(r.totalAmount, 101.95);
  assert.equal(r.totalPerPerson, 33.98);
});

// ---- state income tax mechanics ---------------------------------------------
test('state tax: no-tax states return zero; flat states apply the rate', () => {
  for (const s of ['TX', 'FL', 'WA', 'TN', 'NH']) assert.equal(F.calculateStateTax(s, 80000, 'single').stateTax, 0, s);
  assert.equal(F.calculateStateTax('IL', 80000, 'single').stateTax, 3960);   // 4.95%
  assert.equal(F.calculateStateTax('PA', 80000, 'single').stateTax, 2456);   // 3.07%
});

test('state tax (legacy path): Massachusetts 4% surtax applies only above the 2026 threshold of $1,107,750', () => {
  const low = F.calculateStateTax('MA', 100000, 'single').stateTax;
  near(low, 5000, 0.01);
  const high = F.calculateStateTax('MA', 1200000, 'single').stateTax;
  near(high, 1107750 * 0.05 + (1200000 - 1107750) * 0.09, 0.01);
});

test('state tax: graduated brackets are monotonic and never exceed the top rate', () => {
  for (const s of ['CA', 'NY', 'OR']) {
    let prev = -1;
    for (const inc of [0, 20000, 60000, 150000, 500000, 2000000]) {
      const r = F.calculateStateTax(s, inc, 'single');
      if (!r.available) continue;
      assert.ok(r.stateTax >= prev, `${s} not monotonic at ${inc}`);
      assert.ok(r.stateTax <= inc * 0.14, `${s} effective rate above 14% at ${inc}`);
      prev = r.stateTax;
    }
  }
});

test('state tax rejects negative income and unknown states', () => {
  assert.throws(() => F.calculateStateTax('ZZ', 1000, 'single'));
  assert.throws(() => F.calculateStateTax('CA', -1, 'single'));
});

// ---- state tax from each state's own starting point (2026) -------------------
// Hand-worked from the official 2026 schedules; inputs are a single filer with
// $100,000 of wages, 2026 federal income tax $13,170 and FICA $7,650.
const wage = (st, agi = 100000, extra = {}) => F.calculateStateTax(st, 0, extra.status || 'single', { grossIncome: agi, federalIncomeTax: 13170, ficaPaid: 7650, ...extra }).stateTax;

test('California 2026: ($100,000 − $5,900) → $3,310.88 + 9.3% × $18,903, less the $158 credit = $4,910.86', () => {
  assert.equal(wage('CA'), 4910.86);
});
test('California 2026 schedule reproduces the FTB cumulative figure $3,310.88 at $75,197 of taxable income', () => {
  near(wage('CA', 75197 + 5900) + 158, 3310.88, 0.01);
});
test('New York 2026: ($100,000 − $8,000) through the 2026 brackets = $4,859.75', () => {
  assert.equal(wage('NY'), 4859.75);
});
test('Illinois 2026: 4.95% × ($100,000 − $2,925) = $4,805.21; no exemption above $250,000', () => {
  assert.equal(wage('IL'), 4805.21);
  near(wage('IL', 260000), 260000 * 0.0495, 0.01);
});
test('Massachusetts 2026: 5% × ($100,000 − $4,400 − $2,000 FICA deduction) = $4,680; 4% surtax above $1,107,750', () => {
  assert.equal(wage('MA'), 4680);
  near(wage('MA', 1500000, { ficaPaid: 40000 }), (1500000 - 6400) * 0.05 + (1500000 - 6400 - 1107750) * 0.04, 0.01);
});
test('Oregon 2026: $100,000 − $8,750 federal subtraction − $2,900 = $88,350 taxable; tax less $260 credit ≈ $7,151', () => {
  near(wage('OR'), 7151.63, 0.01);
});
test('Oregon federal subtraction phases out between $125,000 and $145,000; exemption credit ends above $100,000', () => {
  const at = (agi) => F.calculateStateTax('OR', 0, 'single', { grossIncome: agi, federalIncomeTax: 30000 });
  // at $150,000 no subtraction: tax on $147,100
  const t150 = 678.5 + (125000 - 11400) * 0.0875 + (147100 - 125000) * 0.099;
  near(at(150000).stateTax, t150, 0.01);
  // at $127,000 the cap is 80% of $8,750 = $7,000, so taxable income is $117,100 (no credit above $100,000)
  const t127 = 678.5 + (127000 - 7000 - 2900 - 11400) * 0.0875;
  near(at(127000).stateTax, t127, 0.01);
});
test('Oregon head of household uses the joint chart (J), not the single chart', () => {
  const hoh = F.calculateStateTax('OR', 0, 'headOfHousehold', { grossIncome: 100000, federalIncomeTax: 10000 }).stateTax;
  const ti = 100000 - 8750 - 4650;
  near(hoh, 9100 * 0.0475 + (22800 - 9100) * 0.0675 + (ti - 22800) * 0.0875 - 260, 0.01);
});
test('Arizona: 2.5% × ($100,000 − $15,750) = $2,106.25', () => {
  assert.equal(wage('AZ'), 2106.25);
});
test('no-income-tax states stay at zero with the wage-based method; unverified states are flagged approximate', () => {
  for (const s of ['TX', 'FL', 'WA', 'TN', 'NH']) assert.equal(wage(s), 0, s);
  const co = F.calculateStateTax('WI', 83900, 'single', { grossIncome: 100000 });
  assert.equal(co.method, 'federal-taxable-approximation');
});

// New York tax benefit recapture, single filer, 2026 IT-2105-I worksheets.
test('New York recapture: $150,000 uses worksheet 1 (fraction 0.847) = $8,291.06', () => {
  // regular tax on $142,000 = $7,809.75; 5.90% flat = $8,378; 7,809.75 + 568.25 × 0.847
  near(F.calculateStateTax('NY', 0, 'single', { grossIncome: 150000 }).stateTax, 8291.06, 0.01);
});
test('New York recapture: at $200,000 (income ≥ $157,650) tax is a flat 5.90% of taxable income', () => {
  near(F.calculateStateTax('NY', 0, 'single', { grossIncome: 200000 }).stateTax, 192000 * 0.059, 0.01);
});
test('New York recapture: $250,000 uses worksheet 2 = regular + $567 + $2,047 × 0.692 = $15,945.97', () => {
  near(F.calculateStateTax('NY', 0, 'single', { grossIncome: 250000 }).stateTax, 13962.45 + 567 + 2047 * 0.692, 0.01);
});
test('New York below $107,650 has no recapture', () => {
  assert.equal(F.calculateStateTax('NY', 0, 'single', { grossIncome: 100000 }).stateTax, 4859.75);
});

// Eight more states on their own 2026 base (hand-computed from each state's published rules).
const own = (st, inc, s = 'single') => F.calculateStateTax(st, 0, s, { grossIncome: inc });
test('Pennsylvania: flat 3.07% of wages, no deduction', () => {
  assert.equal(own('PA', 100000).stateTax, 3070);
  assert.equal(own('PA', 100000).method, 'state-rules-2026');
});
test('North Carolina: 3.99% after $12,750 / $25,500 standard deduction', () => {
  near(own('NC', 100000).stateTax, 87250 * 0.0399, 0.01);
  near(own('NC', 100000, 'marriedJointly').stateTax, 74500 * 0.0399, 0.01);
});
test('Indiana: 2.95% after $1,000 per person', () => {
  near(own('IN', 100000).stateTax, 99000 * 0.0295, 0.01);
  near(own('IN', 100000, 'marriedJointly').stateTax, 98000 * 0.0295, 0.01);
});
test('Michigan: 4.25% after $5,900 per person', () => {
  near(own('MI', 100000).stateTax, 94100 * 0.0425, 0.01);
});
test('Georgia: 4.99% after $15,000 / $30,000', () => {
  near(own('GA', 100000).stateTax, 85000 * 0.0499, 0.01);
  near(own('GA', 100000, 'marriedJointly').stateTax, 70000 * 0.0499, 0.01);
});
test('Virginia: $8,750 deduction + $930 exemption, 2%–5.75% brackets', () => {
  near(own('VA', 100000).stateTax, 60 + 60 + 600 + 73320 * 0.0575, 0.01);
});
test('Kentucky: 3.5% after $3,360', () => {
  near(own('KY', 100000).stateTax, 96640 * 0.035, 0.01);
});
test('Ohio: $332 + 2.75% above $26,050 after the income-based exemption', () => {
  near(own('OH', 100000).stateTax, 332 + (98100 - 26050) * 0.0275, 0.01);
  near(own('OH', 30000).stateTax, 332 + (27600 - 26050) * 0.0275 - 20, 0.01); // $2,400 exemption, $20 credit
  near(own('OH', 20000).stateTax, 0, 0.001);
  const j = 332 + (96200 - 26050) * 0.0275;
  near(own('OH', 100000, 'marriedJointly').stateTax, j * 0.95, 0.01); // 5% joint filing credit
});
test('New Jersey: $1,000 exemption, NJ-1040 Table A (single) and Table B (joint)', () => {
  near(own('NJ', 100000).stateTax, 99000 * 0.0637 - 2126.25, 0.01);
  near(own('NJ', 100000, 'marriedJointly').stateTax, 98000 * 0.05525 - 2775, 0.01);
});
test('Minnesota: own $15,300 deduction and 2026 brackets; deduction phase-down flagged, not guessed', () => {
  near(own('MN', 100000).stateTax, 33310 * 0.0535 + (84700 - 33310) * 0.068, 0.01);
  assert.match(own('MN', 300000).note, /isn't modeled yet/);
});
test('Colorado: 4.4% of federal taxable income', () => {
  near(F.calculateStateTax('CO', 83900, 'single', { grossIncome: 100000 }).stateTax, 83900 * 0.044, 0.01);
  assert.equal(F.calculateStateTax('CO', 83900, 'single', { grossIncome: 100000 }).method, 'state-rules-2026');
});
test('South Carolina 2026 (Act 110): SCIAD phase-out rounded to $10, 1.99% / 5.21% − $966', () => {
  near(own('SC', 50000).stateTax, (50000 - 12280) * 0.0521 - 966, 0.01);
  near(own('SC', 100000).stateTax, 100000 * 0.0521 - 966, 0.01);
  near(own('SC', 35000).stateTax, 20000 * 0.0199, 0.01);
});
const fti = (st, ti, s = 'single') => F.calculateStateTax(st, ti, s, { grossIncome: ti + 16100 });
test('North Dakota 2026: 0% / 1.95% / 2.5% on federal taxable income', () => {
  near(fti('ND', 83900).stateTax, (83900 - 49575) * 0.0195, 0.01);
  near(fti('ND', 300000).stateTax, 3916.09 + (300000 - 250400) * 0.025, 0.01);
});
test('Iowa 2026: 3.8% of federal taxable income', () => near(fti('IA', 83900).stateTax, 83900 * 0.038, 0.01));
test('Idaho: 5.3% above the 0% band', () => near(fti('ID', 83900).stateTax, (83900 - 4811) * 0.053, 0.01));
test('Montana 2026: head of household threshold $71,250', () => {
  near(fti('MT', 83900, 'headOfHousehold').stateTax, 71250 * 0.047 + 12650 * 0.0565, 0.01);
});

// ---- never show "NaN" or "Infinity" ------------------------------------------
// Inputs that overflow Math.pow (a 1,000,000% rate, a million-year horizon) used
// to return NaN, which pages formatted as "NaN / month". The exported engines are
// wrapped so a non-finite result throws a readable error instead.
test('overflowing loan rate is rejected, not returned as NaN', () => {
  assert.throws(() => F.calculateLoan({ principal: 200000, annualRatePercent: 1e6, termMonths: 360 }), { message: F.NON_FINITE_MESSAGE });
});
test('compound interest rejects NaN rate and absurd horizons instead of returning NaN', () => {
  assert.throws(() => F.compoundInterest({ principal: 1000, annualRatePercent: NaN, years: 5 }), { message: F.NON_FINITE_MESSAGE });
  assert.throws(() => F.compoundInterest({ principal: 1000, annualRatePercent: 5, years: 1e6 }), { message: F.NON_FINITE_MESSAGE });
});
test('the finite guard leaves realistic results untouched (payday-level 400% APR still computes)', () => {
  const r = F.calculateLoan({ principal: 1000, annualRatePercent: 400, termMonths: 12 });
  near(r.monthlyPayment, pmt(1000, 400, 12), 0.01);
  near(F.calculateFederalIncomeTax({ grossIncome: 5e6, filingStatus: 'single', taxYear: 2026 }).totalTax > 0 ? 1 : 0, 1, 0);
});
