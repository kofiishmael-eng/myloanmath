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

test('state tax: Massachusetts 4% surtax applies only above the threshold', () => {
  const low = F.calculateStateTax('MA', 100000, 'single').stateTax;
  near(low, 5000, 0.01);
  const high = F.calculateStateTax('MA', 1200000, 'single').stateTax;
  near(high, 1083150 * 0.05 + (1200000 - 1083150) * 0.09, 0.01);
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
