// Accuracy tests for finance.js. Zero dependencies: run with
//   node --test tests/finance.test.js
// Expected values are NOT computed by the code under test. They come from the
// official sources' own worked figures (e.g. the IRS rate tables' cumulative
// "$X plus Y% of the excess over Z" amounts) or from hand arithmetic shown inline.
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../finance.js');

const near = (actual, expected, tol = 0.01, msg) =>
  assert.ok(Math.abs(actual - expected) <= tol, `${msg || ''} expected ${expected}, got ${actual}`);

// ------------------------------------------------------------ core loans ----
test('loan payment: $200k, 6%, 30y = $1,199.10', () => {
  near(F.calculateLoan({ principal: 200000, annualRatePercent: 6, termMonths: 360 }).monthlyPayment, 1199.10);
});
test('loan payment: $25k, 7%, 60m = $495.03', () => {
  near(F.calculateLoan({ principal: 25000, annualRatePercent: 7, termMonths: 60 }).monthlyPayment, 495.03);
});
test('loan payment: 0% divides evenly', () => {
  near(F.calculateLoan({ principal: 12000, annualRatePercent: 0, termMonths: 48 }).monthlyPayment, 250);
});
test('compound interest: $10k at 5% monthly for 10y = $16,470.09', () => {
  near(F.compoundInterest({ principal: 10000, annualRatePercent: 5, years: 10, compoundsPerYear: 12 }).futureValue, 16470.09);
});
test('amortization: principal paid sums to the loan, ends at zero', () => {
  const s = F.amortizationScheduleByYear({ principal: 200000, annualRatePercent: 6, termMonths: 360 });
  const rows = s.years || s;
  near(rows.reduce((a, y) => a + y.principalPaid, 0), 200000, 1);
  assert.equal(rows[rows.length - 1].remainingBalance, 0);
});

// ------------------------------------------------------ tax-year handling ----
test('default tax year follows the calendar, clamped to supported years', () => {
  assert.equal(F.defaultTaxYear(new Date('2026-12-31T12:00:00')), 2026);
  assert.equal(F.defaultTaxYear(new Date('2027-01-01T00:00:00')), 2027);
  assert.equal(F.defaultTaxYear(new Date('2031-06-01T00:00:00')), 2027);
});
test('unsupported tax year is rejected, not silently guessed', () => {
  assert.throws(() => F.calculateFederalIncomeTax({ grossIncome: 50000, filingStatus: 'single', taxYear: 2025 }));
});

// --------------------------------------------- US federal (Rev. Proc. tables) ----
const fed = (gross, status, taxYear) => F.calculateFederalIncomeTax({ grossIncome: gross, filingStatus: status, taxYear }).totalTax;

test('2026 single: $75,000 gross → $7,670', () => {
  // taxable 58,900 = 1,240 + 12%×38,000 + 22%×8,500
  near(fed(75000, 'single', 2026), 7670);
});
test('2026 head of household: 24% bracket ends at $201,750 (Rev. Proc. 2025-32 Table 2)', () => {
  // taxable 211,750 → $39,207 plus 32% of the excess over $201,750 = 42,407
  near(fed(211750 + 24150, 'headOfHousehold', 2026), 42407);
});
test('2027 single: taxable $100,000 → $5,987 + 22% × 47,975 = $16,541.50', () => {
  near(fed(100000 + 16600, 'single', 2027), 16541.50);
});
test('2027 married jointly: taxable $300,000 → $37,098 + 24% × 81,750 = $56,718', () => {
  near(fed(300000 + 33200, 'marriedJointly', 2027), 56718);
});
test('2027 head of household: taxable $150,000 → $16,672 + 24% × 40,900 = $26,488', () => {
  near(fed(150000 + 24925, 'headOfHousehold', 2027), 26488);
});
test('2027 married separately: taxable $400,000 → $106,645.25 + 37% × 3,175 = $107,820', () => {
  near(fed(400000 + 16600, 'marriedSeparately', 2027), 107820);
});
test('2027 single top bracket: taxable $700,000 → $199,237.75 + 37% × 38,625', () => {
  near(fed(700000 + 16600, 'single', 2027), 199237.75 + 0.37 * 38625);
});
test('2027 standard deductions match Rev. Proc. 2026-35', () => {
  assert.deepEqual(F.STANDARD_DEDUCTION_2027, { single: 16600, marriedJointly: 33200, headOfHousehold: 24925, marriedSeparately: 16600 });
});

// ------------------------------------------------------------------ FICA ----
test('2026 FICA, $250k single: 184,500×6.2% + 1.45% + 0.9% over $200k', () => {
  near(F.calculateFICA(250000, 'single', 2026).totalFICA, 11439 + 3625 + 450);
});
test('2027 FICA, $250k single: wage base $192,300 → 11,922.60 + 3,625 + 450', () => {
  near(F.calculateFICA(250000, 'single', 2027).totalFICA, 11922.60 + 3625 + 450);
});

// --------------------------------------------------------------- CPP / EI ----
test('2026 CPP/EI maximums: 4,230.45 + 416 + 1,123.07', () => {
  const c = F.calculateCPPEI(120000, false, 2026);
  near(c.cpp1, 4230.45); near(c.cpp2, 416); near(c.ei, 1123.07);
});
test('2027 CPP/EI maximums (CRA): 4,209.00 + 428.00 + 1,161.12', () => {
  const c = F.calculateCPPEI(120000, false, 2027);
  near(c.cpp1, 4209.00); near(c.cpp2, 428.00); near(c.ei, 1161.12);
});
test('2027 CPP/EI at $50,000: (50,000 − 3,500) × 5.75% and 50,000 × 1.64%', () => {
  const c = F.calculateCPPEI(50000, false, 2027);
  near(c.cpp1, 2673.75); near(c.cpp2, 0); near(c.ei, 820);
});

// ------------------------------------------------------------ CRA federal ----
const cra = (gross, taxYear) => F.calculateFederalIncomeTaxCRA({ grossIncome: gross, taxYear });
test('2026 CRA: $60,000 → 14%×58,523 + 20.5%×1,477 − 14%×16,452', () => {
  near(cra(60000, 2026).netTax, 0.14 * 58523 + 0.205 * 1477 - 0.14 * 16452, 0.02);
});
test('2027 CRA: $70,000 → 14%×60,044 + 20.5%×9,956 − 14%×16,879', () => {
  near(cra(70000, 2027).netTax, 0.14 * 60044 + 0.205 * 9956 - 0.14 * 16879, 0.02);
});
test('2027 CRA: income at the BPA owes nothing', () => {
  near(cra(16879, 2027).netTax, 0);
});
test('2027 BPA phase-out: midpoint of 186,157–265,203 gives the midpoint amount', () => {
  near(cra(225680, 2027).bpaAmount, (16879 + 15214) / 2, 0.01);
  assert.equal(cra(300000, 2027).bpaAmount, 15214);
});

// ------------------------------------------------------------------ 401(k) ----
test('2026 401(k) limits: 24,500 / 32,500 (50+) / 35,750 (60–63)', () => {
  assert.equal(F.employee401kLimit(40, 2026), 24500);
  assert.equal(F.employee401kLimit(55, 2026), 32500);
  assert.equal(F.employee401kLimit(61, 2026), 35750);
});
test('2027 401(k) limits (IR-2026-136): 25,500 / 34,000 / 37,250', () => {
  assert.equal(F.employee401kLimit(40, 2027), 25500);
  assert.equal(F.employee401kLimit(55, 2027), 34000);
  assert.equal(F.employee401kLimit(61, 2027), 37250);
});
test('2027 401(k) projection caps employee + employer at $75,000', () => {
  // Employee is held to $25,500; a 300% match would add $76,500, so the
  // §415(c) cap must trim the employer side to 75,000 − 25,500 = 49,500.
  const p = F.calculate401kProjection({ currentAge: 40, retirementAge: 41, currentBalance: 0, annualSalary: 1000000,
    employeeContributionPercent: 100, employerMatchPercent: 300, employerMatchLimitPercent: 100, annualReturnPercent: 0, taxYear: 2027 });
  near(p.totalEmployeeContributions, 25500);
  near(p.totalContributions, 75000);
});
test('2026 401(k) projection caps employee + employer at $72,000', () => {
  const p = F.calculate401kProjection({ currentAge: 40, retirementAge: 41, currentBalance: 0, annualSalary: 1000000,
    employeeContributionPercent: 100, employerMatchPercent: 300, employerMatchLimitPercent: 100, annualReturnPercent: 0, taxYear: 2026 });
  near(p.totalContributions, 72000);
});

// ------------------------------------------------------ Canadian mortgage ----
// FCAC "Interest on mortgages", Figure 1: $300,000 over 25 years, monthly payments.
// FCAC's 4.00% row prints $1,587.06, but its own total-interest column
// ($173,418.18) corresponds to $1,578.06, so that cell is a transposition typo.
const FCAC_TABLE = [[2.5, 1343.90, 103169.61], [2.9, 1404.39, 121316.44], [3.4, 1482.02, 144606.01],
  [3.8, 1545.70, 163711.17], [4.0, 1578.06, 173418.18], [4.5, 1660.42, 198125.66], [4.8, 1710.82, 213245.00],
  [5.0, 1744.81, 223444.49], [5.2, 1779.13, 233738.23]];
const caMort = (o) => F.calculateCanadianMortgage(Object.assign({ homePrice: 375000, downPayment: 75000, amortizationYears: 25 }, o));
for (const [rate, pay, interest] of FCAC_TABLE) {
  test('CA mortgage matches the FCAC table at ' + rate + '%: ' + pay + '/month', () => {
    const m = caMort({ annualRatePercent: rate });
    assert.equal(m.insured, false);
    near(m.mortgageAmount, 300000);
    near(m.payment, pay);
    // FCAC's total interest is payment x 300 - principal; the simulation pays
    // the last instalment exactly, so allow a few dollars of rounding drift.
    near(m.totalInterest, interest, 5);
  });
}
test('CA minimum down payment follows the FCAC bands', () => {
  near(F.canadaMinimumDownPayment(400000), 20000);
  near(F.canadaMinimumDownPayment(800000), 25000 + 30000);
  near(F.canadaMinimumDownPayment(1500000), 300000);
});
test('CA mortgage rejects a down payment below the minimum', () => {
  assert.throws(() => F.calculateCanadianMortgage({ homePrice: 800000, downPayment: 50000, annualRatePercent: 5, amortizationYears: 25 }));
});
test('CMHC premium bands: 95% LTV = 4.00%, 90% = 3.10%, 80% = 2.40%', () => {
  assert.equal(F.cmhcPremiumRate(95), 4.00);
  assert.equal(F.cmhcPremiumRate(90), 3.10);
  assert.equal(F.cmhcPremiumRate(85.5), 3.10);
  assert.equal(F.cmhcPremiumRate(80), 2.40);
});
test('CA insured: $500k home, 5% down → premium 4% of $475,000 = $19,000 added to the loan', () => {
  const m = F.calculateCanadianMortgage({ homePrice: 500000, downPayment: 25000, annualRatePercent: 5, amortizationYears: 25 });
  assert.equal(m.insured, true);
  near(m.insurancePremium, 19000);
  near(m.mortgageAmount, 494000);
});
test('CA insured mortgages: 30 years only for first-time buyers or new builds', () => {
  const base = { homePrice: 500000, downPayment: 50000, annualRatePercent: 5, amortizationYears: 30 };
  assert.throws(() => F.calculateCanadianMortgage(base));
  assert.doesNotThrow(() => F.calculateCanadianMortgage(Object.assign({ firstTimeOrNewBuild: true }, base)));
});
test('CA accelerated bi-weekly pays the monthly payment ÷ 2 and finishes years early', () => {
  const mo = caMort({ annualRatePercent: 5 });
  const acc = caMort({ annualRatePercent: 5, paymentFrequency: 'accelBiWeekly' });
  near(acc.payment, Math.round(mo.payment / 2 * 100) / 100);
  assert.ok(acc.payoffYears < 23 && acc.totalInterest < mo.totalInterest);
});
test('CA monthly-compounding option gives the US-style payment', () => {
  near(caMort({ annualRatePercent: 5, compounding: 'monthly' }).payment, 1753.77);
});

// ------------------------------------------- Provincial tax (CRA T4127, Jan 2027) ----
// Expected values are worked by hand with CRA's own annual formula: T4 = V x A - KP - K1P
// (KP from Tables 8.1 / 8.22, K1P = lowest rate x basic personal amount), then Ontario
// surtax V1, Ontario reduction S, Ontario Health Premium V2, BC reduction S. CRA's KP
// constants are rounded to whole dollars, hence the $1 tolerance.
const prov = (p, a, y) => F.getProvinceTaxStatus(p, a, y).provinceTax;
test('ON 2027 $60,000: 3234 - 669.68 credit + $600 health premium = 3164.32', () => near(prov('ON', 60000, 2027), 3164.32, 1));
test('ON 2027 $150,000: surtax 2572.22 and $750 premium on 11602.32 basic = 14924.54', () => near(prov('ON', 150000, 2027), 14924.54, 1));
test('ON 2027 $20,000: Ontario tax reduction 271.68 leaves 68.64, no premium', () => near(prov('ON', 20000, 2027), 68.64, 1));
test('BC 2027 $30,000: BC tax reduction 532.29 on 939.90 basic = 407.61', () => near(prov('BC', 30000, 2027), 407.61, 1));
test('MB 2027 $300,000: basic personal amount halved to 7,890 = 45780.88', () => near(prov('MB', 300000, 2027), 45780.88, 1));
test('MB 2026 uses frozen brackets 47,000 / 100,000: $60,000 = 5028.76', () => near(prov('MB', 60000, 2026), 5028.76, 1));
test('YT 2027 $60,000 uses the federal BPA (16,879): 3840 - 1080.26 = 2759.74', () => near(prov('YT', 60000, 2027), 2759.74, 1));
test('NL 2027 $50,000 with the new 15,495 BPA = 3224.93', () => near(prov('NL', 50000, 2027), 3224.93, 1));
test('PE has no surtax: $250,000 in 2027 = 0.2 x 250000 - 8464 - 1425 = 40111', () => near(prov('PE', 250000, 2027), 40111, 1));
// Quebec 2027 (Revenu Quebec, "Principal Changes for 2027"): 14% to 56,055, 19% to 112,105,
// 24% to 136,410, 25.75% above; credit 14% x BPA 19,549 = 2,736.86. Worked by hand.
test('Quebec 2027 $50,000: 14% x 50,000 (7,000) - 2,736.86 = 4,263.14', () => {
  near(prov('QC', 50000, 2027), 4263.14);
});
test('Quebec 2027 $120,000: 7,847.70 + 10,649.50 + 24% x 7,895 (1,894.80) - 2,736.86 = 17,655.14', () => {
  near(prov('QC', 120000, 2027), 17655.14);
});
test('Quebec 2027 $200,000: 7,847.70 + 10,649.50 + 5,833.20 + 25.75% x 63,590 (16,374.425) - 2,736.86 = 37,967.97', () => {
  near(prov('QC', 200000, 2027), 37967.97, 0.02);
});
test('Quebec 2027 $60,000: 7,847.70 + 19% x 3,945 (749.55) - 2,736.86 = 5,860.39', () => {
  near(prov('QC', 60000, 2027), 5860.39);
});
test('Quebec 2027: income at the BPA (19,549) owes nothing', () => {
  near(prov('QC', 19549, 2027), 0);
});
test('Quebec 2026 unchanged at $60,000: 7,608.30 + 19% x 5,655 (1,074.45) - 14% x 18,952 (2,653.28) = 6,029.47', () => {
  near(prov('QC', 60000, 2026), 6029.47);
});
test('No province returns negative tax at zero income', () => {
  for (const y of [2026, 2027]) for (const p of Object.keys(F.PROVINCE_TAX_2027)) assert.ok(prov(p, 0, y) >= 0, p + ' ' + y);
});

// ----------------------------------------------------------------- RRSP refund ----
// Expected values worked by hand: the deduction removes income from the top bracket(s).
const rrsp = (o) => F.calculateRRSPRefund(o);
test('RRSP ON 2026: $5,000 off $80,000 = 20.5% federal (1025) + 9.15% Ontario (457.50), premium unchanged', () => {
  const r = rrsp({ income: 80000, contribution: 5000, province: 'ON', taxYear: 2026 });
  near(r.federalSaving, 1025); near(r.provincialSaving, 457.5); near(r.refund, 1482.5);
});
test('RRSP ON 2027: $10,000 off $60,000 spans the 55,023 Ontario threshold = 1400 + 455.40 + 253.66', () => {
  near(rrsp({ income: 60000, contribution: 10000, province: 'ON', taxYear: 2027 }).refund, 2109.06);
});
test('RRSP QC 2026: federal saving reduced by the 16.5% abatement (855.88) + 19% Quebec (950)', () => {
  near(rrsp({ income: 90000, contribution: 5000, province: 'QC', taxYear: 2026 }).refund, 1805.88);
});
test('RRSP AB 2027 $250,000: 29% federal + BPA phase-out recovery 58.98 + 13% Alberta = 8458.98', () => {
  near(rrsp({ income: 250000, contribution: 20000, province: 'AB', taxYear: 2027 }).refund, 8458.98);
});
test('RRSP: only the deduction limit is deducted; excess over $2,000 costs 1% a month', () => {
  const r = rrsp({ income: 80000, contribution: 9000, province: 'ON', taxYear: 2026, deductionLimit: 5000 });
  near(r.deducted, 5000); near(r.refund, 1482.5); near(r.excessContribution, 4000); near(r.monthlyPenaltyOnExcess, 20);
});
test('RRSP: new room for next year = min(18% of income, next year limit 35,390 for 2027)', () => {
  near(rrsp({ income: 80000, contribution: 1000, province: 'ON', taxYear: 2026 }).roomEarnedForNextYear, 14400);
  near(rrsp({ income: 300000, contribution: 1000, province: 'ON', taxYear: 2026 }).roomEarnedForNextYear, 35390);
});
test('RRSP: no refund when income is already below the basic personal amount', () => {
  near(rrsp({ income: 10000, contribution: 2000, province: 'ON', taxYear: 2027 }).refund, 0);
});

// ------------------------------------------------------------- TFSA vs RRSP ----
// Hand-worked: ON 2026, $5,000 saved from $80,000 income; refund 1482.50 (29.65%).
const tvr = (o) => F.calculateTfsaVsRrsp({ income: 80000, amount: 5000, province: 'ON', taxYear: 2026, years: 0, realReturnPercent: 0, withdrawalYears: 1, ...o });
test('TFSA vs RRSP: same tax rate now and later is a tie (3517.50 each)', () => {
  const r = tvr({ retirementIncome: 80000 });
  near(r.tfsaContribution, 3517.5); near(r.rrspAfterTax, 3517.5); assert.strictEqual(r.winner, 'tie');
});
test('TFSA vs RRSP: lower retirement income favours RRSP; $5,000 on top of $30,000 = 14% + 5.05% = 952.50', () => {
  const r = tvr({ retirementIncome: 30000 });
  near(r.rrspTax, 952.5); near(r.difference, 530); assert.strictEqual(r.winner, 'RRSP');
});
test('TFSA vs RRSP: withdrawals spread over years are taxed year by year (2 x 476.25)', () => {
  near(tvr({ retirementIncome: 30000, withdrawalYears: 2 }).rrspTax, 952.5);
});
test('TFSA vs RRSP: both accounts grow by (1.05)^10 = 1.628895', () => {
  const r = tvr({ retirementIncome: 30000, years: 10, realReturnPercent: 5 });
  near(r.rrspValue, 8144.47); near(r.tfsaValue, 5729.64);
});
test('TFSA vs RRSP: higher retirement income favours TFSA', () => {
  assert.strictEqual(tvr({ income: 50000, retirementIncome: 150000 }).winner, 'TFSA');
});

// ------------------------------------------------------- Child Tax Credit ----
// Hand-worked from the 2026 Schedule 8812 lines.
const ctc = (o) => F.calculateChildTaxCredit(o);
test('CTC 2026 MFJ $85,000, 2 children: tax 5,840 covers the full 4,400 credit', () => {
  const r = ctc({ taxYear: 2026, filingStatus: 'marriedJointly', agi: 85000, earnedIncome: 85000, children: 2, incomeTax: 5840 });
  near(r.nonrefundableUsed, 4400); near(r.refundable, 0);
});
test('CTC 2026 HoH $30,000, 2 children: 585 against tax, refundable = min(3,815, 2 x 1,700, 15% x 27,500) = 3,400', () => {
  const r = ctc({ taxYear: 2026, filingStatus: 'headOfHousehold', agi: 30000, earnedIncome: 30000, children: 2, incomeTax: 585 });
  near(r.nonrefundableUsed, 585); near(r.refundable, 3400); near(r.total, 3985);
});
test('CTC 2027 single $215,500, 1 child: 15,500 over rounds up to 16,000 x 5% = 800 off 2,300', () => {
  const r = ctc({ taxYear: 2027, filingStatus: 'single', agi: 215500, earnedIncome: 215500, children: 1, incomeTax: 40000 });
  near(r.phaseOutReduction, 800); near(r.credit, 1500);
});
test('CTC: refundable part limited to 15% of earned income over $2,500', () => {
  near(ctc({ taxYear: 2026, filingStatus: 'single', agi: 2000, earnedIncome: 2000, children: 1, incomeTax: 0 }).refundable, 0);
  near(ctc({ taxYear: 2026, filingStatus: 'single', agi: 10000, earnedIncome: 10000, children: 1, incomeTax: 0 }).refundable, 1125);
});
test('CTC 2027 amounts: $2,300 per child, $1,800 refundable', () => {
  const r = ctc({ taxYear: 2027, filingStatus: 'marriedJointly', agi: 50000, earnedIncome: 50000, children: 3, incomeTax: 0 });
  near(r.credit, 6900); near(r.refundable, 5400);
});

// ------------------------------------------- Canadian affordability (stress test) ----
const aff = (o) => F.calculateCanadianAffordability({ contractRatePercent: 4.5, amortizationYears: 25, ...o });
test('Affordability: qualifying rate is the higher of 5.25% and contract + 2%', () => {
  near(aff({ annualIncome: 100000, downPayment: 50000 }).qualifyingRatePercent, 6.5);
  near(aff({ annualIncome: 100000, downPayment: 50000, contractRatePercent: 2.5 }).qualifyingRatePercent, 5.25);
});
test('Affordability: GDS 39% = 3,900 - (400 tax + 100 heat) = 3,400; TDS 44% = 4,400 - 500 - 500 debts = 3,400', () => {
  near(aff({ annualIncome: 120000, downPayment: 100000, monthlyDebts: 500, propertyTaxAnnual: 4800, heatingMonthly: 100 }).maxQualifyingPayment, 3400);
});
test('Affordability: $3,400 at 6.5% semi-annual over 25 years supports ~$507,620; with 2.80% CMHC that buys $593,770', () => {
  const r = aff({ annualIncome: 120000, downPayment: 100000, monthlyDebts: 500, propertyTaxAnnual: 4800, heatingMonthly: 100 });
  assert.ok(Math.abs(r.maxPrice - 593770) <= 30, String(r.maxPrice)); assert.ok(r.insured); assert.strictEqual(r.limit, 'income');
});
test('Affordability: half of condo fees count toward GDS', () => {
  near(aff({ annualIncome: 120000, downPayment: 100000, condoFeesMonthly: 400 }).maxQualifyingPayment, 3700);
});
test('Affordability: $20,000 down caps the price at $400,000 (5% minimum)', () => {
  const r = aff({ annualIncome: 120000, downPayment: 20000 });
  assert.ok(Math.abs(r.maxPrice - 400000) <= 1); assert.strictEqual(r.limit, 'downPayment');
});
test('Affordability: 30-year amortization is uninsured-only unless first-time/new build (20% down -> $500,000)', () => {
  assert.ok(Math.abs(aff({ annualIncome: 120000, downPayment: 100000, amortizationYears: 30 }).maxPrice - 500000) <= 1);
  assert.ok(aff({ annualIncome: 120000, downPayment: 100000, amortizationYears: 30, firstTimeOrNewBuild: true }).maxPrice > 600000);
});
test('Affordability: insured purchases stop below $1.5M', () => {
  const r = aff({ annualIncome: 400000, downPayment: 200000 });
  assert.ok(r.maxPrice < 1500000 && r.maxPrice > 1490000); assert.strictEqual(r.limit, 'downPayment');
});
