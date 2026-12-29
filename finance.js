/**
 * finance.js
 * Loan Calculator + Percentage Calculator engine.
 * Zero dependencies. Works in browser (window.FinanceTools) or Node (module.exports).
 */

/**
 * Standard amortized loan payment formula:
 *   M = P * r(1+r)^n / ((1+r)^n - 1)
 * where P = principal, r = periodic interest rate, n = number of payments.
 * Falls back to simple division when r = 0 (interest-free loan) since the
 * formula above is undefined (0/0) at r = 0.
 */
function calculateLoan(input) {
  const { principal, annualRatePercent, termMonths } = input;

  if (!(principal > 0)) throw new Error('Loan amount must be greater than zero.');
  if (!(termMonths > 0) || !Number.isFinite(termMonths)) throw new Error('Loan term must be greater than zero.');
  if (termMonths > 1200) throw new Error('Loan term looks unusually long (over 100 years) — double-check whether you meant to enter years or months.');
  if (annualRatePercent < 0) throw new Error('Interest rate cannot be negative.');
  if (!Number.isFinite(annualRatePercent)) throw new Error('Enter a valid interest rate.');

  const n = Math.round(termMonths);
  const r = annualRatePercent / 100 / 12; // monthly periodic rate

  let monthlyPayment;
  if (r === 0) {
    monthlyPayment = principal / n;
  } else {
    const factor = Math.pow(1 + r, n);
    monthlyPayment = (principal * r * factor) / (factor - 1);
  }

  const totalPayment = monthlyPayment * n;
  const totalInterest = totalPayment - principal;

  return {
    monthlyPayment: round2(monthlyPayment),
    totalPayment: round2(totalPayment),
    totalInterest: round2(totalInterest),
    numberOfPayments: n,
  };
}

/**
 * Full amortization schedule, aggregated by year (not by month — a 30-year
 * loan is 360 rows, which is not useful to render directly in a UI).
 * Each row uses the *rounded* monthly payment, which is what a real loan
 * statement does — this is why the very last year's numbers can differ by
 * a few cents from a pure-formula calculation, and that's correct, not a bug.
 */
function amortizationScheduleByYear(input) {
  const { principal, annualRatePercent, termMonths } = input;
  const { monthlyPayment, numberOfPayments } = calculateLoan(input);
  const r = annualRatePercent / 100 / 12;

  let balance = principal;
  const years = [];
  let yearPrincipal = 0;
  let yearInterest = 0;

  for (let month = 1; month <= numberOfPayments; month++) {
    const interestPortion = round2(balance * r);
    let principalPortion = round2(monthlyPayment - interestPortion);

    // Final payment: clear whatever balance remains exactly, to avoid a
    // trailing fraction-of-a-cent balance from accumulated rounding.
    if (month === numberOfPayments) {
      principalPortion = round2(balance);
    }

    balance = round2(balance - principalPortion);
    yearPrincipal = round2(yearPrincipal + principalPortion);
    yearInterest = round2(yearInterest + interestPortion);

    if (month % 12 === 0 || month === numberOfPayments) {
      years.push({
        year: Math.ceil(month / 12),
        principalPaid: yearPrincipal,
        interestPaid: yearInterest,
        remainingBalance: Math.max(0, balance),
      });
      yearPrincipal = 0;
      yearInterest = 0;
    }
  }
  return years;
}

function round2(n) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// ---------------------------------------------------------------------

/**
 * Mortgage calculator (PITI: Principal, Interest, Taxes, Insurance).
 * Reuses calculateLoan() for the principal & interest portion, then layers
 * on property tax, home insurance, HOA dues, and PMI (only charged when the
 * down payment is under 20% of the home price, matching standard US lending
 * practice — this is a real rule, not a cosmetic detail).
 */
function calculateMortgage(input) {
  const {
    homePrice, downPayment, annualRatePercent, termYears,
    propertyTaxAnnualPercent = 1.1, // US national average is roughly ~1.1% of home value/year
    homeInsuranceAnnual = 1500,     // reasonable placeholder; always user-editable
    hoaMonthly = 0,
    pmiAnnualPercent = 0.5,
  } = input;

  if (!(homePrice > 0)) throw new Error('Home price must be greater than zero.');
  if (!(downPayment >= 0)) throw new Error('Down payment cannot be negative.');
  if (downPayment >= homePrice) throw new Error('Down payment must be less than the home price.');

  const loanPrincipal = homePrice - downPayment;
  const loan = calculateLoan({ principal: loanPrincipal, annualRatePercent, termMonths: termYears * 12 });

  const downPaymentPercent = (downPayment / homePrice) * 100;
  const pmiMonthly = downPaymentPercent < 20
    ? round2((loanPrincipal * pmiAnnualPercent) / 100 / 12)
    : 0;

  const propertyTaxMonthly = round2((homePrice * propertyTaxAnnualPercent) / 100 / 12);
  const insuranceMonthly = round2(homeInsuranceAnnual / 12);

  const totalMonthly = round2(
    loan.monthlyPayment + propertyTaxMonthly + insuranceMonthly + hoaMonthly + pmiMonthly
  );

  return {
    loanPrincipal: round2(loanPrincipal),
    principalAndInterest: loan.monthlyPayment,
    propertyTaxMonthly,
    insuranceMonthly,
    hoaMonthly: round2(hoaMonthly),
    pmiMonthly,
    totalMonthly,
    downPaymentPercent: round2(downPaymentPercent),
    totalInterestOverLoan: loan.totalInterest,
  };
}

/**
 * Canadian mortgage calculator.
 *
 * Differs from the US model in three ways that change the numbers:
 *  1. Compounding. Canadian fixed-rate mortgages quote a rate compounded
 *     semi-annually (Interest Act s.6: rate "calculated yearly or half-yearly,
 *     not in advance"). The periodic rate for n payments a year is
 *     (1 + r/2)^(2/n) − 1. Verified to the cent against all nine rows of the
 *     FCAC "Interest on mortgages" payment table ($300,000, 25 years).
 *     Variable-rate mortgages commonly compound monthly, so that is offered too.
 *  2. Default insurance. Below 20% down the mortgage must be insured; the
 *     premium is a % of the loan by loan-to-value band (CMHC premium table)
 *     and is normally added to the mortgage.
 *  3. Minimum down payment (FCAC): 5% of the first $500,000, 10% of the
 *     portion from $500,000 to $1.5M, and 20% at $1.5M or more.
 * Insured mortgages are limited to 25 years, or 30 for first-time buyers
 * and/or new builds (FCAC "Choose a mortgage").
 */
const CMHC_PREMIUM_BANDS = [
  { maxLtv: 65, rate: 0.60 },
  { maxLtv: 75, rate: 1.70 },
  { maxLtv: 80, rate: 2.40 },
  { maxLtv: 85, rate: 2.80 },
  { maxLtv: 90, rate: 3.10 },
  { maxLtv: 95, rate: 4.00 },
];

const CANADA_PAYMENT_FREQUENCIES = {
  monthly:       { perYear: 12, label: 'Monthly' },
  semiMonthly:   { perYear: 24, label: 'Semi-monthly' },
  biWeekly:      { perYear: 26, label: 'Bi-weekly' },
  accelBiWeekly: { perYear: 26, label: 'Accelerated bi-weekly', accelDivisor: 2 },
  weekly:        { perYear: 52, label: 'Weekly' },
  accelWeekly:   { perYear: 52, label: 'Accelerated weekly', accelDivisor: 4 },
};

function canadaMinimumDownPayment(price) {
  if (price >= 1500000) return price * 0.20;
  if (price <= 500000) return price * 0.05;
  return 25000 + (price - 500000) * 0.10;
}

function cmhcPremiumRate(ltvPercent) {
  for (const b of CMHC_PREMIUM_BANDS) if (ltvPercent <= b.maxLtv + 1e-9) return b.rate;
  return null; // above 95% LTV: not insurable
}

function canadaPeriodicRate(annualRatePercent, perYear, compounding) {
  const r = annualRatePercent / 100;
  if (compounding === 'monthly') return Math.pow(1 + r / 12, 12 / perYear) - 1;
  return Math.pow(1 + r / 2, 2 / perYear) - 1; // semi-annual (default)
}

function calculateCanadianMortgage(input) {
  const {
    homePrice, downPayment, annualRatePercent, amortizationYears,
    paymentFrequency = 'monthly', compounding = 'semiAnnual',
    firstTimeOrNewBuild = false, addPremiumToMortgage = true,
  } = input;

  if (!(homePrice > 0)) throw new Error('Home price must be greater than zero.');
  if (!(downPayment >= 0)) throw new Error('Down payment cannot be negative.');
  if (downPayment >= homePrice) throw new Error('Down payment must be less than the home price.');
  if (!(annualRatePercent >= 0) || !Number.isFinite(annualRatePercent)) throw new Error('Enter a valid interest rate.');
  if (!(amortizationYears > 0 && amortizationYears <= 40)) throw new Error('Amortization must be between 1 and 40 years.');
  const freq = CANADA_PAYMENT_FREQUENCIES[paymentFrequency];
  if (!freq) throw new Error('Unknown payment frequency.');

  const minDown = canadaMinimumDownPayment(homePrice);
  if (downPayment + 0.005 < minDown) {
    throw new Error(`The minimum down payment on a $${Math.round(homePrice).toLocaleString('en-CA')} home is $${round2(minDown).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.`);
  }

  const baseLoan = homePrice - downPayment;
  const downPercent = (downPayment / homePrice) * 100;
  const ltvPercent = (baseLoan / homePrice) * 100;
  const insured = downPercent < 20;

  let premiumRate = 0, premium = 0;
  if (insured) {
    if (amortizationYears > 30 || (amortizationYears > 25 && !firstTimeOrNewBuild)) {
      throw new Error(firstTimeOrNewBuild
        ? 'With less than 20% down, the maximum amortization is 30 years.'
        : 'With less than 20% down, the maximum amortization is 25 years (30 for first-time buyers or new builds).');
    }
    premiumRate = cmhcPremiumRate(ltvPercent);
    premium = round2(baseLoan * premiumRate / 100);
  }
  const mortgageAmount = round2(baseLoan + (addPremiumToMortgage ? premium : 0));

  // Regular payment: annuity over the full amortization at this frequency.
  // Accelerated options pay the monthly payment ÷ 2 (or ÷ 4) instead, which
  // adds roughly one extra monthly payment a year and shortens the payoff.
  const i = canadaPeriodicRate(annualRatePercent, freq.perYear, compounding);
  const annuity = (P, rate, n) => rate === 0 ? P / n : P * rate / (1 - Math.pow(1 + rate, -n));
  let payment;
  if (freq.accelDivisor) {
    const im = canadaPeriodicRate(annualRatePercent, 12, compounding);
    payment = round2(annuity(mortgageAmount, im, amortizationYears * 12) / freq.accelDivisor);
  } else {
    payment = round2(annuity(mortgageAmount, i, amortizationYears * freq.perYear));
  }

  // Simulate to the actual payoff (exact for accelerated schedules).
  let balance = mortgageAmount, periods = 0, totalInterest = 0;
  const years = [];
  let yInt = 0, yPrin = 0;
  const scheduledPeriods = amortizationYears * freq.perYear;
  const maxPeriods = scheduledPeriods + freq.perYear;
  while (balance > 0.005 && periods < maxPeriods) {
    periods++;
    const interest = balance * i;
    let principal = payment - interest;
    // The last scheduled payment absorbs the cents left by rounding the
    // payment, as lenders do, rather than creating a tiny extra payment.
    if (principal > balance || (!freq.accelDivisor && periods === scheduledPeriods)) principal = balance;
    balance -= principal;
    totalInterest += interest; yInt += interest; yPrin += principal;
    if (periods % freq.perYear === 0 || balance <= 0.005) {
      years.push({ year: Math.ceil(periods / freq.perYear), interest: round2(yInt), principal: round2(yPrin), balance: round2(Math.max(0, balance)) });
      yInt = 0; yPrin = 0;
    }
  }

  return {
    insured,
    minimumDownPayment: round2(minDown),
    downPaymentPercent: round2(downPercent),
    loanToValuePercent: round2(ltvPercent),
    premiumRatePercent: premiumRate,
    insurancePremium: premium,
    mortgageAmount,
    payment,
    paymentsPerYear: freq.perYear,
    frequencyLabel: freq.label,
    periodicRate: i,
    numberOfPayments: periods,
    payoffYears: round2(periods / freq.perYear),
    totalInterest: round2(totalInterest),
    totalPaid: round2(mortgageAmount + totalInterest),
    years,
  };
}

/**
 * Canadian mortgage affordability with the stress test.
 *
 * Rules (checked 2026-12-10):
 *  - Qualifying rate: the higher of 5.25% or the contract rate + 2%, for
 *    insured and uninsured mortgages (FCAC "Preparing to get a mortgage";
 *    OSFI "Minimum qualifying rate for uninsured mortgages", modified 2026-01-29).
 *  - GDS: mortgage payment + property tax + heating + 50% of condo fees
 *    at most 39% of gross income; TDS: GDS costs + other debt payments at
 *    most 44% (FCAC).
 *  - Down payment minimum, CMHC premium (added to the loan), the $1.5M cap on
 *    insured purchases and the 25/30-year insured amortization limit reuse the
 *    Canadian mortgage calculator's rules above.
 * The payment used for qualifying is monthly at the qualifying rate with
 * semi-annual compounding (fixed-rate convention).
 */
const CANADA_STRESS_TEST = { floorPercent: 5.25, bufferPercent: 2, gdsMax: 0.39, tdsMax: 0.44 };

function calculateCanadianAffordability(input) {
  const {
    annualIncome, downPayment, contractRatePercent, amortizationYears,
    monthlyDebts = 0, propertyTaxAnnual = 0, heatingMonthly = 0, condoFeesMonthly = 0,
    firstTimeOrNewBuild = false,
  } = input;
  if (!(annualIncome > 0)) throw new Error('Enter your gross household income.');
  if (!(downPayment >= 0)) throw new Error('Down payment cannot be negative.');
  if (!(contractRatePercent > 0 && contractRatePercent < 25)) throw new Error('Enter an interest rate between 0% and 25%.');
  if (!(amortizationYears >= 5 && amortizationYears <= 30)) throw new Error('Amortization must be between 5 and 30 years.');
  for (const [v, n] of [[monthlyDebts, 'Monthly debt payments'], [propertyTaxAnnual, 'Property tax'], [heatingMonthly, 'Heating'], [condoFeesMonthly, 'Condo fees']])
    if (!(v >= 0)) throw new Error(n + ' cannot be negative.');

  const T = CANADA_STRESS_TEST;
  const qualifyingRatePercent = Math.max(T.floorPercent, contractRatePercent + T.bufferPercent);
  const monthlyIncome = annualIncome / 12;
  const housingOther = propertyTaxAnnual / 12 + heatingMonthly + 0.5 * condoFeesMonthly;
  const gdsRoom = T.gdsMax * monthlyIncome - housingOther;
  const tdsRoom = T.tdsMax * monthlyIncome - housingOther - monthlyDebts;
  const maxQualifyingPayment = Math.max(0, Math.min(gdsRoom, tdsRoom));
  const limitedBy = tdsRoom < gdsRoom ? 'TDS' : 'GDS';

  const n = amortizationYears * 12;
  const pv = (pmt, ratePct) => { const i = canadaPeriodicRate(ratePct, 12, 'semiAnnual'); return pmt * (1 - Math.pow(1 + i, -n)) / i; };
  const pmt = (loan, ratePct) => { const i = canadaPeriodicRate(ratePct, 12, 'semiAnnual'); return loan * i / (1 - Math.pow(1 + i, -n)); };
  const maxMortgage = pv(maxQualifyingPayment, qualifyingRatePercent);

  const insuredAmortOk = amortizationYears <= 25 || (firstTimeOrNewBuild && amortizationYears <= 30);
  // Total mortgage (incl. CMHC premium) needed to buy at price P, or null if P isn't allowed.
  const loanFor = (P) => {
    if (downPayment + 0.005 < canadaMinimumDownPayment(P)) return null;
    const base = P - downPayment;
    if (base <= 0) return 0;
    if (downPayment / P >= 0.2) return base;
    if (P >= 1500000 || !insuredAmortOk) return null;
    const rate = cmhcPremiumRate(base / P * 100);
    return rate === null ? null : base * (1 + rate / 100);
  };
  const ok = (P) => { const L = loanFor(P); return L !== null && L <= maxMortgage + 0.005; };

  // Largest affordable price. ok(P) is monotone except for the insured/uninsured
  // switch at 20% down, so search each side of P = 5 x down payment separately.
  const search = (lo, hi) => { if (!ok(lo)) return null; for (let k = 0; k < 80; k++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid; } return lo; };
  let best = downPayment;
  const uninsuredTop = downPayment * 5;
  const u = search(downPayment, Math.max(downPayment, uninsuredTop));
  if (u !== null) best = Math.max(best, u);
  if (insuredAmortOk && uninsuredTop < 1500000) {
    const i = search(Math.max(downPayment, uninsuredTop + 0.01), 1500000 - 0.01);
    if (i !== null) best = Math.max(best, i);
  }
  const maxPrice = Math.floor(best);
  // What stops a higher price: the down payment rule, the insurance rules, or income (GDS/TDS).
  const nextP = maxPrice + 100;
  const limit = downPayment + 0.005 < canadaMinimumDownPayment(nextP) ? 'downPayment'
    : (loanFor(nextP) === null ? 'insuranceRules' : 'income');
  const mortgage = loanFor(maxPrice) || 0;
  const insured = maxPrice > 0 && downPayment / maxPrice < 0.2;

  return {
    qualifyingRatePercent: round2(qualifyingRatePercent),
    maxQualifyingPayment: round2(maxQualifyingPayment),
    limitedBy,
    maxPrice,
    mortgage: round2(mortgage),
    insured,
    cmhcPremium: round2(insured ? mortgage - (maxPrice - downPayment) : 0),
    paymentAtContractRate: round2(mortgage > 0 ? pmt(mortgage, contractRatePercent) : 0),
    paymentAtQualifyingRate: round2(mortgage > 0 ? pmt(mortgage, qualifyingRatePercent) : 0),
    gdsPercent: round2((housingOther + (mortgage > 0 ? pmt(mortgage, qualifyingRatePercent) : 0)) / monthlyIncome * 100),
    tdsPercent: round2((housingOther + monthlyDebts + (mortgage > 0 ? pmt(mortgage, qualifyingRatePercent) : 0)) / monthlyIncome * 100),
    limit,
    insuredAmortOk,
  };
}


/**
 * Compound interest calculator, with optional regular contributions.
 *   Growth of the starting principal:      P * (1 + r/n)^(n*t)
 *   Growth of a stream of contributions (ordinary annuity, contribution
 *   at the end of each compounding period):
 *                                           PMT * (((1 + r/n)^(n*t) - 1) / (r/n))
 * Falls back to simple multiplication when r = 0, since r/n = 0 makes the
 * annuity formula's denominator zero (undefined), exactly like the loan
 * calculator's zero-interest case.
 */
function compoundInterest(input) {
  const {
    principal, annualRatePercent, years,
    compoundsPerYear = 12, monthlyContribution = 0,
  } = input;

  if (!(principal >= 0)) throw new Error('Starting amount cannot be negative.');
  if (!(years > 0)) throw new Error('Time period must be greater than zero.');
  if (annualRatePercent < 0) throw new Error('Interest rate cannot be negative.');
  if (!(compoundsPerYear > 0)) throw new Error('Compounding frequency must be greater than zero.');
  if (monthlyContribution < 0) throw new Error('Regular contribution cannot be negative.');

  const r = annualRatePercent / 100;
  const n = compoundsPerYear;
  const t = years;
  const ratePerPeriod = r / n;
  const totalPeriods = n * t;

  // Contribution is expressed per month in the UI (most intuitive), so convert
  // it to "per compounding period" if the compounding frequency isn't monthly.
  const contributionPerPeriod = monthlyContribution * (12 / n);

  const principalGrowth = principal * Math.pow(1 + ratePerPeriod, totalPeriods);

  let contributionGrowth;
  if (ratePerPeriod === 0) {
    contributionGrowth = contributionPerPeriod * totalPeriods;
  } else {
    contributionGrowth = contributionPerPeriod * ((Math.pow(1 + ratePerPeriod, totalPeriods) - 1) / ratePerPeriod);
  }

  const futureValue = round2(principalGrowth + contributionGrowth);
  const totalContributed = round2(principal + contributionPerPeriod * totalPeriods);
  const totalInterestEarned = round2(futureValue - totalContributed);

  return { futureValue, totalContributed, totalInterestEarned };
}

// ---------------------------------------------------------------------

/**
 * Savings Goal Calculator.
 * Given a target amount, current savings, rate, and time horizon, solves
 * for the required monthly contribution — the mathematical inverse of
 * compoundInterest() above (which instead solves for future value given a
 * known contribution). Uses monthly compounding to match the monthly
 * contribution the UI collects, for consistency with compoundInterest's
 * own contribution-per-period convention.
 * Derived from the same annuity future-value identity:
 *   FV = P(1+r)^n + PMT * ((1+r)^n - 1) / r
 * Solved for PMT:
 *   PMT = (FV - P(1+r)^n) * r / ((1+r)^n - 1)
 */
function requiredMonthlyContribution(input) {
  return savingsDepositSchedule(input);
}

/**
 * Month-end savings deposits in whole cents. The base calculator and the
 * payday planner share this schedule, so quoted deposits, actual projected
 * balances, exported rows and saved plans agree. No taxes/fees or rate changes.
 */
function savingsDepositSchedule(input) {
  const { targetAmount, currentSavings = 0, annualRatePercent, years,
    skipMonths = 0, annualDepositIncreasePercent = 0 } = input;
  if (![targetAmount, currentSavings, annualRatePercent, years, skipMonths,
    annualDepositIncreasePercent].every(Number.isFinite)) throw new Error('Enter valid numbers for all fields.');
  if (!(targetAmount > 0)) throw new Error('Target amount must be greater than zero.');
  if (currentSavings < 0) throw new Error('Current savings cannot be negative.');
  if (!(years > 0 && years <= 60)) throw new Error('Choose a term greater than zero and up to 60 years.');
  if (annualRatePercent < 0 || annualRatePercent > 50) throw new Error('Enter an annual interest rate from 0 to 50%.');
  if (annualDepositIncreasePercent < 0 || annualDepositIncreasePercent > 25) throw new Error('Enter an annual deposit increase from 0 to 25%.');
  const n = Math.round(years * 12);
  if (n < 1 || Math.abs(years * 12 - n) > 0.0001) throw new Error('Use a term in whole months, such as 0.5 or 1.5 years.');
  if (!Number.isInteger(skipMonths) || skipMonths < 0 || skipMonths >= n) throw new Error('Leave at least one deposit month.');
  const r = annualRatePercent / 1200;
  const step = m => (1 + annualDepositIncreasePercent / 100) ** Math.floor((m - 1) / 12);
  let startingGrowth = currentSavings, factor = 0;
  for (let m = 1; m <= n; m++) {
    startingGrowth += startingGrowth * r;
    factor = factor + factor * r + (m > skipMonths ? step(m) : 0);
  }
  // Round the budget upwards, not to nearest: a displayed $83.33 deposit
  // twelve times is only $999.96. Tolerance avoids an extra cent from
  // binary floating point at an exact cent boundary.
  const upCents = value => value > 0 ? Math.max(1, Math.ceil(value * 100 - 1e-8)) : 0;
  const necessary = Math.max(0, (targetAmount - startingGrowth) / factor);
  let cents = upCents(necessary);
  function project(baseCents) {
    let balance = currentSavings, depositsCents = 0;
    const rows = [], yearRows = [];
    for (let m = 1; m <= n; m++) {
      const depositCents = m > skipMonths ? upCents(baseCents / 100 * step(m)) : 0;
      depositsCents += depositCents;
      const payment = depositCents / 100;
      balance += balance * r + payment;
      if (!Number.isSafeInteger(depositsCents) || !Number.isSafeInteger(Math.round(balance * 100))) {
        throw new Error('These inputs produce a balance too large to calculate reliably.');
      }
      const contributed = round2(currentSavings + depositsCents / 100);
      const projected = round2(balance);
      rows.push([m, payment, projected]);
      if (m % 12 === 0 || m === n) yearRows.push({month:m, balance:projected, contributed, growth:round2(projected - contributed)});
    }
    const projectedBalance = round2(balance);
    const totalContributed = round2(currentSavings + depositsCents / 100);
    return { monthlyContribution: baseCents / 100, totalNewDeposits: depositsCents / 100,
      totalContributed, totalInterestEarned: round2(projectedBalance - totalContributed),
      projectedBalance, months: n, goalAlreadyMetByGrowth: necessary === 0, rows, yearRows };
  }
  let result = project(cents);
  // Guard against a tiny numerical difference between the inverse and the
  // forward projection, at cent precision, without endlessly increasing budgets.
  if (result.projectedBalance < round2(targetAmount)) result = project(++cents);
  if (result.projectedBalance < round2(targetAmount)) throw new Error('Unable to calculate a reliable deposit for these inputs.');
  return result;
}

// ---------------------------------------------------------------------

/**
 * Federal income tax calculator — 2026 tax year.
 * Source: IRS Revenue Procedure 2025-32 (verified against three independently
 * published worked examples before use — see build notes).
 * Covers federal income tax only: no state tax, no FICA/payroll tax, no
 * credits, and assumes the standard deduction (not itemizing).
 */
const STANDARD_DEDUCTION_2026 = {
  single: 16100,
  marriedJointly: 32200,
  headOfHousehold: 24150,
  marriedSeparately: 16100,
};

const TAX_BRACKETS_2026 = {
  single: [
    { rate: 0.10, upTo: 12400 },
    { rate: 0.12, upTo: 50400 },
    { rate: 0.22, upTo: 105700 },
    { rate: 0.24, upTo: 201775 },
    { rate: 0.32, upTo: 256225 },
    { rate: 0.35, upTo: 640600 },
    { rate: 0.37, upTo: Infinity },
  ],
  marriedJointly: [
    { rate: 0.10, upTo: 24800 },
    { rate: 0.12, upTo: 100800 },
    { rate: 0.22, upTo: 211400 },
    { rate: 0.24, upTo: 403550 },
    { rate: 0.32, upTo: 512450 },
    { rate: 0.35, upTo: 768700 },
    { rate: 0.37, upTo: Infinity },
  ],
  headOfHousehold: [
    { rate: 0.10, upTo: 17700 },
    { rate: 0.12, upTo: 67450 },
    { rate: 0.22, upTo: 105700 },
    { rate: 0.24, upTo: 201750 }, // Rev. Proc. 2025-32 Table 2 (was 201,775 — the single-filer figure — until Dec 2026)
    { rate: 0.32, upTo: 256200 },
    { rate: 0.35, upTo: 640600 },
    { rate: 0.37, upTo: Infinity },
  ],
  marriedSeparately: [
    { rate: 0.10, upTo: 12400 },
    { rate: 0.12, upTo: 50400 },
    { rate: 0.22, upTo: 105700 },
    { rate: 0.24, upTo: 201775 },
    { rate: 0.32, upTo: 256225 },
    { rate: 0.35, upTo: 384350 },
    { rate: 0.37, upTo: Infinity },
  ],
};

/**
 * Federal income tax — 2027 tax year.
 * Source: IRS Revenue Procedure 2026-35, §3.01 Tables 1–4 and §3.15 standard
 * deduction (news release IR-2026-133, 5 Nov 2026). Read directly from the
 * Rev. Proc. PDF; each table's cumulative "plus" amounts were re-derived from
 * these thresholds as a transcription check.
 */
const STANDARD_DEDUCTION_2027 = {
  single: 16600,
  marriedJointly: 33200,
  headOfHousehold: 24925,
  marriedSeparately: 16600,
};

const TAX_BRACKETS_2027 = {
  single: [
    { rate: 0.10, upTo: 12800 },
    { rate: 0.12, upTo: 52025 },
    { rate: 0.22, upTo: 109125 },
    { rate: 0.24, upTo: 208325 },
    { rate: 0.32, upTo: 264550 },
    { rate: 0.35, upTo: 661375 },
    { rate: 0.37, upTo: Infinity },
  ],
  marriedJointly: [
    { rate: 0.10, upTo: 25600 },
    { rate: 0.12, upTo: 104050 },
    { rate: 0.22, upTo: 218250 },
    { rate: 0.24, upTo: 416650 },
    { rate: 0.32, upTo: 529100 },
    { rate: 0.35, upTo: 793650 },
    { rate: 0.37, upTo: Infinity },
  ],
  headOfHousehold: [
    { rate: 0.10, upTo: 18250 },
    { rate: 0.12, upTo: 69650 },
    { rate: 0.22, upTo: 109100 },
    { rate: 0.24, upTo: 208300 },
    { rate: 0.32, upTo: 264550 },
    { rate: 0.35, upTo: 661350 },
    { rate: 0.37, upTo: Infinity },
  ],
  marriedSeparately: [
    { rate: 0.10, upTo: 12800 },
    { rate: 0.12, upTo: 52025 },
    { rate: 0.22, upTo: 109125 },
    { rate: 0.24, upTo: 208325 },
    { rate: 0.32, upTo: 264550 },
    { rate: 0.35, upTo: 396825 },
    { rate: 0.37, upTo: Infinity },
  ],
};

// ---------------------------------------------------------------------
// Tax-year selection. Every year-dependent calculation takes an optional
// `taxYear`; when omitted it uses the calendar year (clamped to the years we
// hold verified data for), so the site moves to 2027 figures on 1 Jan 2027
// without a redeploy, while 2026 stays selectable for filing season.
const SUPPORTED_TAX_YEARS = [2026, 2027];

function defaultTaxYear(now) {
  const y = (now || new Date()).getFullYear();
  return Math.min(Math.max(y, SUPPORTED_TAX_YEARS[0]), SUPPORTED_TAX_YEARS[SUPPORTED_TAX_YEARS.length - 1]);
}

function resolveTaxYear(taxYear) {
  if (taxYear === undefined || taxYear === null || taxYear === '') return defaultTaxYear();
  const y = Number(taxYear);
  if (!SUPPORTED_TAX_YEARS.includes(y)) {
    throw new Error(`Tax year must be one of: ${SUPPORTED_TAX_YEARS.join(', ')}.`);
  }
  return y;
}

const STANDARD_DEDUCTION_BY_YEAR = { 2026: STANDARD_DEDUCTION_2026, 2027: STANDARD_DEDUCTION_2027 };
const TAX_BRACKETS_BY_YEAR = { 2026: TAX_BRACKETS_2026, 2027: TAX_BRACKETS_2027 };

const FILING_STATUS_LABELS = {
  single: 'Single',
  marriedJointly: 'Married Filing Jointly',
  headOfHousehold: 'Head of Household',
  marriedSeparately: 'Married Filing Separately',
};

function calculateFederalIncomeTax(input) {
  const { grossIncome, filingStatus, additionalDeductions = 0 } = input;
  const taxYear = resolveTaxYear(input.taxYear);

  if (!(grossIncome >= 0)) throw new Error('Gross income cannot be negative.');
  if (!TAX_BRACKETS_BY_YEAR[taxYear][filingStatus]) {
    throw new Error(`Filing status must be one of: ${Object.keys(TAX_BRACKETS_2026).join(', ')}`);
  }
  if (additionalDeductions < 0) throw new Error('Additional deductions cannot be negative.');

  const standardDeduction = STANDARD_DEDUCTION_BY_YEAR[taxYear][filingStatus];
  const totalDeductions = standardDeduction + additionalDeductions;
  const taxableIncome = Math.max(0, grossIncome - totalDeductions);

  const brackets = TAX_BRACKETS_BY_YEAR[taxYear][filingStatus];
  let tax = 0;
  let lastCap = 0;
  let marginalRatePercent = brackets[0].rate * 100;
  const breakdown = [];

  for (const b of brackets) {
    if (taxableIncome > lastCap) {
      const amountInBracket = Math.min(taxableIncome, b.upTo) - lastCap;
      const taxInBracket = amountInBracket * b.rate;
      tax += taxInBracket;
      marginalRatePercent = b.rate * 100;
      breakdown.push({
        ratePercent: round2(b.rate * 100),
        amountTaxed: round2(amountInBracket),
        taxOwed: round2(taxInBracket),
      });
    }
    lastCap = b.upTo;
    if (taxableIncome <= b.upTo) break;
  }

  const effectiveRatePercent = grossIncome > 0 ? round2((tax / grossIncome) * 100) : 0;

  return {
    taxYear,
    taxableIncome: round2(taxableIncome),
    totalTax: round2(tax),
    effectiveRatePercent,
    marginalRatePercent: round2(marginalRatePercent),
    standardDeduction,
    breakdown,
    filingStatusLabel: FILING_STATUS_LABELS[filingStatus],
  };
}

/**
 * Child Tax Credit, following Schedule 8812 (2026 form, checked 2026-12-10):
 *  line 5   qualifying children under 17 x the per-child amount
 *  line 9   $400,000 married filing jointly, $200,000 all other statuses
 *  line 10  income over that, rounded UP to the next multiple of $1,000
 *  line 11  x 5% = reduction
 *  line 14  the non-refundable part used is limited by the income tax
 *  line 16b children x the refundable amount
 *  line 20  15% of earned income over $2,500
 *  line 27  additional (refundable) credit = smaller of line 17 and line 20
 * Amounts: 2026 $2,200 / $1,700 (Rev. Proc. 2025-32, IRS CTC page);
 *          2027 $2,300 / $1,800 (Rev. Proc. 2026-35, IRS release on 2027 adjustments).
 * Simplifications: the credit for other dependents ($500) is not included;
 * Credit Limit Worksheet A is taken as the regular income tax; families with
 * 3+ children may get a larger refundable amount through Part II-B, which
 * uses Social Security and Medicare withheld, so this can understate theirs.
 */
const CHILD_TAX_CREDIT_BY_YEAR = {
  2026: { perChild: 2200, refundablePerChild: 1700 },
  2027: { perChild: 2300, refundablePerChild: 1800 },
};

function calculateChildTaxCredit(input) {
  const { filingStatus, agi, earnedIncome, children, incomeTax } = input;
  const taxYear = resolveTaxYear(input.taxYear);
  if (!(Number.isInteger(children) && children >= 0 && children <= 20)) throw new Error('Enter the number of qualifying children as a whole number from 0 to 20.');
  const p = CHILD_TAX_CREDIT_BY_YEAR[taxYear];
  const zero = { credit: 0, nonrefundableUsed: 0, refundable: 0, total: 0, phaseOutReduction: 0, unused: 0, perChild: p.perChild, refundablePerChild: p.refundablePerChild, threeOrMore: false };
  if (children === 0) return zero;

  const maxCredit = children * p.perChild;
  const threshold = filingStatus === 'marriedJointly' ? 400000 : 200000;
  const over = Math.max(0, agi - threshold);
  const reduction = Math.ceil(over / 1000) * 1000 * 0.05;
  const credit = Math.max(0, maxCredit - reduction);
  const nonrefundableUsed = Math.min(credit, Math.max(0, incomeTax));
  const line17 = Math.min(credit - nonrefundableUsed, children * p.refundablePerChild);
  const line20 = earnedIncome > 2500 ? 0.15 * (earnedIncome - 2500) : 0;
  const refundable = round2(Math.min(line17, line20));
  return {
    credit: round2(credit),
    nonrefundableUsed: round2(nonrefundableUsed),
    refundable,
    total: round2(nonrefundableUsed + refundable),
    phaseOutReduction: round2(reduction),
    unused: round2(credit - nonrefundableUsed - refundable),
    perChild: p.perChild, refundablePerChild: p.refundablePerChild,
    threeOrMore: children >= 3,
  };
}


// ---------------------------------------------------------------------

/**
 * Canada federal income tax calculator (CRA) — 2026 tax year.
 * Source: CRA 2026 indexation (2.0% factor), confirmed against multiple
 * independently published sources — verified against the CRA's own stated
 * fact that income at or below the Basic Personal Amount owes zero federal tax.
 *
 * Structurally different from the US model: Canada's Basic Personal Amount
 * (BPA) is a non-refundable CREDIT applied at the lowest bracket rate (14%),
 * not a deduction subtracted from taxable income before brackets apply.
 * The BPA itself also phases out for high earners between two income
 * thresholds, which effectively creates a hidden higher marginal rate in
 * that income band — this emerges naturally from the credit calculation
 * below rather than being hard-coded as a separate rate.
 *
 * This covers FEDERAL tax only — provincial/territorial tax is separate,
 * stacks on top, and is not included here.
 */
const CRA_FEDERAL_BRACKETS_2026 = [
  { rate: 0.14, upTo: 58523 },
  { rate: 0.205, upTo: 117045 },
  { rate: 0.26, upTo: 181440 },
  { rate: 0.29, upTo: 258482 },
  { rate: 0.33, upTo: Infinity },
];

const CRA_BPA_2026 = {
  max: 16452,      // full BPA for net income at or below phaseOutStart
  min: 14829,      // minimum BPA for net income at or above phaseOutEnd
  phaseOutStart: 181440,
  phaseOutEnd: 258482,
  creditRate: 0.14, // BPA is credited at the lowest federal bracket rate
};

/**
 * Canada federal — 2027 tax year.
 * Source: CRA "Indexation of the personal income tax and benefit amounts"
 * (canada.ca, page dated 2026-11-26): 2.6% indexation; brackets begin at
 * $60,044 / $120,088 / $186,157 / $265,203; BPA $16,879 max, $15,214 min,
 * phasing out between the 29% and 33% thresholds. The 14% lowest rate is
 * legislated from 2026 onward (not re-stated on the indexation page).
 */
const CRA_FEDERAL_BRACKETS_2027 = [
  { rate: 0.14, upTo: 60044 },
  { rate: 0.205, upTo: 120088 },
  { rate: 0.26, upTo: 186157 },
  { rate: 0.29, upTo: 265203 },
  { rate: 0.33, upTo: Infinity },
];

const CRA_BPA_2027 = {
  max: 16879,
  min: 15214,
  phaseOutStart: 186157,
  phaseOutEnd: 265203,
  creditRate: 0.14,
};

const CRA_FEDERAL_BRACKETS_BY_YEAR = { 2026: CRA_FEDERAL_BRACKETS_2026, 2027: CRA_FEDERAL_BRACKETS_2027 };
const CRA_BPA_BY_YEAR = { 2026: CRA_BPA_2026, 2027: CRA_BPA_2027 };

function calculateCRABasicPersonalAmount(netIncome, taxYear) {
  const { max, min, phaseOutStart, phaseOutEnd } = CRA_BPA_BY_YEAR[resolveTaxYear(taxYear)];
  if (netIncome <= phaseOutStart) return max;
  if (netIncome >= phaseOutEnd) return min;
  const additional = max - min;
  const reduction = additional * (netIncome - phaseOutStart) / (phaseOutEnd - phaseOutStart);
  return max - reduction;
}

function calculateFederalIncomeTaxCRA(input) {
  const { grossIncome, additionalDeductions = 0, applyQuebecAbatement = false } = input;
  const taxYear = resolveTaxYear(input.taxYear);
  const bpaParams = CRA_BPA_BY_YEAR[taxYear];

  if (!(grossIncome >= 0)) throw new Error('Gross income cannot be negative.');
  if (additionalDeductions < 0) throw new Error('Additional deductions cannot be negative.');

  // Canada has no standard-deduction equivalent — RRSP contributions and
  // similar registered deductions reduce taxable income directly, which is
  // what "additional deductions" represents here.
  const taxableIncome = Math.max(0, grossIncome - additionalDeductions);

  const brackets = CRA_FEDERAL_BRACKETS_BY_YEAR[taxYear];
  let grossTax = 0;
  let lastCap = 0;
  let statedMarginalRatePercent = brackets[0].rate * 100;
  const breakdown = [];

  for (const b of brackets) {
    if (taxableIncome > lastCap) {
      const amountInBracket = Math.min(taxableIncome, b.upTo) - lastCap;
      const taxInBracket = amountInBracket * b.rate;
      grossTax += taxInBracket;
      statedMarginalRatePercent = b.rate * 100;
      breakdown.push({
        ratePercent: round2(b.rate * 100),
        amountTaxed: round2(amountInBracket),
        taxOwed: round2(taxInBracket),
      });
    }
    lastCap = b.upTo;
    if (taxableIncome <= b.upTo) break;
  }

  const bpaAmount = round2(calculateCRABasicPersonalAmount(taxableIncome, taxYear));
  const bpaCredit = round2(bpaAmount * bpaParams.creditRate);
  let netTax = Math.max(0, round2(grossTax - bpaCredit));

  // Quebec abatement: a 16.5% reduction of federal tax, applied after the BPA
  // credit — confirmed consistently by PwC and EY's own published Canadian tax
  // guides, since Quebec administers its own separate provincial tax system.
  const QUEBEC_ABATEMENT_RATE = 0.165;
  if (applyQuebecAbatement) {
    netTax = round2(netTax * (1 - QUEBEC_ABATEMENT_RATE));
  }

  const effectiveRatePercent = grossIncome > 0 ? round2((netTax / grossIncome) * 100) : 0;
  // Flag the BPA phase-out band, where the true marginal rate is higher than
  // the stated bracket rate because each extra dollar also shrinks the credit.
  const inBpaPhaseOutBand = taxableIncome > bpaParams.phaseOutStart && taxableIncome < bpaParams.phaseOutEnd;

  return {
    taxYear,
    taxableIncome: round2(taxableIncome),
    grossTax: round2(grossTax),
    bpaAmount,
    bpaCredit,
    netTax,
    effectiveRatePercent,
    statedMarginalRatePercent: round2(statedMarginalRatePercent),
    inBpaPhaseOutBand,
    breakdown,
    quebecAbatementApplied: applyQuebecAbatement,
  };
}

// ---------------------------------------------------------------------

/**
 * US State Income Tax — Phase 1.
 * Source: cross-referenced against Tax Foundation State Income Tax Rates 2026,
 * Federation of Tax Administrators bracket table, and each state's own
 * statutory rate where cited.
 *
 * IMPORTANT SCOPE NOTE: this covers the 9 no-income-tax states and the 13
 * genuinely flat-rate states with full confidence. The ~27 graduated-bracket
 * states + DC are marked "pending" rather than estimated — cross-checking
 * multiple sources during development turned up real disagreement on exact
 * 2026 dollar thresholds even for California (the best-documented state),
 * since several states have not yet published final 2026 figures. Rather
 * than ship confidently-wrong numbers for a tax calculator, those states
 * are flagged clearly as not yet available and will be added as each one's
 * official state Department of Revenue schedule is verified individually.
 *
 * Flat-rate calculation applies the rate directly to federal taxable income
 * as a reasonable approximation — it does not account for state-specific
 * standard deductions/exemptions, which could lower the result slightly.
 */
const STATE_TAX_2026 = {
  AL: {
    name: 'Alabama', type: 'graduated', headOfHouseholdApproximated: true,
    bracketsByStatus: {
      single: [{ rate: 2, upTo: 500 }, { rate: 4, upTo: 3000 }, { rate: 5, upTo: Infinity }],
      marriedJointly: [{ rate: 2, upTo: 1000 }, { rate: 4, upTo: 6000 }, { rate: 5, upTo: Infinity }],
      // Married-separately filers use the undoubled (single) schedule.
      marriedSeparately: [{ rate: 2, upTo: 500 }, { rate: 4, upTo: 3000 }, { rate: 5, upTo: Infinity }],
      // Head-of-household thresholds are not published in the source used
      // here; single-filer thresholds stand in and this is disclosed below.
      headOfHousehold: [{ rate: 2, upTo: 500 }, { rate: 4, upTo: 3000 }, { rate: 5, upTo: Infinity }],
    },
  },
  AK: { name: 'Alaska', type: 'none' },
  AZ: { name: 'Arizona', type: 'flat', rate: 2.5 },
  AR: { name: 'Arkansas', type: 'graduated', bracketsApplyToAllStatuses: true, brackets: [{ rate: 2, upTo: 4600 }, { rate: 3.9, upTo: Infinity }] },
  CA: {
    name: 'California', type: 'graduated',
    // Tax year 2026 schedules X, Y and Z, standard deductions and exemption
    // credits as published by the Franchise Tax Board in FTB Tax News,
    // October 2026 ("2026 Indexing"). Cross-check: the FTB's own cumulative
    // figure at the top of the 8% bracket is $3,310.88 at $75,197 (single),
    // which these brackets reproduce.
    bracketsByStatus: {
      single: [{ rate: 1, upTo: 11456 }, { rate: 2, upTo: 27157 }, { rate: 4, upTo: 42861 }, { rate: 6, upTo: 59498 }, { rate: 8, upTo: 75197 }, { rate: 9.3, upTo: 384109 }, { rate: 10.3, upTo: 460927 }, { rate: 11.3, upTo: 768213 }, { rate: 12.3, upTo: Infinity }],
      marriedJointly: [{ rate: 1, upTo: 22912 }, { rate: 2, upTo: 54314 }, { rate: 4, upTo: 85722 }, { rate: 6, upTo: 118996 }, { rate: 8, upTo: 150394 }, { rate: 9.3, upTo: 768218 }, { rate: 10.3, upTo: 921854 }, { rate: 11.3, upTo: 1536426 }, { rate: 12.3, upTo: Infinity }],
      headOfHousehold: [{ rate: 1, upTo: 22927 }, { rate: 2, upTo: 54316 }, { rate: 4, upTo: 70018 }, { rate: 6, upTo: 86654 }, { rate: 8, upTo: 102356 }, { rate: 9.3, upTo: 522385 }, { rate: 10.3, upTo: 626864 }, { rate: 11.3, upTo: 1044771 }, { rate: 12.3, upTo: Infinity }],
      marriedSeparately: [{ rate: 1, upTo: 11456 }, { rate: 2, upTo: 27157 }, { rate: 4, upTo: 42861 }, { rate: 6, upTo: 59498 }, { rate: 8, upTo: 75197 }, { rate: 9.3, upTo: 384109 }, { rate: 10.3, upTo: 460927 }, { rate: 11.3, upTo: 768213 }, { rate: 12.3, upTo: Infinity }],
    },
    standardDeduction: { single: 5900, marriedJointly: 11800, headOfHousehold: 11800, marriedSeparately: 5900 },
    surcharge: { threshold: 1000000, rate: 1 }, // Mental Health Services Tax: +1% on taxable income over $1M
  },
  CO: { name: 'Colorado', type: 'flat', rate: 4.4 },
  CT: {
    name: 'Connecticut', type: 'graduated', headOfHouseholdApproximated: true,
    bracketsByStatus: {
      single: [{ rate: 2, upTo: 10000 }, { rate: 4.5, upTo: 50000 }, { rate: 5.5, upTo: 100000 }, { rate: 6, upTo: 200000 }, { rate: 6.5, upTo: 250000 }, { rate: 6.9, upTo: 500000 }, { rate: 6.99, upTo: Infinity }],
      marriedJointly: [{ rate: 2, upTo: 20000 }, { rate: 4.5, upTo: 100000 }, { rate: 5.5, upTo: 200000 }, { rate: 6, upTo: 400000 }, { rate: 6.5, upTo: 500000 }, { rate: 6.9, upTo: 1000000 }, { rate: 6.99, upTo: Infinity }],
      // Married-separately filers use the undoubled (single) schedule.
      marriedSeparately: [{ rate: 2, upTo: 10000 }, { rate: 4.5, upTo: 50000 }, { rate: 5.5, upTo: 100000 }, { rate: 6, upTo: 200000 }, { rate: 6.5, upTo: 250000 }, { rate: 6.9, upTo: 500000 }, { rate: 6.99, upTo: Infinity }],
      // Head-of-household thresholds are not published in the source used
      // here; single-filer thresholds stand in and this is disclosed below.
      headOfHousehold: [{ rate: 2, upTo: 10000 }, { rate: 4.5, upTo: 50000 }, { rate: 5.5, upTo: 100000 }, { rate: 6, upTo: 200000 }, { rate: 6.5, upTo: 250000 }, { rate: 6.9, upTo: 500000 }, { rate: 6.99, upTo: Infinity }],
    },
  },
  DE: { name: 'Delaware', type: 'graduated', bracketsApplyToAllStatuses: true, brackets: [{ rate: 0, upTo: 2000 }, { rate: 2.2, upTo: 5000 }, { rate: 3.9, upTo: 10000 }, { rate: 4.8, upTo: 20000 }, { rate: 5.2, upTo: 25000 }, { rate: 5.55, upTo: 60000 }, { rate: 6.6, upTo: Infinity }] },
  FL: { name: 'Florida', type: 'none' },
  GA: { name: 'Georgia', type: 'flat', rate: 4.99 },
  HI: {
    name: 'Hawaii', type: 'graduated', headOfHouseholdApproximated: true,
    bracketsByStatus: {
      single: [{ rate: 1.4, upTo: 9600 }, { rate: 3.2, upTo: 14400 }, { rate: 5.5, upTo: 19200 }, { rate: 6.4, upTo: 24000 }, { rate: 6.8, upTo: 36000 }, { rate: 7.2, upTo: 48000 }, { rate: 7.6, upTo: 125000 }, { rate: 7.9, upTo: 175000 }, { rate: 8.25, upTo: 225000 }, { rate: 9, upTo: 275000 }, { rate: 10, upTo: 325000 }, { rate: 11, upTo: Infinity }],
      marriedJointly: [{ rate: 1.4, upTo: 19200 }, { rate: 3.2, upTo: 28800 }, { rate: 5.5, upTo: 38400 }, { rate: 6.4, upTo: 48000 }, { rate: 6.8, upTo: 72000 }, { rate: 7.2, upTo: 96000 }, { rate: 7.6, upTo: 250000 }, { rate: 7.9, upTo: 350000 }, { rate: 8.25, upTo: 450000 }, { rate: 9, upTo: 550000 }, { rate: 10, upTo: 650000 }, { rate: 11, upTo: Infinity }],
      // Married-separately filers use the undoubled (single) schedule.
      marriedSeparately: [{ rate: 1.4, upTo: 9600 }, { rate: 3.2, upTo: 14400 }, { rate: 5.5, upTo: 19200 }, { rate: 6.4, upTo: 24000 }, { rate: 6.8, upTo: 36000 }, { rate: 7.2, upTo: 48000 }, { rate: 7.6, upTo: 125000 }, { rate: 7.9, upTo: 175000 }, { rate: 8.25, upTo: 225000 }, { rate: 9, upTo: 275000 }, { rate: 10, upTo: 325000 }, { rate: 11, upTo: Infinity }],
      // Head-of-household thresholds are not published in the source used
      // here; single-filer thresholds stand in and this is disclosed below.
      headOfHousehold: [{ rate: 1.4, upTo: 9600 }, { rate: 3.2, upTo: 14400 }, { rate: 5.5, upTo: 19200 }, { rate: 6.4, upTo: 24000 }, { rate: 6.8, upTo: 36000 }, { rate: 7.2, upTo: 48000 }, { rate: 7.6, upTo: 125000 }, { rate: 7.9, upTo: 175000 }, { rate: 8.25, upTo: 225000 }, { rate: 9, upTo: 275000 }, { rate: 10, upTo: 325000 }, { rate: 11, upTo: Infinity }],
    },
  },
  ID: { name: 'Idaho', type: 'flat', rate: 5.3 },
  IL: { name: 'Illinois', type: 'flat', rate: 4.95 },
  IN: { name: 'Indiana', type: 'flat', rate: 2.95 },
  IA: { name: 'Iowa', type: 'flat', rate: 3.8 },
  KS: {
    name: 'Kansas', type: 'graduated', headOfHouseholdApproximated: true,
    bracketsByStatus: {
      single: [{ rate: 5.2, upTo: 23000 }, { rate: 5.58, upTo: Infinity }],
      marriedJointly: [{ rate: 5.2, upTo: 46000 }, { rate: 5.58, upTo: Infinity }],
      // Married-separately filers use the undoubled (single) schedule.
      marriedSeparately: [{ rate: 5.2, upTo: 23000 }, { rate: 5.58, upTo: Infinity }],
      // Head-of-household thresholds are not published in the source used
      // here; single-filer thresholds stand in and this is disclosed below.
      headOfHousehold: [{ rate: 5.2, upTo: 23000 }, { rate: 5.58, upTo: Infinity }],
    },
  },
  KY: { name: 'Kentucky', type: 'flat', rate: 3.5 },
  LA: { name: 'Louisiana', type: 'flat', rate: 3.0 },
  ME: {
    name: 'Maine', type: 'graduated', headOfHouseholdApproximated: true,
    bracketsByStatus: {
      single: [{ rate: 5.8, upTo: 27399 }, { rate: 6.75, upTo: 64849 }, { rate: 7.15, upTo: Infinity }],
      marriedJointly: [{ rate: 5.8, upTo: 54849 }, { rate: 6.75, upTo: 129749 }, { rate: 7.15, upTo: Infinity }],
      // Married-separately filers use the undoubled (single) schedule.
      marriedSeparately: [{ rate: 5.8, upTo: 27399 }, { rate: 6.75, upTo: 64849 }, { rate: 7.15, upTo: Infinity }],
      // Head-of-household thresholds are not published in the source used
      // here; single-filer thresholds stand in and this is disclosed below.
      headOfHousehold: [{ rate: 5.8, upTo: 27399 }, { rate: 6.75, upTo: 64849 }, { rate: 7.15, upTo: Infinity }],
    },
  },
  MD: {
    name: 'Maryland', type: 'graduated',
    // Corrected: the earlier single-filer table was missing a bracket (had 9,
    // real structure has 10 — the top 6.5% bracket starts at $1,000,000 for
    // single filers, not $500,000). Verified against the source's own
    // cumulative worked example ($75,000 single -> $3,510) before use.
    // HoH assumed to share MFJ's more generous thresholds (Maryland's common
    // pattern, not independently confirmed for HoH specifically).
    bracketsByStatus: {
      single: [{ rate: 2, upTo: 1000 }, { rate: 3, upTo: 2000 }, { rate: 4, upTo: 3000 }, { rate: 4.75, upTo: 100000 }, { rate: 5, upTo: 125000 }, { rate: 5.25, upTo: 150000 }, { rate: 5.5, upTo: 250000 }, { rate: 5.75, upTo: 500000 }, { rate: 6.25, upTo: 1000000 }, { rate: 6.5, upTo: Infinity }],
      marriedSeparately: [{ rate: 2, upTo: 1000 }, { rate: 3, upTo: 2000 }, { rate: 4, upTo: 3000 }, { rate: 4.75, upTo: 100000 }, { rate: 5, upTo: 125000 }, { rate: 5.25, upTo: 150000 }, { rate: 5.5, upTo: 250000 }, { rate: 5.75, upTo: 500000 }, { rate: 6.25, upTo: 1000000 }, { rate: 6.5, upTo: Infinity }],
      marriedJointly: [{ rate: 2, upTo: 1000 }, { rate: 3, upTo: 2000 }, { rate: 4, upTo: 3000 }, { rate: 4.75, upTo: 150000 }, { rate: 5, upTo: 175000 }, { rate: 5.25, upTo: 225000 }, { rate: 5.5, upTo: 300000 }, { rate: 5.75, upTo: 600000 }, { rate: 6.25, upTo: 1200000 }, { rate: 6.5, upTo: Infinity }],
      headOfHousehold: [{ rate: 2, upTo: 1000 }, { rate: 3, upTo: 2000 }, { rate: 4, upTo: 3000 }, { rate: 4.75, upTo: 150000 }, { rate: 5, upTo: 175000 }, { rate: 5.25, upTo: 225000 }, { rate: 5.5, upTo: 300000 }, { rate: 5.75, upTo: 600000 }, { rate: 6.25, upTo: 1200000 }, { rate: 6.5, upTo: Infinity }],
    },
    standardDeduction: { single: 2550, marriedJointly: 5150, headOfHousehold: 5150, marriedSeparately: 2550 },
  },
  MA: { name: 'Massachusetts', type: 'graduated', bracketsApplyToAllStatuses: true, brackets: [{ rate: 5, upTo: 1107750 }, { rate: 9, upTo: Infinity }] }, // 4% surtax above $1,107,750 for tax year 2026 (Mass. DOR tax rates page)
  MI: { name: 'Michigan', type: 'flat', rate: 4.25 },
  MN: {
    name: 'Minnesota', type: 'graduated',
    // Sourced directly from the Minnesota Department of Revenue's own official
    // press release announcing the 2026 brackets (revenue.state.mn.us,
    // published Dec 16, 2025), which explicitly gives all four filing
    // statuses plus standard deductions for tax year 2026 specifically —
    // the single-filer thresholds independently matched what was already here.
    bracketsByStatus: {
      single: [{ rate: 5.35, upTo: 33310 }, { rate: 6.8, upTo: 109430 }, { rate: 7.85, upTo: 203150 }, { rate: 9.85, upTo: Infinity }],
      marriedJointly: [{ rate: 5.35, upTo: 48700 }, { rate: 6.8, upTo: 193480 }, { rate: 7.85, upTo: 337930 }, { rate: 9.85, upTo: Infinity }],
      marriedSeparately: [{ rate: 5.35, upTo: 24350 }, { rate: 6.8, upTo: 96740 }, { rate: 7.85, upTo: 168965 }, { rate: 9.85, upTo: Infinity }],
      headOfHousehold: [{ rate: 5.35, upTo: 41010 }, { rate: 6.8, upTo: 164800 }, { rate: 7.85, upTo: 270060 }, { rate: 9.85, upTo: Infinity }],
    },
    standardDeduction: { single: 15300, marriedJointly: 30600, headOfHousehold: 23000, marriedSeparately: 15300 },
  },
  MS: { name: 'Mississippi', type: 'flat', rate: 4.0 },
  MO: { name: 'Missouri', type: 'graduated', bracketsApplyToAllStatuses: true, brackets: [{ rate: 0, upTo: 1348 }, { rate: 2, upTo: 2696 }, { rate: 2.5, upTo: 4044 }, { rate: 3, upTo: 5392 }, { rate: 3.5, upTo: 6740 }, { rate: 4, upTo: 8088 }, { rate: 4.5, upTo: 9436 }, { rate: 4.7, upTo: Infinity }] },
  MT: {
    name: 'Montana', type: 'graduated', headOfHouseholdApproximated: true,
    bracketsByStatus: {
      single: [{ rate: 4.7, upTo: 47500 }, { rate: 5.65, upTo: Infinity }],
      marriedJointly: [{ rate: 4.7, upTo: 95000 }, { rate: 5.65, upTo: Infinity }],
      // Married-separately filers use the undoubled (single) schedule.
      marriedSeparately: [{ rate: 4.7, upTo: 47500 }, { rate: 5.65, upTo: Infinity }],
      // Head-of-household thresholds are not published in the source used
      // here; single-filer thresholds stand in and this is disclosed below.
      headOfHousehold: [{ rate: 4.7, upTo: 47500 }, { rate: 5.65, upTo: Infinity }],
    },
  },
  NE: {
    name: 'Nebraska', type: 'graduated', headOfHouseholdApproximated: true,
    bracketsByStatus: {
      single: [{ rate: 2.46, upTo: 4130 }, { rate: 3.51, upTo: 24760 }, { rate: 4.55, upTo: Infinity }],
      marriedJointly: [{ rate: 2.46, upTo: 8250 }, { rate: 3.51, upTo: 49530 }, { rate: 4.55, upTo: Infinity }],
      // Married-separately filers use the undoubled (single) schedule.
      marriedSeparately: [{ rate: 2.46, upTo: 4130 }, { rate: 3.51, upTo: 24760 }, { rate: 4.55, upTo: Infinity }],
      // Head-of-household thresholds are not published in the source used
      // here; single-filer thresholds stand in and this is disclosed below.
      headOfHousehold: [{ rate: 2.46, upTo: 4130 }, { rate: 3.51, upTo: 24760 }, { rate: 4.55, upTo: Infinity }],
    },
  },
  NV: { name: 'Nevada', type: 'none' },
  NH: { name: 'New Hampshire', type: 'none' },
  NJ: {
    name: 'New Jersey', type: 'graduated',
    // Verified against NJ Division of Taxation's own published rate tables
    // (cross-checked via Bankrate's citation). MFJ/HoH/Qualifying Widow(er)
    // share one bracket set (8 brackets); Single/MFS share a different one
    // (7 brackets) — these are genuinely different structures, not a doubled
    // single-filer table. NJ uses per-person personal exemptions rather than
    // a standard deduction, which isn't modeled here (noted in the note text).
    bracketsByStatus: {
      single: [{ rate: 1.4, upTo: 20000 }, { rate: 1.75, upTo: 35000 }, { rate: 3.5, upTo: 40000 }, { rate: 5.525, upTo: 75000 }, { rate: 6.37, upTo: 500000 }, { rate: 8.97, upTo: 1000000 }, { rate: 10.75, upTo: Infinity }],
      marriedSeparately: [{ rate: 1.4, upTo: 20000 }, { rate: 1.75, upTo: 35000 }, { rate: 3.5, upTo: 40000 }, { rate: 5.525, upTo: 75000 }, { rate: 6.37, upTo: 500000 }, { rate: 8.97, upTo: 1000000 }, { rate: 10.75, upTo: Infinity }],
      marriedJointly: [{ rate: 1.4, upTo: 20000 }, { rate: 1.75, upTo: 50000 }, { rate: 2.45, upTo: 70000 }, { rate: 3.5, upTo: 80000 }, { rate: 5.525, upTo: 150000 }, { rate: 6.37, upTo: 500000 }, { rate: 8.97, upTo: 1000000 }, { rate: 10.75, upTo: Infinity }],
      headOfHousehold: [{ rate: 1.4, upTo: 20000 }, { rate: 1.75, upTo: 50000 }, { rate: 2.45, upTo: 70000 }, { rate: 3.5, upTo: 80000 }, { rate: 5.525, upTo: 150000 }, { rate: 6.37, upTo: 500000 }, { rate: 8.97, upTo: 1000000 }, { rate: 10.75, upTo: Infinity }],
    },
    standardDeduction: { single: 0, marriedJointly: 0, headOfHousehold: 0, marriedSeparately: 0 },
    usesPersonalExemptionsNotDeduction: true,
  },
  NM: {
    name: 'New Mexico', type: 'graduated', headOfHouseholdApproximated: true,
    bracketsByStatus: {
      single: [{ rate: 1.5, upTo: 5500 }, { rate: 3.2, upTo: 16500 }, { rate: 4.3, upTo: 33500 }, { rate: 4.7, upTo: 66500 }, { rate: 4.9, upTo: 210000 }, { rate: 5.9, upTo: Infinity }],
      marriedJointly: [{ rate: 1.5, upTo: 8000 }, { rate: 3.2, upTo: 25000 }, { rate: 4.3, upTo: 50000 }, { rate: 4.7, upTo: 100000 }, { rate: 4.9, upTo: 315000 }, { rate: 5.9, upTo: Infinity }],
      // Married-separately filers use the undoubled (single) schedule.
      marriedSeparately: [{ rate: 1.5, upTo: 5500 }, { rate: 3.2, upTo: 16500 }, { rate: 4.3, upTo: 33500 }, { rate: 4.7, upTo: 66500 }, { rate: 4.9, upTo: 210000 }, { rate: 5.9, upTo: Infinity }],
      // Head-of-household thresholds are not published in the source used
      // here; single-filer thresholds stand in and this is disclosed below.
      headOfHousehold: [{ rate: 1.5, upTo: 5500 }, { rate: 3.2, upTo: 16500 }, { rate: 4.3, upTo: 33500 }, { rate: 4.7, upTo: 66500 }, { rate: 4.9, upTo: 210000 }, { rate: 5.9, upTo: Infinity }],
    },
  },
  NY: {
    name: 'New York', type: 'graduated',
    // Verified: 2026 rate cut (0.1pp off the bottom 5 brackets vs 2025) confirmed by two
    // independent sources citing the same thresholds; cross-checked against a worked
    // example that (after correcting for a source using stale 2025 rates) matched exactly.
    bracketsByStatus: {
      single: [{ rate: 3.90, upTo: 8500 }, { rate: 4.40, upTo: 11700 }, { rate: 5.15, upTo: 13900 }, { rate: 5.40, upTo: 80650 }, { rate: 5.90, upTo: 215400 }, { rate: 6.85, upTo: 1077550 }, { rate: 9.65, upTo: 5000000 }, { rate: 10.30, upTo: 25000000 }, { rate: 10.90, upTo: Infinity }],
      marriedJointly: [{ rate: 3.90, upTo: 17150 }, { rate: 4.40, upTo: 23600 }, { rate: 5.15, upTo: 27900 }, { rate: 5.40, upTo: 161550 }, { rate: 5.90, upTo: 323200 }, { rate: 6.85, upTo: 2155350 }, { rate: 9.65, upTo: 5000000 }, { rate: 10.30, upTo: 25000000 }, { rate: 10.90, upTo: Infinity }],
      headOfHousehold: [{ rate: 3.90, upTo: 12800 }, { rate: 4.40, upTo: 17650 }, { rate: 5.15, upTo: 20900 }, { rate: 5.40, upTo: 107650 }, { rate: 5.90, upTo: 269300 }, { rate: 6.85, upTo: 1616450 }, { rate: 9.65, upTo: 5000000 }, { rate: 10.30, upTo: 25000000 }, { rate: 10.90, upTo: Infinity }],
      marriedSeparately: [{ rate: 3.90, upTo: 8500 }, { rate: 4.40, upTo: 11700 }, { rate: 5.15, upTo: 13900 }, { rate: 5.40, upTo: 80650 }, { rate: 5.90, upTo: 215400 }, { rate: 6.85, upTo: 1077550 }, { rate: 9.65, upTo: 5000000 }, { rate: 10.30, upTo: 25000000 }, { rate: 10.90, upTo: Infinity }],
    },
    standardDeduction: { single: 8000, marriedJointly: 16050, headOfHousehold: 11200, marriedSeparately: 8000 },
  },
  NC: { name: 'North Carolina', type: 'flat', rate: 3.99 },
  ND: { name: 'North Dakota', type: 'flat', rate: 1.95 },
  OH: { name: 'Ohio', type: 'flatWithExemption', rate: 2.75, exemption: 26050 },
  OK: {
    name: 'Oklahoma', type: 'graduated', headOfHouseholdApproximated: true,
    bracketsByStatus: {
      single: [{ rate: 0, upTo: 3750 }, { rate: 2.5, upTo: 4900 }, { rate: 3.5, upTo: 7200 }, { rate: 4.5, upTo: Infinity }],
      marriedJointly: [{ rate: 0, upTo: 7500 }, { rate: 2.5, upTo: 9800 }, { rate: 3.5, upTo: 14400 }, { rate: 4.5, upTo: Infinity }],
      // Married-separately filers use the undoubled (single) schedule.
      marriedSeparately: [{ rate: 0, upTo: 3750 }, { rate: 2.5, upTo: 4900 }, { rate: 3.5, upTo: 7200 }, { rate: 4.5, upTo: Infinity }],
      // Head-of-household thresholds are not published in the source used
      // here; single-filer thresholds stand in and this is disclosed below.
      headOfHousehold: [{ rate: 0, upTo: 3750 }, { rate: 2.5, upTo: 4900 }, { rate: 3.5, upTo: 7200 }, { rate: 4.5, upTo: Infinity }],
    },
  },
  OR: {
    name: 'Oregon', type: 'graduated',
    // 2026 rate charts S and J from Oregon DOR Publication OR-ESTIMATE (2026).
    // Chart J covers married filing jointly AND head of household.
    bracketsByStatus: {
      single: [{ rate: 4.75, upTo: 4550 }, { rate: 6.75, upTo: 11400 }, { rate: 8.75, upTo: 125000 }, { rate: 9.9, upTo: Infinity }],
      marriedJointly: [{ rate: 4.75, upTo: 9100 }, { rate: 6.75, upTo: 22800 }, { rate: 8.75, upTo: 250000 }, { rate: 9.9, upTo: Infinity }],
      // Married-separately filers use the undoubled (single) schedule.
      marriedSeparately: [{ rate: 4.75, upTo: 4550 }, { rate: 6.75, upTo: 11400 }, { rate: 8.75, upTo: 125000 }, { rate: 9.9, upTo: Infinity }],
      headOfHousehold: [{ rate: 4.75, upTo: 9100 }, { rate: 6.75, upTo: 22800 }, { rate: 8.75, upTo: 250000 }, { rate: 9.9, upTo: Infinity }],
    },
  },
  PA: { name: 'Pennsylvania', type: 'flat', rate: 3.07 },
  RI: { name: 'Rhode Island', type: 'graduated', bracketsApplyToAllStatuses: true, brackets: [{ rate: 3.75, upTo: 82050 }, { rate: 4.75, upTo: 186450 }, { rate: 5.99, upTo: Infinity }] },
  SC: { name: 'South Carolina', type: 'graduated', bracketsApplyToAllStatuses: true, brackets: [{ rate: 0, upTo: 3640 }, { rate: 3, upTo: 18230 }, { rate: 6, upTo: Infinity }] },
  SD: { name: 'South Dakota', type: 'none' },
  TN: { name: 'Tennessee', type: 'none' },
  TX: { name: 'Texas', type: 'none' },
  UT: { name: 'Utah', type: 'flat', rate: 4.5 },
  VT: {
    name: 'Vermont', type: 'graduated', headOfHouseholdApproximated: true,
    bracketsByStatus: {
      single: [{ rate: 3.35, upTo: 49400 }, { rate: 6.6, upTo: 119700 }, { rate: 7.6, upTo: 249700 }, { rate: 8.75, upTo: Infinity }],
      marriedJointly: [{ rate: 3.35, upTo: 82500 }, { rate: 6.6, upTo: 199450 }, { rate: 7.6, upTo: 304000 }, { rate: 8.75, upTo: Infinity }],
      // Married-separately filers use the undoubled (single) schedule.
      marriedSeparately: [{ rate: 3.35, upTo: 49400 }, { rate: 6.6, upTo: 119700 }, { rate: 7.6, upTo: 249700 }, { rate: 8.75, upTo: Infinity }],
      // Head-of-household thresholds are not published in the source used
      // here; single-filer thresholds stand in and this is disclosed below.
      headOfHousehold: [{ rate: 3.35, upTo: 49400 }, { rate: 6.6, upTo: 119700 }, { rate: 7.6, upTo: 249700 }, { rate: 8.75, upTo: Infinity }],
    },
  },
  VA: { name: 'Virginia', type: 'graduated', bracketsApplyToAllStatuses: true, brackets: [{ rate: 2, upTo: 3000 }, { rate: 3, upTo: 5000 }, { rate: 5, upTo: 17000 }, { rate: 5.75, upTo: Infinity }] },
  WA: { name: 'Washington', type: 'none' },
  WV: { name: 'West Virginia', type: 'graduated', bracketsApplyToAllStatuses: true, brackets: [{ rate: 2.22, upTo: 10000 }, { rate: 2.96, upTo: 25000 }, { rate: 3.33, upTo: 40000 }, { rate: 4.44, upTo: 60000 }, { rate: 4.82, upTo: Infinity }] },
  WI: {
    name: 'Wisconsin', type: 'graduated',
    // Sourced directly from the Wisconsin Department of Revenue's own official
    // rate page (revenue.wi.gov), which explicitly labels this table "2025 tax
    // is" — Wisconsin's true 2026 tax-year figures have not yet been published
    // by the state as of this writing. Using the most recently confirmed
    // official figures rather than the guessed/conflicting 2026 estimates
    // found across secondary sources. Verified against the DOR's own stated
    // cumulative formula ($50,480 single -> $2,089) before use.
    bracketsByStatus: {
      single: [{ rate: 3.5, upTo: 14680 }, { rate: 4.4, upTo: 50480 }, { rate: 5.3, upTo: 323290 }, { rate: 7.65, upTo: Infinity }],
      headOfHousehold: [{ rate: 3.5, upTo: 14680 }, { rate: 4.4, upTo: 50480 }, { rate: 5.3, upTo: 323290 }, { rate: 7.65, upTo: Infinity }],
      marriedJointly: [{ rate: 3.5, upTo: 19580 }, { rate: 4.4, upTo: 67300 }, { rate: 5.3, upTo: 431060 }, { rate: 7.65, upTo: Infinity }],
      marriedSeparately: [{ rate: 3.5, upTo: 9790 }, { rate: 4.4, upTo: 33650 }, { rate: 5.3, upTo: 215530 }, { rate: 7.65, upTo: Infinity }],
    },
    standardDeduction: { single: 0, marriedJointly: 0, headOfHousehold: 0, marriedSeparately: 0 },
    dataVintageNote: "Uses Wisconsin's most recently published brackets (tax year 2025) — the WI Department of Revenue has not yet released final 2026 figures.",
  },
  WY: { name: 'Wyoming', type: 'none' },
  DC: { name: 'Washington DC', type: 'graduated', bracketsApplyToAllStatuses: true, brackets: [{ rate: 4, upTo: 10000 }, { rate: 6, upTo: 40000 }, { rate: 6.5, upTo: 60000 }, { rate: 8.5, upTo: 250000 }, { rate: 9.25, upTo: 500000 }, { rate: 9.75, upTo: 1000000 }, { rate: 10.75, upTo: Infinity }] },
};

function calculateStateTaxFromFederalTaxable(stateCode, taxableIncome, filingStatus) {
  const state = STATE_TAX_2026[stateCode];
  if (!state) throw new Error(`Unrecognized state code: ${stateCode}`);
  if (!(taxableIncome >= 0)) throw new Error('Taxable income cannot be negative.');

  if (state.type === 'none') {
    return { stateName: state.name, stateTax: 0, available: true, note: `${state.name} has no state income tax.` };
  }
  if (state.type === 'flat') {
    const tax = round2(taxableIncome * (state.rate / 100));
    return { stateName: state.name, stateTax: tax, available: true, note: `${state.name} applies a flat ${state.rate}% rate. This is an approximation — it doesn't account for state-specific deductions or exemptions, which could lower the result slightly.` };
  }
  if (state.type === 'flatWithExemption') {
    const taxableAboveExemption = Math.max(0, taxableIncome - state.exemption);
    const tax = round2(taxableAboveExemption * (state.rate / 100));
    return { stateName: state.name, stateTax: tax, available: true, note: `${state.name} applies a flat ${state.rate}% rate only to income above $${state.exemption.toLocaleString()} — income at or below that is untaxed.` };
  }
  if (state.type === 'graduated') {
    // States with filing-status-specific brackets and their own standard deduction (e.g. New York)
    if (state.bracketsByStatus) {
      // Pick the schedule by what brackets actually exist for this status, not
      // by what the standard-deduction table happens to contain. Some states
      // publish filing-status brackets but no separate state deduction.
      const status = state.bracketsByStatus[filingStatus] ? filingStatus : 'single';
      const stateDeduction = (state.standardDeduction && state.standardDeduction[status]) || 0;
      const stateTaxableIncome = Math.max(0, taxableIncome - stateDeduction);
      const brackets = state.bracketsByStatus[status] || state.bracketsByStatus.single;
      let tax = 0, lastCap = 0;
      for (const b of brackets) {
        if (stateTaxableIncome > lastCap) {
          const amt = Math.min(stateTaxableIncome, b.upTo) - lastCap;
          tax += amt * (b.rate / 100);
        }
        lastCap = b.upTo;
        if (stateTaxableIncome <= b.upTo) break;
      }
      let surchargeTax = 0;
      if (state.surcharge) {
        surchargeTax = round2(Math.max(0, stateTaxableIncome - state.surcharge.threshold) * (state.surcharge.rate / 100));
        tax += surchargeTax;
      }
      let note;
      if (state.usesPersonalExemptionsNotDeduction) {
        note = `${state.name} uses its own graduated brackets, with separate bracket structures for single/married-separate filers versus married-jointly/head-of-household filers. ${state.name} uses per-person personal exemptions rather than a standard deduction, which isn't modeled here — the real amount owed is likely somewhat lower.`;
      } else if (stateDeduction > 0) {
        note = `${state.name} uses its own graduated brackets and standard deduction ($${stateDeduction.toLocaleString()} for this filing status), separate from the federal ones above.`;
      } else {
        note = `${state.name} uses its own graduated brackets, with separate thresholds for joint filers.`;
      }
      if (state.headOfHouseholdApproximated && filingStatus === 'headOfHousehold') {
        note += ` Head-of-household thresholds aren't separately modeled for ${state.name} — single-filer thresholds are used, so the real amount may be somewhat lower.`;
      }
      if (state.surcharge && surchargeTax > 0) {
        note += ` Includes an additional ${state.surcharge.rate}% surcharge on income over $${state.surcharge.threshold.toLocaleString()}.`;
      }
      if (state.dataVintageNote) note += ` ${state.dataVintageNote}`;
      return { stateName: state.name, stateTax: round2(tax), available: true, note };
    }
    // Simpler states with one bracket array applied directly to federal taxable income (e.g. Massachusetts)
    let tax = 0, lastCap = 0;
    for (const b of state.brackets) {
      if (taxableIncome > lastCap) {
        const amt = Math.min(taxableIncome, b.upTo) - lastCap;
        tax += amt * (b.rate / 100);
      }
      lastCap = b.upTo;
      if (taxableIncome <= b.upTo) break;
    }
    let simpleNote = `${state.name} uses graduated brackets.`;
    if (state.bracketsApplyToAllStatuses) {
      simpleNote += ` ${state.name} applies the same bracket thresholds to every filing status, so this figure is correct whether you file single or jointly.`;
    } else if (state.usesSingleFilerOnly) {
      simpleNote += ` Uses single-filer bracket thresholds as an approximation regardless of filing status selected above, since married/joint brackets differ in this state — the real amount may vary somewhat if you're not filing single.`;
    }
    return { stateName: state.name, stateTax: round2(tax), available: true, note: simpleNote };
  }
  // pending
  return { stateName: state.name, stateTax: null, available: false, note: `${state.name}'s graduated bracket schedule is still being verified against official sources and isn't available yet. Your federal estimate above is still accurate.` };
}

/**
 * State income tax computed from each state's own starting point.
 *
 * Most states do not tax "federal taxable income": they start from federal
 * adjusted gross income (wages, for the salary calculator) and subtract their
 * OWN deduction or exemption. Applying a state's rates to federal taxable
 * income gives the federal standard deduction to states that don't allow it
 * (understating Illinois tax by about $650 at $100,000 in 2026) and, where the
 * state also subtracts its own deduction, takes a deduction twice
 * (California by about $1,500). The rules below were verified for tax year
 * 2026 against each state's revenue department; states not listed still use
 * the federal-taxable-income approximation and say so in their note.
 */
const FILING_JOINT = (st) => st === 'marriedJointly';
function bracketTax(income, brackets) {
  let tax = 0, last = 0;
  for (const b of brackets) {
    if (income > last) tax += (Math.min(income, b.upTo) - last) * (b.rate / 100);
    last = b.upTo;
    if (income <= b.upTo) break;
  }
  return tax;
}
// Oregon federal tax subtraction: up to $8,750 ($4,375 married filing separately)
// for 2026, reduced in 20% steps as AGI rises through $125,000–$145,000 (single,
// separate) or $250,000–$290,000 (joint, head of household). Oregon DOR
// Publication OR-ESTIMATE 2026 and Publication OR-17.
function oregonFederalSubtractionCap(agi, status) {
  const max = status === 'marriedSeparately' ? 4375 : 8750;
  const joint = status === 'marriedJointly' || status === 'headOfHousehold';
  const start = joint ? 250000 : 125000, step = joint ? 10000 : 5000;
  if (agi < start) return max;
  const steps = Math.floor((agi - start) / step) + 1;
  return Math.max(0, max * (1 - 0.2 * steps));
}
const STATE_WAGE_RULES_2026 = {
  CA: {
    source: 'California Franchise Tax Board, FTB Tax News October 2026 (2026 indexing)',
    compute({ agi, status }) {
      const st = STATE_TAX_2026.CA, s2 = st.bracketsByStatus[status] ? status : 'single';
      const ti = Math.max(0, agi - st.standardDeduction[s2]);
      let tax = bracketTax(ti, st.bracketsByStatus[s2]) + Math.max(0, ti - 1000000) * 0.01;
      const credit = FILING_JOINT(status) ? 316 : 158;
      tax = Math.max(0, tax - credit);
      return { tax, note: `California taxes your income after its own $${st.standardDeduction[s2].toLocaleString()} standard deduction (2026), using the 2026 rate schedule, less the $${credit} personal exemption credit. High earners gradually lose that credit, which isn't modeled; the 1% Mental Health Services Tax over $1 million is included. Does not include California SDI (1.3% of wages in 2026), which is withheld separately.` };
    },
  },
  NY: {
    source: 'New York State Department of Taxation and Finance, 2026 rate schedules',
    compute({ agi, status }) {
      const st = STATE_TAX_2026.NY, s2 = st.bracketsByStatus[status] ? status : 'single';
      const ti = Math.max(0, agi - st.standardDeduction[s2]);
      let tax = bracketTax(ti, st.bracketsByStatus[s2]);
      // Tax benefit recapture (Tax Law 601(d-1)) for single and married-separate
      // filers, per the 2026 IT-2105-I tax computation worksheets. The phase-in
      // fraction is rounded to four decimals, as the worksheets instruct.
      const frac = (x) => Math.round(Math.min(1, Math.max(0, x / 50000)) * 10000) / 10000;
      let recapture = 'none';
      const singleLike = s2 === 'single' || s2 === 'marriedSeparately';
      if (singleLike && agi > 107650 && agi <= 25000000) {
        if (ti <= 215400) {
          const flat = ti * 0.059;
          tax = agi >= 157650 ? flat : tax + (flat - tax) * frac(agi - 107650);
          recapture = 'modeled';
        } else if (ti <= 1077550 && agi > 215400) {
          tax = tax + 567 + 2047 * frac(agi - 215400);
          recapture = 'modeled';
        } else recapture = 'not-modeled';
      } else if (!singleLike && agi > 107650) recapture = 'not-modeled';
      const recNote = recapture === 'modeled'
        ? ' Above $107,650 of income New York withdraws the benefit of its lower brackets (the "tax benefit recapture"); that is included, using the 2026 worksheets.'
        : recapture === 'not-modeled'
          ? ' Above $107,650 of income New York gradually withdraws the benefit of its lower brackets (the "tax benefit recapture"); for this filing status or income that is not modeled yet, so the figure may be somewhat low.'
          : '';
      return { tax, note: `New York taxes your income after its own $${st.standardDeduction[s2].toLocaleString()} standard deduction, using the 2026 brackets.${recNote} New York City and Yonkers residents also pay local income tax, which isn't included.` };
    },
  },
  IL: {
    source: 'Illinois Department of Revenue, Informational Bulletin FY 2026-15',
    compute({ agi, status }) {
      const joint = FILING_JOINT(status);
      const exemption = agi > (joint ? 500000 : 250000) ? 0 : 2925 * (joint ? 2 : 1);
      return { tax: Math.max(0, agi - exemption) * 0.0495, note: `Illinois charges a flat 4.95% on income after a $2,925 personal exemption per person for 2026 (no exemption above $250,000 of income, or $500,000 for joint filers). Illinois does not allow a standard deduction.` };
    },
  },
  MA: {
    source: 'Massachusetts Department of Revenue: tax rates, personal exemptions, and the Social Security/Medicare deduction',
    compute({ agi, status, ficaPaid }) {
      const exemption = status === 'marriedJointly' ? 8800 : status === 'headOfHousehold' ? 6800 : 4400;
      const ficaDeduction = Math.min(2000, Math.max(0, ficaPaid || 0));
      const ti = Math.max(0, agi - exemption - ficaDeduction);
      const tax = ti * 0.05 + Math.max(0, ti - 1107750) * 0.04;
      return { tax, note: `Massachusetts taxes wages at 5% after a $${exemption.toLocaleString()} personal exemption and a deduction for Social Security and Medicare withheld (up to $2,000 per earner), plus a 4% surtax on income above $1,107,750 in 2026.` };
    },
  },
  OR: {
    source: 'Oregon Department of Revenue, Publication OR-ESTIMATE (2026) and OR-17',
    compute({ agi, status, federalIncomeTax }) {
      const st = STATE_TAX_2026.OR, s2 = st.bracketsByStatus[status] ? status : 'single';
      const sd = status === 'marriedJointly' ? 5800 : status === 'headOfHousehold' ? 4650 : 2900;
      const fedSub = Math.min(Math.max(0, federalIncomeTax || 0), oregonFederalSubtractionCap(agi, status));
      const ti = Math.max(0, agi - fedSub - sd);
      let tax = bracketTax(ti, st.bracketsByStatus[s2]);
      const joint = status === 'marriedJointly' || status === 'headOfHousehold';
      const creditAllowed = agi <= (joint ? 200000 : 100000);
      const credit = creditAllowed ? 260 * (status === 'marriedJointly' ? 2 : 1) : 0;
      tax = Math.max(0, tax - credit);
      return { tax, note: `Oregon subtracts up to $${Math.round(fedSub).toLocaleString()} of your federal income tax and a $${sd.toLocaleString()} standard deduction before applying its 2026 rates${credit ? `, then a $${credit} exemption credit` : ' (the exemption credit ends above $' + (joint ? '200,000' : '100,000') + ' of income)'}. Oregon's 0.1% statewide transit tax, Paid Leave Oregon contributions and Portland-area local income taxes aren't included.` };
    },
  },
  AZ: {
    source: 'Arizona Department of Revenue, Form 140 (standard deduction) and 2026 Form 140ES (2.5% rate)',
    compute({ agi, status }) {
      const sd = status === 'marriedJointly' ? 31500 : status === 'headOfHousehold' ? 23625 : 15750;
      return { tax: Math.max(0, agi - sd) * 0.025, note: `Arizona charges a flat 2.5% on income after its standard deduction, which matches the federal one. The latest amount Arizona has published is $${sd.toLocaleString()} (2025); its 2026 estimated-tax worksheet tells filers to use that figure.` };
    },
  },
  PA: {
    source: 'Pennsylvania Department of Revenue: personal income tax rates and PA-40 instructions',
    compute({ agi }) {
      return { tax: agi * 0.0307, note: 'Pennsylvania charges a flat 3.07% on compensation with no standard deduction or personal exemption. Pennsylvania does not let you deduct 401(k) contributions, so wages before those contributions are taxed. Local earned income taxes (often 1% or more) and the Tax Forgiveness credit for low incomes are not included.' };
    },
  },
  NC: {
    source: 'North Carolina Department of Revenue: 2026 withholding instructions and standard deduction',
    compute({ agi, status }) {
      const sd = status === 'marriedJointly' ? 25500 : status === 'headOfHousehold' ? 19125 : 12750;
      return { tax: Math.max(0, agi - sd) * 0.0399, note: `North Carolina charges a flat 3.99% in 2026 on income after its own $${sd.toLocaleString()} standard deduction.` };
    },
  },
  IN: {
    source: 'Indiana Department of Revenue: rates page (2.95% for 2026) and IT-40 instructions (personal exemptions)',
    compute({ agi, status }) {
      const exemption = status === 'marriedJointly' ? 2000 : 1000;
      return { tax: Math.max(0, agi - exemption) * 0.0295, note: `Indiana charges a flat 2.95% in 2026 on income after a $1,000 personal exemption per person ($${exemption.toLocaleString()} here); it has no standard deduction. Dependent exemptions and Indiana's county income tax (roughly 1% to 3%, depending on the county) are not included.` };
    },
  },
  MI: {
    source: 'Michigan Department of Treasury: 2026 rate announcement and 2026 withholding guide (Form 446)',
    compute({ agi, status }) {
      const exemption = 5900 * (status === 'marriedJointly' ? 2 : 1);
      return { tax: Math.max(0, agi - exemption) * 0.0425, note: `Michigan charges a flat 4.25% in 2026 on income after a $5,900 personal exemption per person ($${exemption.toLocaleString()} here). Dependent exemptions and city income taxes (Detroit 2.4% for residents, other cities usually 1%) are not included.` };
    },
  },
  GA: {
    source: 'Georgia Department of Revenue: 2026 income tax changes and 2026 Employer\'s Withholding Tax Guide',
    compute({ agi, status }) {
      const sd = status === 'marriedJointly' ? 30000 : 15000;
      return { tax: Math.max(0, agi - sd) * 0.0499, note: `Georgia charges a flat 4.99% in 2026 on income after its $${sd.toLocaleString()} standard deduction (raised for 2026). The $5,000-per-dependent deduction is not included.` };
    },
  },
  VA: {
    source: 'Virginia Department of Taxation: deductions page, New Virginia Tax Laws, and 2026 Form 760 instructions',
    compute({ agi, status }) {
      const joint = status === 'marriedJointly';
      const sd = joint ? 17500 : 8750, exemptions = 930 * (joint ? 2 : 1);
      const ti = Math.max(0, agi - sd - exemptions);
      return { tax: bracketTax(ti, STATE_TAX_2026.VA.brackets), note: `Virginia taxes income after its $${sd.toLocaleString()} standard deduction and a $930 personal exemption per person, using rates from 2% up to 5.75% above $17,000 (the same brackets for every filing status). Dependent exemptions are not included.` };
    },
  },
  KY: {
    source: 'Kentucky Department of Revenue: 2026 standard deduction announcement and TY2026 e-file handbook (3.5%)',
    compute({ agi }) {
      return { tax: Math.max(0, agi - 3360) * 0.035, note: 'Kentucky charges a flat 3.5% in 2026 on income after its $3,360 standard deduction (one deduction is used here; married couples who file separately on a combined return can each take one). City and county occupational license taxes, common in Kentucky, are not included.' };
    },
  },
  NJ: {
    source: 'New Jersey Division of Taxation: NJ-1040 tax rate schedules (2020 and after) and exemptions page',
    compute({ agi, status }) {
      const st = STATE_TAX_2026.NJ, s2 = st.bracketsByStatus[status] ? status : 'single';
      const exemption = status === 'marriedJointly' ? 2000 : 1000;
      const ti = Math.max(0, agi - exemption);
      return { tax: bracketTax(ti, st.bracketsByStatus[s2]), note: `New Jersey has no standard deduction: it taxes income after a $1,000 personal exemption per person (${exemption.toLocaleString()} here), at rates from 1.4% to 10.75${s2 === 'single' || s2 === 'marriedSeparately' ? '% (single schedule)' : '% (joint and head-of-household schedule)'}. Dependent exemptions ($1,500 each) are not included.` };
    },
  },
  MN: {
    source: 'Minnesota Department of Revenue: 2026 brackets and standard deduction (press release, December 16, 2025) and 2026 inflation-adjusted amounts',
    compute({ agi, status }) {
      const st = STATE_TAX_2026.MN, s2 = st.bracketsByStatus[status] ? status : 'single';
      const sd = st.standardDeduction[s2];
      const limit = s2 === 'marriedSeparately' ? 122200 : 244400;
      const ti = Math.max(0, agi - sd);
      const over = agi > limit;
      return { tax: bracketTax(ti, st.bracketsByStatus[s2]), note: `Minnesota taxes income after its own ${sd.toLocaleString()} standard deduction (2026), using its 2026 brackets from 5.35% to 9.85%.${over ? ` Above ${limit.toLocaleString()} of income Minnesota reduces the standard deduction; that reduction isn't modeled yet, so this figure may be somewhat low.` : ''} The $5,300 dependent exemption is not included.` };
    },
  },
  CO: {
    source: 'Colorado Department of Revenue: Individual Income Tax Guide (flat 4.40% of federal taxable income)',
    compute({ federalTaxable }) {
      return { tax: Math.max(0, federalTaxable || 0) * 0.044, note: 'Colorado starts from federal taxable income (after the federal standard deduction) and applies a flat 4.40%. Colorado additions and subtractions, such as the pension and Social Security subtraction, and Denver and Aurora occupational privilege taxes are not included.' };
    },
  },
  SC: {
    source: 'South Carolina Department of Revenue, SC Information Letter #26-20 (Act 110 of 2026)',
    compute({ agi, status }) {
      const p = status === 'marriedJointly' ? [30000, 80000, 110000] : status === 'headOfHousehold' ? [22500, 60000, 82500] : [15000, 40000, 55000];
      const reduction = agi > p[1] ? Math.floor(Math.min(p[0], p[0] * (agi - p[1]) / p[2]) / 10) * 10 : 0;
      const sciad = Math.max(0, p[0] - reduction);
      const ti = Math.max(0, agi - sciad);
      const tax = ti < 30000 ? ti * 0.0199 : ti * 0.0521 - 966;
      return { tax, note: `From 2026 South Carolina starts from federal AGI and subtracts its own South Carolina Income Adjusted Deduction (${sciad.toLocaleString()} here; it phases out as income rises), then taxes 1.99% below $30,000 and 5.21% minus $966 above (Act 110 of 2026).` };
    },
  },
  ND: {
    source: 'North Dakota Office of State Tax Commissioner, 2026 Form ND-1ES tax rate schedules',
    compute({ federalTaxable, status }) {
      const t = { single: [49575, 250400], marriedJointly: [82800, 304850], marriedSeparately: [41400, 152425], headOfHousehold: [66400, 277600] }[status] || [49575, 250400];
      const ti = Math.max(0, federalTaxable || 0);
      return { tax: bracketTax(ti, [{ rate: 0, upTo: t[0] }, { rate: 1.95, upTo: t[1] }, { rate: 2.5, upTo: Infinity }]), note: `North Dakota starts from federal taxable income: 0% up to ${t[0].toLocaleString()}, 1.95% up to ${t[1].toLocaleString()} and 2.5% above (2026 schedule for this filing status).` };
    },
  },
  IA: {
    source: 'Iowa Department of Revenue: 2026 rate announcement (October 21, 2025) and 2026 IA 1040ES worksheet',
    compute({ federalTaxable }) {
      return { tax: Math.max(0, federalTaxable || 0) * 0.038, note: 'Iowa starts from federal taxable income and applies a flat 3.8% in 2026. Iowa modifications (for example, retirement income is exempt) and school district surtaxes are not included.' };
    },
  },
  ID: {
    source: 'Idaho State Tax Commission: individual income tax rate schedule and Idaho Code 63-3024 (5.3%)',
    compute({ federalTaxable, status }) {
      const zero = status === 'marriedJointly' ? 9622 : 4811;
      return { tax: Math.max(0, (federalTaxable || 0) - zero) * 0.053, note: `Idaho starts from federal taxable income and charges 5.3% above the first ${zero.toLocaleString()}, which is taxed at 0%. That 0% amount is Idaho's latest published figure (2025); the 2026 amount is indexed and slightly higher, so this may overstate tax by a few dollars. The $10 grocery credit per person is not included.` };
    },
  },
  MT: {
    source: 'Montana Department of Revenue: HB 337 2026–2027 individual income tax changes',
    compute({ federalTaxable, status }) {
      const cut = status === 'marriedJointly' ? 95000 : status === 'headOfHousehold' ? 71250 : 47500;
      return { tax: bracketTax(Math.max(0, federalTaxable || 0), [{ rate: 4.7, upTo: cut }, { rate: 5.65, upTo: Infinity }]), note: `Montana starts from federal taxable income and charges 4.7% up to ${cut.toLocaleString()} and 5.65% above in 2026 (long-term capital gains have lower rates, not modeled).` };
    },
  },
  OH: {
    source: 'Ohio Department of Taxation: 2026 IT 1040 instructions (draft, subject to change until January 2027)',
    compute({ agi, status }) {
      const n = status === 'marriedJointly' ? 2 : 1;
      const per = agi >= 500000 ? 0 : agi > 80000 ? 1900 : agi > 40000 ? 2150 : 2400;
      const exemptions = per * n;
      const ti = Math.max(0, agi - exemptions);
      let tax = ti > 26050 ? 332 + (ti - 26050) * 0.0275 : 0;
      const exemptionCredit = ti < 30000 ? 20 * n : 0;
      tax = Math.max(0, tax - exemptionCredit);
      let jointCredit = 0;
      if (n === 2 && agi < 500000) {
        const pct = ti <= 25000 ? 0.2 : ti <= 50000 ? 0.15 : ti <= 75000 ? 0.1 : 0.05;
        jointCredit = Math.min(650, tax * pct);
        tax -= jointCredit;
      }
      return { tax, note: `Ohio taxes income after a $${per.toLocaleString()} personal exemption per person (it depends on income): nothing on the first $26,050, then $332 plus 2.75% above that in 2026${exemptionCredit ? `, less a $${exemptionCredit} exemption credit` : ''}${jointCredit ? `, less the joint filing credit (assuming both spouses have at least $500 of wages)` : ''}. Based on Ohio's draft 2026 instructions. School district and municipal income taxes (often 1% to 2.5%) are not included.` };
    },
  },
};

/**
 * calculateStateTax(stateCode, federalTaxableIncome, filingStatus, opts)
 * opts.grossIncome (federal AGI; wages for the salary calculator) switches on
 * the verified per-state computation where one exists. opts.federalIncomeTax
 * (Oregon's subtraction) and opts.ficaPaid (Massachusetts deduction) refine it.
 * Without opts, or for states not yet verified, the original approximation
 * from federal taxable income is used and the note says so.
 */
function calculateStateTax(stateCode, taxableIncome, filingStatus, opts) {
  const rule = STATE_WAGE_RULES_2026[stateCode];
  const agi = opts && Number.isFinite(opts.grossIncome) ? opts.grossIncome : null;
  if (rule && agi !== null) {
    if (!(agi >= 0)) throw new Error('Income cannot be negative.');
    const r = rule.compute({ agi, status: filingStatus, federalIncomeTax: opts.federalIncomeTax, ficaPaid: opts.ficaPaid, federalTaxable: taxableIncome });
    return { stateName: STATE_TAX_2026[stateCode].name, stateTax: round2(r.tax), available: true, note: r.note, method: 'state-rules-2026', source: rule.source };
  }
  const res = calculateStateTaxFromFederalTaxable(stateCode, taxableIncome, filingStatus);
  if (res.available && res.stateTax > 0 && agi !== null) {
    res.note += ' Estimated by applying the rates to federal taxable income; this state\'s own deductions and exemptions are still being verified, so the figure is approximate.';
    res.method = 'federal-taxable-approximation';
  }
  return res;
}

// ---------------------------------------------------------------------

/**
 * Canadian provincial / territorial income tax, 2026 and 2027.
 *
 * Source for every figure outside Quebec: Canada Revenue Agency, T4127
 * Payroll Deductions Formulas, 124th edition (effective January 1, 2027):
 *   - Table 8.1  (2027) and Table 8.22 (2026): brackets and rates
 *   - Table 8.2  (2027) and Table 8.23 (2026): provincial basic personal
 *     amounts, Ontario surtax thresholds (V1), Ontario reduction (S2),
 *     British Columbia reduction (S2)
 *   - Chapter 4 formulas: K1P = lowest provincial rate x basic personal
 *     amount; Ontario surtax V1; Ontario Health Premium V2; Ontario and
 *     British Columbia tax reductions (factor S); Manitoba BPAMB; Yukon
 *     BPAYT = federal BPA.
 * canada.ca/en/revenue-agency/services/forms-publications/payroll/
 *   t4127-payroll-deductions-formulas/t4127-jan.html
 *
 * The calculation follows CRA's annual formula structure:
 *   basic provincial tax  = bracket tax - (lowest rate x basic personal amount)
 *   Ontario:   + surtax (V1) - Ontario tax reduction (S) + Health Premium (V2)
 *   BC:        - BC tax reduction (S)
 * Not included (stated on the page): credits other than the basic personal
 * amount (for example the CPP/EI contribution credits, age, spouse,
 * dependants), Alberta's supplemental credit (which needs those credits),
 * and Ontario's per-dependant reduction amount.
 *
 * Manitoba 2026: Table 8.23 marks Manitoba's amount as not indexed ("-") and
 * the 2027 formula uses $15,780 with the same $200,000-$400,000 phase-out,
 * so 2026 uses the same frozen figures.
 *
 * Quebec is administered by Revenu Quebec on its own tax base. Its 2026
 * figures were verified against Revenu Quebec and the Quebec Ministry of
 * Finance. Its 2027 figures (thresholds indexed 3.15%, rates unchanged,
 * Basic Personal Amount $19,549) are from Revenu Quebec, "Principal Changes
 * for 2027":
 * https://www.revenuquebec.ca/en/businesses/source-deductions-and-employer-contributions/employers-principal-changes-for-2027/
 */
const ONTARIO_HEALTH_PREMIUM = [ // T4127 V2: [from, to, base, rate, cap]
  [20000, 36000, 0, 0.06, 300], [36000, 48000, 300, 0.06, 450], [48000, 72000, 450, 0.25, 600],
  [72000, 200000, 600, 0.25, 750], [200000, Infinity, 750, 0.25, 900],
];
const BC_REDUCTION_LOWER = 25570, BC_REDUCTION_RATE = 0.0356;

const pb = (rates, thresholds) => rates.map((rate, i) => ({ rate, upTo: i + 1 < thresholds.length ? thresholds[i + 1] : Infinity }));
const QUEBEC_2026 = {
  name: 'Quebec', type: 'graduated', hasOwnBPACredit: true,
  brackets: [{ rate: 14, upTo: 54345 }, { rate: 19, upTo: 108680 }, { rate: 24, upTo: 132245 }, { rate: 25.75, upTo: Infinity }],
  bpaAmount: 18952,
  bpaCreditRate: 0.14,
};
// Source: https://www.revenuquebec.ca/en/businesses/source-deductions-and-employer-contributions/employers-principal-changes-for-2027/
const QUEBEC_2027 = {
  name: 'Quebec', type: 'graduated', hasOwnBPACredit: true,
  brackets: [{ rate: 14, upTo: 56055 }, { rate: 19, upTo: 112105 }, { rate: 24, upTo: 136410 }, { rate: 25.75, upTo: Infinity }],
  bpaAmount: 19549,
  bpaCreditRate: 0.14,
};

const PROVINCE_TAX_2026 = {
  AB: { name: 'Alberta', brackets: pb([8, 10, 12, 13, 14, 15], [0, 61200, 154259, 185111, 246813, 370220]), bpa: 22769 },
  BC: { name: 'British Columbia', brackets: pb([5.6, 7.7, 10.5, 12.29, 14.7, 16.8, 20.5], [0, 50363, 100728, 115648, 140430, 190405, 265545]), bpa: 13216, bcReduction: { s2: 575, upper: 41722 } },
  MB: { name: 'Manitoba', brackets: pb([10.8, 12.75, 17.4], [0, 47000, 100000]), bpa: 'MB' },
  NB: { name: 'New Brunswick', brackets: pb([9.4, 14, 16, 19.5], [0, 52333, 104666, 193861]), bpa: 13664 },
  NL: { name: 'Newfoundland and Labrador', brackets: pb([8.7, 14.5, 15.8, 17.8, 19.8, 20.8, 21.3, 21.8], [0, 44678, 89354, 159528, 223340, 285319, 570638, 1141275]), bpa: 13094 },
  NS: { name: 'Nova Scotia', brackets: pb([8.79, 14.95, 16.67, 17.5, 21], [0, 30995, 61991, 97417, 157124]), bpa: 11932 },
  NT: { name: 'Northwest Territories', brackets: pb([5.9, 8.6, 12.2, 14.05], [0, 53003, 106009, 172346]), bpa: 18198 },
  NU: { name: 'Nunavut', brackets: pb([4, 7, 9, 11.5], [0, 55801, 111602, 181439]), bpa: 19659 },
  ON: { name: 'Ontario', brackets: pb([5.05, 9.15, 11.16, 12.16, 13.16], [0, 53891, 107785, 150000, 220000]), bpa: 12989, ontario: { surtax1: 5818, surtax2: 7446, s2: 300 } },
  PE: { name: 'Prince Edward Island', brackets: pb([9.5, 13.47, 16.6, 17.62, 19, 20], [0, 33928, 65820, 106890, 142520, 200000]), bpa: 15000 },
  QC: QUEBEC_2026,
  SK: { name: 'Saskatchewan', brackets: pb([10.5, 12.5, 14.5], [0, 54532, 155805]), bpa: 20381 },
  YT: { name: 'Yukon', brackets: pb([6.4, 9, 10.9, 12.8, 15], [0, 58523, 117045, 181440, 500000]), bpa: 'FEDERAL' },
};

const PROVINCE_TAX_2027 = {
  AB: { name: 'Alberta', brackets: pb([8, 10, 12, 13, 14, 15], [0, 62424, 157344, 188813, 251750, 377625]), bpa: 23225 },
  BC: { name: 'British Columbia', brackets: pb([5.6, 7.7, 10.5, 12.29, 14.7, 16.8, 20.5], [0, 50363, 100728, 115648, 140430, 190405, 265545]), bpa: 13216, bcReduction: { s2: 690, upper: 44952 } },
  MB: { name: 'Manitoba', brackets: pb([10.8, 12.75, 17.4], [0, 47000, 100000]), bpa: 'MB' },
  NB: { name: 'New Brunswick', brackets: pb([9.4, 14, 16, 19.5], [0, 53693, 107388, 198902]), bpa: 14019 },
  NL: { name: 'Newfoundland and Labrador', brackets: pb([8.7, 14.5, 15.8, 17.8, 19.8, 20.8, 21.3, 21.8], [0, 46152, 92303, 164792, 230710, 294734, 589469, 1178938]), bpa: 15495 },
  NS: { name: 'Nova Scotia', brackets: pb([8.79, 14.95, 16.67, 17.5, 21], [0, 32080, 64160, 100827, 162624]), bpa: 12350 },
  NT: { name: 'Northwest Territories', brackets: pb([5.9, 8.6, 12.2, 14.05], [0, 54381, 108765, 176827]), bpa: 18672 },
  NU: { name: 'Nunavut', brackets: pb([4, 7, 9, 11.5], [0, 57252, 114503, 186156]), bpa: 20170 },
  ON: { name: 'Ontario', brackets: pb([5.05, 9.15, 11.16, 12.16, 13.16], [0, 55023, 110049, 150000, 220000]), bpa: 13261, ontario: { surtax1: 5940, surtax2: 7603, s2: 306 } },
  PE: { name: 'Prince Edward Island', brackets: pb([9.5, 13.47, 16.6, 17.62, 19, 20], [0, 33928, 65820, 106890, 142520, 200000]), bpa: 15000 },
  QC: QUEBEC_2027,
  SK: { name: 'Saskatchewan', brackets: pb([10.5, 12.5, 14.5], [0, 55950, 159856]), bpa: 21411 },
  YT: { name: 'Yukon', brackets: pb([6.4, 9, 10.9, 12.8, 15], [0, 60044, 120088, 186157, 500000]), bpa: 'FEDERAL' },
};
const PROVINCE_TAX_BY_YEAR = { 2026: PROVINCE_TAX_2026, 2027: PROVINCE_TAX_2027 };

function provincialBracketTax(brackets, income) {
  let tax = 0, lower = 0;
  for (const b of brackets) {
    if (income > lower) tax += (Math.min(income, b.upTo) - lower) * (b.rate / 100);
    lower = b.upTo;
    if (income <= b.upTo) break;
  }
  return tax;
}

function provincialBasicPersonalAmount(province, income, taxYear) {
  if (province.bpa === 'FEDERAL') return calculateCRABasicPersonalAmount(income, taxYear);
  if (province.bpa === 'MB') {
    if (income <= 200000) return 15780;
    if (income >= 400000) return 0;
    return round2(15780 - (income - 200000) * (15780 / 200000));
  }
  return province.bpa;
}

function getProvinceTaxStatus(provinceCode, taxableIncome, taxYear) {
  const year = resolveTaxYear(taxYear === undefined ? 2026 : taxYear);
  const province = PROVINCE_TAX_BY_YEAR[year][provinceCode];
  if (!province) throw new Error(`Unrecognized province code: ${provinceCode}`);
  if (!(taxableIncome >= 0)) throw new Error('Taxable income cannot be negative.');
  const A = taxableIncome;

  if (province.hasOwnBPACredit) { // Quebec
    const bpaCredit = round2(province.bpaAmount * province.bpaCreditRate);
    const tax = Math.max(0, provincialBracketTax(province.brackets, A) - bpaCredit);
    return {
      provinceName: province.name, available: true, provinceTax: round2(tax), taxYear: year,
      note: `Quebec's official ${year} bracket rates and Basic Personal Amount ($${province.bpaAmount.toLocaleString()} credit), from Revenu Québec${year === 2026 ? ' and the Quebec Ministry of Finance' : ''}. Quebec's other provincial credits and the QPP/QPIP payroll deductions are not included.`,
    };
  }

  const lowestRate = province.brackets[0].rate / 100;
  const bracketTax = provincialBracketTax(province.brackets, A);
  const bpa = provincialBasicPersonalAmount(province, A, year);
  const bpaCredit = lowestRate * bpa;
  const basicTax = Math.max(0, bracketTax - bpaCredit); // CRA "T4"

  let surtax = 0, reduction = 0, healthPremium = 0;
  if (province.ontario) {
    const o = province.ontario;
    if (basicTax > o.surtax1) surtax += 0.20 * (basicTax - o.surtax1);
    if (basicTax > o.surtax2) surtax += 0.36 * (basicTax - o.surtax2);
    reduction = Math.max(0, Math.min(basicTax + surtax, 2 * o.s2 - (basicTax + surtax)));
    for (const [from, to, base, rate, cap] of ONTARIO_HEALTH_PREMIUM) {
      if (A > from && A <= to) { healthPremium = Math.min(cap, base + rate * (A - from)); break; }
    }
  }
  if (province.bcReduction) {
    const { s2, upper } = province.bcReduction;
    let s = 0;
    if (A <= BC_REDUCTION_LOWER) s = s2;
    else if (A <= upper) s = Math.max(0, s2 - (A - BC_REDUCTION_LOWER) * BC_REDUCTION_RATE);
    reduction = Math.min(basicTax, s);
  }

  const tax = Math.max(0, basicTax + surtax - reduction) + healthPremium;
  const parts = [`a basic personal amount of $${Math.round(bpa).toLocaleString('en-CA')} (credit $${round2(bpaCredit).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`];
  if (surtax > 0) parts.push(`an Ontario surtax of $${round2(surtax).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  if (reduction > 0) parts.push(`a ${province.name} tax reduction of $${round2(reduction).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  if (healthPremium > 0) parts.push(`an Ontario Health Premium of $${round2(healthPremium).toLocaleString('en-CA', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  return {
    provinceName: province.name, available: true, taxYear: year,
    provinceTax: round2(tax),
    breakdown: { bracketTax: round2(bracketTax), basicPersonalAmount: round2(bpa), bpaCredit: round2(bpaCredit), surtax: round2(surtax), reduction: round2(reduction), healthPremium: round2(healthPremium) },
    note: `${province.name}'s official ${year} rates (Canada Revenue Agency), including ${parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0]}. Other provincial credits (CPP/EI contributions, age, spouse, dependants) are not included, so your actual tax may be slightly lower.`,
  };
}


/**
 * RRSP tax refund.
 *
 * The refund from an RRSP deduction is the difference between the tax owed
 * without it and with it, federal plus provincial, using the same CRA engines
 * as the Canada tax calculator (so it inherits their limitations: only the
 * basic personal amount credit is modelled).
 *
 * Deduction limits (CRA, "How contributions affect your RRSP deduction
 * limit" and "MP, DB, RRSP, DPSP, ALDA, TFSA limits, YMPE and the YAMPE",
 * both checked 2026-12-10): new room for a year is the lesser of 18% of the
 * previous year's earned income and that year's RRSP dollar limit, minus any
 * pension adjustment, plus unused room carried forward. Contributions above
 * the deduction limit can't be deducted, and the part more than $2,000 over
 * it is taxed at 1% a month. Contributions made up to March 1, 2027 can be
 * deducted on the 2026 return.
 */
const RRSP_DOLLAR_LIMITS = { 2025: 32490, 2026: 33810, 2027: 35390, 2028: 36390 };

function canadaTotalIncomeTax(grossIncome, deductions, province, taxYear) {
  const fed = calculateFederalIncomeTaxCRA({ grossIncome, additionalDeductions: deductions, taxYear, applyQuebecAbatement: province === 'QC' });
  const prov = getProvinceTaxStatus(province, fed.taxableIncome, taxYear);
  return { federal: fed.netTax, provincial: prov.provinceTax || 0, total: round2(fed.netTax + (prov.provinceTax || 0)), taxableIncome: fed.taxableIncome };
}

function calculateRRSPRefund(input) {
  const { income, contribution, province, otherDeductions = 0 } = input;
  const taxYear = resolveTaxYear(input.taxYear);
  const deductionLimit = input.deductionLimit === undefined || input.deductionLimit === null || input.deductionLimit === '' ? null : Number(input.deductionLimit);
  if (!(income >= 0) || !Number.isFinite(income)) throw new Error('Enter your income for the year.');
  if (!(contribution > 0) || !Number.isFinite(contribution)) throw new Error('Enter an RRSP contribution greater than zero.');
  if (!(otherDeductions >= 0)) throw new Error('Other deductions cannot be negative.');
  if (deductionLimit !== null && !(deductionLimit >= 0)) throw new Error('Your RRSP deduction limit cannot be negative.');
  if (!PROVINCE_TAX_BY_YEAR[taxYear][province]) throw new Error('Choose your province or territory.');

  const maxUseful = Math.max(0, income - otherDeductions);
  let deducted = contribution;
  if (deductionLimit !== null) deducted = Math.min(deducted, deductionLimit);
  const cappedByIncome = deducted > maxUseful;
  deducted = Math.min(deducted, maxUseful);

  const before = canadaTotalIncomeTax(income, otherDeductions, province, taxYear);
  const after = canadaTotalIncomeTax(income, otherDeductions + deducted, province, taxYear);
  const refund = round2(before.total - after.total);

  // Tax on the next $1,000 of income: the rate this deduction is saving at the top.
  const step = Math.min(1000, before.taxableIncome) || 0;
  const below = step > 0 ? canadaTotalIncomeTax(income, otherDeductions + step, province, taxYear) : before;
  const topMarginalRatePercent = step > 0 ? round2((before.total - below.total) / step * 100) : 0;

  const excess = deductionLimit !== null ? Math.max(0, contribution - deductionLimit) : 0;
  const penalisedExcess = Math.max(0, excess - 2000);
  const nextYear = taxYear + 1;
  const nextLimit = RRSP_DOLLAR_LIMITS[nextYear];

  return {
    taxYear, province,
    contribution: round2(contribution),
    deducted: round2(deducted),
    refund,
    refundRatePercent: deducted > 0 ? round2(refund / deducted * 100) : 0,
    topMarginalRatePercent,
    federalSaving: round2(before.federal - after.federal),
    provincialSaving: round2(before.provincial - after.provincial),
    taxBefore: before.total, taxAfter: after.total,
    netCost: round2(contribution - refund),
    cappedByIncome,
    excessContribution: round2(excess),
    monthlyPenaltyOnExcess: round2(penalisedExcess * 0.01),
    // Room earned for next year if this year's income is all earned income
    // (salary, self-employment). Ignores any pension adjustment.
    nextYear,
    roomEarnedForNextYear: nextLimit ? round2(Math.min(income * 0.18, nextLimit)) : null,
    nextYearDollarLimit: nextLimit || null,
  };
}

/**
 * TFSA vs RRSP.
 *
 * Compares the same amount of pre-tax income saved two ways:
 *  - RRSP: the whole amount goes in (the deduction refunds the tax on it),
 *    grows, and is taxed as income when withdrawn.
 *  - TFSA: the amount minus the tax on it goes in, grows, and comes out tax-free.
 * The tax now is the exact RRSP refund from calculateRRSPRefund. The tax later
 * is the extra tax from adding equal yearly withdrawals to the user's other
 * retirement income, using this year's CRA rates in today's dollars (so the
 * return is a real, after-inflation return and brackets are assumed indexed).
 * Not modelled: OAS recovery tax, GIS and other income-tested benefits, the
 * pension income and age credits, and growth during the withdrawal years
 * (which affects both accounts equally in real terms).
 * TFSA annual dollar limits: CRA limits table, checked 2026-12-10.
 */
const TFSA_DOLLAR_LIMITS = { 2025: 7000, 2026: 7000, 2027: 7500 };

function calculateTfsaVsRrsp(input) {
  const { income, amount, province, years, realReturnPercent, retirementIncome, withdrawalYears } = input;
  const taxYear = resolveTaxYear(input.taxYear);
  if (!(years >= 0 && years <= 70)) throw new Error('Enter years until retirement between 0 and 70.');
  if (!(realReturnPercent > -10 && realReturnPercent < 20)) throw new Error('Enter an annual return between -10% and 20%.');
  if (!(retirementIncome >= 0)) throw new Error('Enter your other retirement income (0 if none).');
  if (!(withdrawalYears >= 1 && withdrawalYears <= 50 && Number.isInteger(withdrawalYears))) throw new Error('Enter the number of years you will withdraw over, from 1 to 50.');

  const refund = calculateRRSPRefund({ income, contribution: amount, province, taxYear });
  const growth = Math.pow(1 + realReturnPercent / 100, years);

  const rrspContribution = amount;
  const tfsaContribution = round2(amount - refund.refund);
  const rrspValue = round2(rrspContribution * growth);
  const tfsaValue = round2(tfsaContribution * growth);

  const annual = rrspValue / withdrawalYears;
  const base = canadaTotalIncomeTax(retirementIncome, 0, province, taxYear).total;
  const withW = canadaTotalIncomeTax(retirementIncome + annual, 0, province, taxYear).total;
  const rrspTax = round2((withW - base) * withdrawalYears);
  const rrspAfterTax = round2(rrspValue - rrspTax);

  const taxRateNowPercent = amount > 0 ? round2(refund.refund / amount * 100) : 0;
  const taxRateLaterPercent = rrspValue > 0 ? round2(rrspTax / rrspValue * 100) : 0;
  const difference = round2(rrspAfterTax - tfsaValue);
  const winner = Math.abs(difference) < 0.5 ? 'tie' : (difference > 0 ? 'RRSP' : 'TFSA');

  return {
    taxYear, province, winner, difference,
    rrspContribution: round2(rrspContribution), tfsaContribution,
    rrspValue, tfsaValue, rrspTax, rrspAfterTax,
    taxRateNowPercent, taxRateLaterPercent,
    annualWithdrawal: round2(annual),
    deductedNow: refund.deducted,
    tfsaLimit: TFSA_DOLLAR_LIMITS[taxYear] || null,
    rrspLimit: RRSP_DOLLAR_LIMITS[taxYear] || null,
  };
}


// ---------------------------------------------------------------------

/**
 * US Payroll Taxes (FICA) — 2026.
 * Verified across 8 independent CPA/payroll-provider sources, all agreeing
 * exactly: Social Security wage base $184,500, rate 6.2%; Medicare 1.45%
 * uncapped; Additional Medicare Tax 0.9% above filing-status-specific
 * thresholds. Cross-checked the wage-base × rate math directly.
 */
const FICA_2026 = {
  socialSecurityRate: 6.2,
  socialSecurityWageBase: 184500,
  medicareRate: 1.45,
  additionalMedicareRate: 0.9,
  additionalMedicareThreshold: { single: 200000, marriedJointly: 250000, headOfHousehold: 200000, marriedSeparately: 125000 },
};

// 2027: SSA contribution and benefit base $192,300 (ssa.gov/oact/cola/cbb.html,
// announced 14 Oct 2026). Rates and Additional Medicare thresholds are set by
// statute and not indexed, so they carry over unchanged.
const FICA_2027 = Object.assign({}, FICA_2026, { socialSecurityWageBase: 192300 });
const FICA_BY_YEAR = { 2026: FICA_2026, 2027: FICA_2027 };

function calculateFICA(grossIncome, filingStatus = 'single', taxYear) {
  if (!(grossIncome >= 0)) throw new Error('Gross income cannot be negative.');
  const F = FICA_BY_YEAR[resolveTaxYear(taxYear)];
  const socialSecurityTax = round2(Math.min(grossIncome, F.socialSecurityWageBase) * (F.socialSecurityRate / 100));
  const medicareTax = round2(grossIncome * (F.medicareRate / 100));
  const threshold = F.additionalMedicareThreshold[filingStatus] !== undefined ? F.additionalMedicareThreshold[filingStatus] : F.additionalMedicareThreshold.single;
  const additionalMedicareTax = round2(Math.max(0, grossIncome - threshold) * (F.additionalMedicareRate / 100));
  const totalFICA = round2(socialSecurityTax + medicareTax + additionalMedicareTax);
  return { socialSecurityTax, medicareTax, additionalMedicareTax, totalFICA };
}

/**
 * Canada Payroll Deductions (CPP + EI) — 2026.
 * Verified across 7 independent sources, all agreeing exactly: CPP1 5.95%
 * on earnings $3,500-$74,600 (max $4,230.45), CPP2 4.00% on $74,600-$85,000
 * (max $416.00), EI 1.63% up to $68,900 (max $1,123.07). Cross-checked the
 * CPP1 and CPP2 max-contribution math directly against the stated caps.
 * Quebec uses its own QPP/QPIP system with different rates — not this one.
 */
const CPP_EI_2026 = {
  cpp1Rate: 5.95, cpp1BasicExemption: 3500, cpp1Ceiling: 74600, cpp1Max: 4230.45,
  cpp2Rate: 4.00, cpp2Ceiling: 85000, cpp2Max: 416.00,
  eiRate: 1.63, eiCeiling: 68900, eiMax: 1123.07,
};

/**
 * 2027 — read directly from CRA payroll pages (dated 2026-11-09) and the ESDC
 * EI notice (2026-10-27): CPP 5.75% on $3,500–$76,700 (max $4,209.00 —
 * 73,200 × 5.75% checks exactly); CPP2 4% on $76,700–$87,400 (max $428.00);
 * EI 1.64% up to $70,800 (max $1,161.12). Note the CPP rate is LOWER than
 * 2026's 5.95% — that is what the CRA publishes, and its own maximum confirms it.
 */
const CPP_EI_2027 = {
  cpp1Rate: 5.75, cpp1BasicExemption: 3500, cpp1Ceiling: 76700, cpp1Max: 4209.00,
  cpp2Rate: 4.00, cpp2Ceiling: 87400, cpp2Max: 428.00,
  eiRate: 1.64, eiCeiling: 70800, eiMax: 1161.12,
};
const CPP_EI_BY_YEAR = { 2026: CPP_EI_2026, 2027: CPP_EI_2027 };

function calculateCPPEI(grossIncome, isQuebec = false, taxYear) {
  if (!(grossIncome >= 0)) throw new Error('Gross income cannot be negative.');
  if (isQuebec) {
    return { available: false, note: 'Quebec uses its own QPP and QPIP system with different rates instead of CPP/EI — not calculated here.' };
  }
  const c = CPP_EI_BY_YEAR[resolveTaxYear(taxYear)];
  const cpp1PensionableEarnings = Math.max(0, Math.min(grossIncome, c.cpp1Ceiling) - c.cpp1BasicExemption);
  const cpp1 = round2(Math.min(cpp1PensionableEarnings * (c.cpp1Rate / 100), c.cpp1Max));
  const cpp2Earnings = Math.max(0, Math.min(grossIncome, c.cpp2Ceiling) - c.cpp1Ceiling);
  const cpp2 = round2(Math.min(cpp2Earnings * (c.cpp2Rate / 100), c.cpp2Max));
  const ei = round2(Math.min(grossIncome, c.eiCeiling) * (c.eiRate / 100));
  const totalCPPEI = round2(cpp1 + cpp2 + ei);
  return { available: true, cpp1, cpp2, ei, totalCPPEI };
}

// ---------------------------------------------------------------------

/**
 * Debt Payoff Calculator.
 * Given a balance, APR, and a fixed monthly payment, solves for how many
 * months to pay it off and the total interest paid — the mathematical
 * inverse of the standard loan-payment formula (which instead solves for
 * payment given a known term). Derived from the amortization identity:
 *   payment = P*r*(1+r)^n / ((1+r)^n - 1)
 * Solving for n:
 *   n = log(payment / (payment - P*r)) / log(1+r)
 * This requires payment > P*r (monthly interest accrued) — otherwise the
 * balance never shrinks and payoff is mathematically impossible, which is
 * handled as an explicit error rather than returning a nonsensical result.
 */
function monthsToPayoff(input) {
  const { balance, annualRatePercent, monthlyPayment } = input;
  if (!(balance > 0)) throw new Error('Balance must be greater than zero.');
  if (annualRatePercent < 0) throw new Error('Interest rate cannot be negative.');
  if (!(monthlyPayment > 0)) throw new Error('Monthly payment must be greater than zero.');

  const r = annualRatePercent / 100 / 12;
  let months;

  if (r === 0) {
    months = balance / monthlyPayment;
  } else {
    const monthlyInterestOnBalance = balance * r;
    if (monthlyPayment <= monthlyInterestOnBalance) {
      throw new Error(`This payment doesn't even cover the interest that accrues each month ($${round2(monthlyInterestOnBalance).toLocaleString()}) — at this rate, the balance would never go down. Increase the payment.`);
    }
    months = Math.log(monthlyPayment / (monthlyPayment - monthlyInterestOnBalance)) / Math.log(1 + r);
  }

  const monthsRounded = Math.ceil(months);
  // Total paid uses the same amortization schedule as calculateLoan for consistency,
  // running the fixed payment for the rounded whole number of months.
  let remainingBalance = balance;
  let totalPaid = 0;
  const monthlySchedule = [{ month: 0, remainingBalance: round2(balance) }];
  for (let i = 0; i < monthsRounded && remainingBalance > 0.005; i++) {
    const interestThisMonth = remainingBalance * r;
    let paymentThisMonth = Math.min(monthlyPayment, remainingBalance + interestThisMonth);
    remainingBalance = remainingBalance + interestThisMonth - paymentThisMonth;
    totalPaid += paymentThisMonth;
    monthlySchedule.push({ month: i + 1, remainingBalance: round2(Math.max(0, remainingBalance)) });
  }
  const totalInterest = totalPaid - balance;

  return {
    months: monthsRounded,
    years: round2(monthsRounded / 12),
    totalPaid: round2(totalPaid),
    monthlySchedule,
    totalInterest: round2(totalInterest),
  };
}

/**
 * Typical real-world credit card minimum payment: the greater of a flat
 * dollar floor or a percentage of the balance — 2% and $25 are the most
 * commonly cited defaults across major card issuers' stated formulas.
 */
function typicalMinimumPayment(balance) {
  return Math.max(25, round2(balance * 0.02));
}

// ---------------------------------------------------------------------

/**
 * Discount / Sale Price Calculator.
 * Supports stacking a second discount, applied correctly (multiplicatively
 * on the already-discounted price) rather than the common but incorrect
 * assumption that two discounts simply add together (20% + 10% is NOT 30%
 * off — it's 1 - (0.80 * 0.90) = 28% off).
 */
function calculateDiscount(input) {
  const { originalPrice, discountPercent, secondDiscountPercent = 0 } = input;
  if (!(originalPrice >= 0)) throw new Error('Original price cannot be negative.');
  if (discountPercent < 0 || discountPercent > 100) throw new Error('Discount percentage must be between 0 and 100.');
  if (secondDiscountPercent < 0 || secondDiscountPercent > 100) throw new Error('Second discount percentage must be between 0 and 100.');

  const afterFirst = originalPrice * (1 - discountPercent / 100);
  const finalPrice = afterFirst * (1 - secondDiscountPercent / 100);
  const amountSaved = originalPrice - finalPrice;
  const effectiveDiscountPercent = originalPrice > 0 ? (amountSaved / originalPrice) * 100 : 0;
  const naiveAddedPercent = discountPercent + secondDiscountPercent; // what people often (incorrectly) assume

  return {
    finalPrice: round2(finalPrice),
    amountSaved: round2(amountSaved),
    effectiveDiscountPercent: round2(effectiveDiscountPercent),
    naiveAddedPercent: round2(Math.min(naiveAddedPercent, 100)),
  };
}

/** Reverse lookup: given original and sale price, find the discount percentage and amount saved. */
function findDiscountPercent(input) {
  const { originalPrice, salePrice } = input;
  if (!(originalPrice > 0)) throw new Error('Original price must be greater than zero.');
  if (salePrice < 0) throw new Error('Sale price cannot be negative.');
  if (salePrice > originalPrice) throw new Error("Sale price can't be higher than the original price.");
  const amountSaved = originalPrice - salePrice;
  const discountPercent = (amountSaved / originalPrice) * 100;
  return { amountSaved: round2(amountSaved), discountPercent: round2(discountPercent) };
}

// ---------------------------------------------------------------------

/**
 * 401(k) Retirement Calculator — 2026 IRS contribution limits.
 * Source: IRS.gov directly ("401(k) limit increases to $24,500 for 2026" and
 * "Retirement topics — 401(k) and profit-sharing plan contribution limits"),
 * cross-checked against Fidelity's published summary.
 * Employee elective deferral limit: $24,500. Catch-up (age 50+): +$8,000.
 * Super catch-up (ages 60-63 specifically, per SECURE 2.0): +$11,250 instead.
 * Combined employee+employer limit: $72,000/year.
 */
const CONTRIB_401K_2026 = {
  employeeLimit: 24500,
  catchUpLimit: 8000,       // age 50+
  superCatchUpLimit: 11250, // ages 60-63 specifically, replaces the standard catch-up
  combinedLimit: 72000,     // employee + employer combined
};

/**
 * 2027 — IRS news release IR-2026-136 (12 Nov 2026): deferral $25,500,
 * catch-up $8,500, ages 60–63 catch-up $11,750; IRS Notice 2026-66: §415(c)
 * annual additions limit $75,000.
 */
const CONTRIB_401K_2027 = {
  employeeLimit: 25500,
  catchUpLimit: 8500,
  superCatchUpLimit: 11750,
  combinedLimit: 75000,
};
const CONTRIB_401K_BY_YEAR = { 2026: CONTRIB_401K_2026, 2027: CONTRIB_401K_2027 };

function employee401kLimit(age, taxYear) {
  const L = CONTRIB_401K_BY_YEAR[resolveTaxYear(taxYear)];
  if (age >= 60 && age <= 63) return L.employeeLimit + L.superCatchUpLimit;
  if (age >= 50) return L.employeeLimit + L.catchUpLimit;
  return L.employeeLimit;
}

/**
 * Projects 401(k) balance to retirement using annual-step compounding —
 * contributions are modeled as added once per year rather than per paycheck,
 * a standard simplifying approximation disclosed directly to the user.
 * Salary is held flat over the projection (no assumed raises), also disclosed.
 */
function calculate401kProjection(input) {
  const { currentAge, retirementAge, currentBalance, annualSalary, employeeContributionPercent, employerMatchPercent, employerMatchLimitPercent, annualReturnPercent } = input;
  if (!(currentAge >= 18 && currentAge < 100)) throw new Error('Enter a valid current age.');
  if (!(retirementAge > currentAge && retirementAge <= 100)) throw new Error('Retirement age must be greater than current age.');
  if (currentBalance < 0) throw new Error('Current balance cannot be negative.');
  if (!(annualSalary >= 0)) throw new Error('Annual salary cannot be negative.');
  if (employeeContributionPercent < 0 || employeeContributionPercent > 100) throw new Error('Contribution percent must be between 0 and 100.');
  if (employerMatchPercent < 0 || employerMatchLimitPercent < 0) throw new Error('Employer match values cannot be negative.');
  if (annualReturnPercent < 0) throw new Error('Return rate cannot be negative.');
  // Limits are held at the selected year's values for the whole projection
  // (future IRS increases are not forecast) — a conservative simplification.
  const taxYear = resolveTaxYear(input.taxYear);
  const limits = CONTRIB_401K_BY_YEAR[taxYear];

  let balance = currentBalance;
  let totalEmployeeContributions = 0;
  let totalEmployerContributions = 0;
  const r = annualReturnPercent / 100;
  const yearRows = [];

  for (let age = currentAge; age < retirementAge; age++) {
    const limit = employee401kLimit(age, taxYear);
    let employeeContribution = Math.min(annualSalary * (employeeContributionPercent / 100), limit);
    const matchableAmount = Math.min(employeeContribution, annualSalary * (employerMatchLimitPercent / 100));
    let employerContribution = matchableAmount * (employerMatchPercent / 100);
    if (employeeContribution + employerContribution > limits.combinedLimit) {
      employerContribution = Math.max(0, limits.combinedLimit - employeeContribution);
    }
    totalEmployeeContributions += employeeContribution;
    totalEmployerContributions += employerContribution;
    balance = balance * (1 + r) + employeeContribution + employerContribution;
    yearRows.push({ age: age + 1, employeeContribution: round2(employeeContribution), employerContribution: round2(employerContribution), yearEndBalance: round2(balance) });
  }

  const totalContributions = totalEmployeeContributions + totalEmployerContributions;
  const totalGrowth = balance - currentBalance - totalContributions;

  return {
    taxYear,
    finalBalance: round2(balance),
    totalEmployeeContributions: round2(totalEmployeeContributions),
    totalEmployerContributions: round2(totalEmployerContributions),
    totalContributions: round2(totalContributions),
    totalGrowth: round2(totalGrowth),
    yearsInvested: retirementAge - currentAge,
    yearRows,
  };
}

/**
 * Tip Calculator — straightforward arithmetic, no external data dependency.
 */
function calculateTip(input) {
  const { billAmount, tipPercent, numberOfPeople = 1 } = input;
  if (!(billAmount >= 0)) throw new Error('Bill amount cannot be negative.');
  if (tipPercent < 0) throw new Error('Tip percent cannot be negative.');
  if (!(numberOfPeople >= 1)) throw new Error('Number of people must be at least 1.');

  const tipAmount = billAmount * (tipPercent / 100);
  const totalAmount = billAmount + tipAmount;
  return {
    tipAmount: round2(tipAmount),
    totalAmount: round2(totalAmount),
    tipPerPerson: round2(tipAmount / numberOfPeople),
    totalPerPerson: round2(totalAmount / numberOfPeople),
  };
}

// ---------------------------------------------------------------------

/**
 * Percentage Calculator — four standard modes.
 * All functions validate inputs and throw a clear Error rather than
 * returning NaN or Infinity.
 */
const PercentageTools = {
  /** "20% of 50" -> 10 */
  percentOf(percent, base) {
    assertFiniteNumbers({ percent, base });
    return round2((percent / 100) * base);
  },

  /** "15 is what % of 60" -> 25 */
  whatPercentOf(part, whole) {
    assertFiniteNumbers({ part, whole });
    if (whole === 0) throw new Error("The whole amount can't be zero (that's dividing by zero).");
    return round2((part / whole) * 100);
  },

  /** "Percent change from 50 to 75" -> +50 ; "from 100 to 60" -> -40 */
  percentChange(from, to) {
    assertFiniteNumbers({ from, to });
    if (from === 0) throw new Error("The starting value can't be zero (that's dividing by zero).");
    return round2(((to - from) / Math.abs(from)) * 100);
  },

  /** "Increase 200 by 15%" -> 230 ; "decrease 200 by 15%" -> 170 (pass a negative percent to decrease) */
  applyPercentChange(base, percent) {
    assertFiniteNumbers({ base, percent });
    return round2(base * (1 + percent / 100));
  },
};

function assertFiniteNumbers(fields) {
  for (const [name, value] of Object.entries(fields)) {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new Error(`Enter a valid number for "${name}".`);
    }
  }
}

// ---------------------------------------------------------------------

/**
 * Effect of paying more than the required amount on an amortized loan.
 *
 * Runs the loan month by month rather than using a closed-form shortcut,
 * because that is what a real servicer does: interest accrues on the balance
 * actually outstanding, and the final payment is trimmed to whatever is left
 * rather than overshooting into a negative balance.
 *
 * extraMonthly  — added to every scheduled payment
 * extraOneTime  — a single lump sum applied at oneTimeMonth (1 = first payment)
 */
function calculateExtraPayment(input) {
  const {
    principal,
    annualRatePercent,
    termMonths,
    extraMonthly = 0,
    extraOneTime = 0,
    oneTimeMonth = 1,
  } = input;

  if (extraMonthly < 0 || extraOneTime < 0) throw new Error('Extra payments cannot be negative.');
  if (!Number.isFinite(extraMonthly) || !Number.isFinite(extraOneTime)) throw new Error('Enter a valid extra payment amount.');

  // calculateLoan validates principal / term / rate and gives the required payment.
  const base = calculateLoan({ principal, annualRatePercent, termMonths });
  const r = annualRatePercent / 100 / 12;
  const scheduled = base.monthlyPayment;

  /**
   * Run the loan month by month. Both the baseline and the accelerated case go
   * through this same function: comparing a month-by-month simulation against
   * calculateLoan's closed-form total would show a few dollars of "saving" that
   * is really just the rounded final payment, and would report a nonzero saving
   * for an extra payment of zero.
   */
  function simulate(extraPerMonth, lumpSum, lumpMonth) {
    let balance = principal;
    let totalInterest = 0;
    let totalPaid = 0;
    let month = 0;
    const yearly = [];
    let interestThisYear = 0;

    // Hard stop at the original term: extra payments can only shorten a loan.
    while (balance > 0.005 && month < base.numberOfPayments) {
      month++;
      const interest = balance * r;
      let payment = scheduled + extraPerMonth;
      if (lumpSum > 0 && month === Math.round(lumpMonth)) payment += lumpSum;
      // Never pay more than the balance plus the interest just accrued.
      payment = Math.min(payment, balance + interest);

      balance = balance + interest - payment;
      totalInterest += interest;
      totalPaid += payment;
      interestThisYear += interest;

      if (month % 12 === 0 || balance <= 0.005) {
        yearly.push({
          year: Math.ceil(month / 12),
          remainingBalance: round2(Math.max(0, balance)),
          interestThisYear: round2(interestThisYear),
        });
        interestThisYear = 0;
      }
    }
    return { month, totalInterest, totalPaid, yearly };
  }

  const baseline = simulate(0, 0, 0);
  const accelerated = simulate(extraMonthly, extraOneTime, oneTimeMonth);

  const monthsSaved = baseline.month - accelerated.month;
  const interestSaved = baseline.totalInterest - accelerated.totalInterest;

  return {
    // Baseline (no extra payments)
    baselineMonthlyPayment: base.monthlyPayment,
    baselineMonths: baseline.month,
    baselineTotalInterest: round2(baseline.totalInterest),
    baselineTotalPaid: round2(baseline.totalPaid),
    // With extra payments
    newMonths: accelerated.month,
    newTotalInterest: round2(accelerated.totalInterest),
    newTotalPaid: round2(accelerated.totalPaid),
    // The difference — the reason anyone opens this calculator
    monthsSaved,
    yearsSaved: round2(monthsSaved / 12),
    interestSaved: round2(interestSaved),
    yearRows: accelerated.yearly,
  };
}

/**
 * Refinance break-even: how many months of lower payments it takes to recover
 * the cost of refinancing.
 *
 * Two numbers matter and they often disagree, so both are returned:
 *   breakEvenMonths  — when the monthly saving has repaid the closing costs
 *   lifetimeInterestDifference — whether you pay more or less interest overall
 *
 * A refinance that breaks even in 18 months can still cost far more in total
 * interest, because resetting a part-paid 30-year loan back to 30 years
 * restarts the amortization. That is the trap this function is built to expose,
 * so a negative lifetime saving is reported plainly rather than hidden behind a
 * cheerful break-even month.
 */
function calculateRefinanceBreakEven(input) {
  const {
    currentBalance,
    currentRatePercent,
    remainingMonths,
    newRatePercent,
    newTermMonths,
    closingCosts = 0,
    rollCostsIntoLoan = false,
  } = input;

  if (!(currentBalance > 0)) throw new Error('Current loan balance must be greater than zero.');
  if (!(remainingMonths > 0)) throw new Error('Remaining term must be greater than zero.');
  if (!(newTermMonths > 0)) throw new Error('New loan term must be greater than zero.');
  if (closingCosts < 0) throw new Error('Closing costs cannot be negative.');
  if (!Number.isFinite(closingCosts)) throw new Error('Enter a valid closing cost amount.');

  const current = calculateLoan({
    principal: currentBalance,
    annualRatePercent: currentRatePercent,
    termMonths: remainingMonths,
  });

  // Rolling costs in means financing them — you pay interest on them too.
  const newPrincipal = rollCostsIntoLoan ? currentBalance + closingCosts : currentBalance;
  const refinanced = calculateLoan({
    principal: newPrincipal,
    annualRatePercent: newRatePercent,
    termMonths: newTermMonths,
  });

  const monthlySaving = round2(current.monthlyPayment - refinanced.monthlyPayment);
  const upfrontCost = rollCostsIntoLoan ? 0 : closingCosts;

  let breakEvenMonths = null;
  if (monthlySaving > 0 && upfrontCost > 0) {
    breakEvenMonths = Math.ceil(upfrontCost / monthlySaving);
  } else if (monthlySaving > 0 && upfrontCost === 0) {
    breakEvenMonths = 0; // nothing to recover
  }
  // monthlySaving <= 0 leaves breakEvenMonths null: the payment didn't go down,
  // so there is nothing to break even on.

  // Total remaining cost of each path, including cash paid at closing.
  const currentTotalCost = current.totalPayment;
  const refinancedTotalCost = refinanced.totalPayment + upfrontCost;
  const lifetimeSaving = round2(currentTotalCost - refinancedTotalCost);

  return {
    currentMonthlyPayment: current.monthlyPayment,
    currentTotalRemaining: current.totalPayment,
    currentInterestRemaining: current.totalInterest,

    newMonthlyPayment: refinanced.monthlyPayment,
    newPrincipal: round2(newPrincipal),
    newTotalCost: round2(refinancedTotalCost),
    newInterestTotal: refinanced.totalInterest,

    monthlySaving,
    breakEvenMonths,
    breakEvenYears: breakEvenMonths === null ? null : round2(breakEvenMonths / 12),
    lifetimeSaving,
    // True when the payment falls but the total cost rises — the trap case.
    lowerPaymentHigherCost: monthlySaving > 0 && lifetimeSaving < 0,
    termExtendedBy: newTermMonths - remainingMonths,
  };
}

// ---------------------------------------------------------------------

/**
 * Rent vs. buy, compared on net worth after a fixed number of years.
 *
 * Unlike the other tools in this file, this one cannot produce a single correct
 * answer, because it depends on assumptions about the future that nobody knows:
 * home appreciation, investment returns, and rent growth. Every one of those is
 * an input rather than a hidden constant, and the accompanying page exposes all
 * of them. Treat the output as "what follows from these assumptions", not as a
 * prediction.
 *
 * The comparison is deliberately symmetric. Buying usually costs more per month
 * than renting, so the renter invests the difference — but when renting costs
 * more, the buyer invests the difference instead. A model that only ever lets
 * the renter invest is quietly rigged toward buying, and vice versa. The renter
 * also invests the cash the buyer sank into the down payment and closing costs,
 * since that money genuinely is available to them.
 *
 * Not modelled, and disclosed on the page: the mortgage interest deduction
 * (most filers now take the standard deduction), capital gains treatment on
 * either the home sale or the portfolio, and the transaction costs of moving.
 */
function calculateRentVsBuy(input) {
  const {
    homePrice,
    downPaymentPercent,
    mortgageRatePercent,
    mortgageTermYears = 30,
    monthlyRent,
    yearsStaying,
    // assumptions — all exposed in the UI
    homeAppreciationPercent = 3,
    rentGrowthPercent = 3,
    investmentReturnPercent = 7,
    propertyTaxPercent = 1.1,
    maintenancePercent = 1,
    annualHomeInsurance = 1800,
    monthlyHoa = 0,
    buyingCostsPercent = 2,
    sellingCostsPercent = 6,
    pmiAnnualPercent = 0.5,
  } = input;

  if (!(homePrice > 0)) throw new Error('Home price must be greater than zero.');
  if (!(monthlyRent > 0)) throw new Error('Monthly rent must be greater than zero.');
  if (!(yearsStaying > 0)) throw new Error('Years staying must be greater than zero.');
  if (yearsStaying > 60) throw new Error('Try a horizon of 60 years or less.');
  if (downPaymentPercent < 0 || downPaymentPercent > 100) throw new Error('Down payment must be between 0 and 100 percent.');
  assertFiniteNumbers({
    homeAppreciationPercent, rentGrowthPercent, investmentReturnPercent,
    propertyTaxPercent, maintenancePercent, annualHomeInsurance, monthlyHoa,
    buyingCostsPercent, sellingCostsPercent, pmiAnnualPercent,
  });

  const months = Math.round(yearsStaying * 12);
  const downPayment = homePrice * (downPaymentPercent / 100);
  const loanPrincipal = homePrice - downPayment;
  const purchaseCosts = homePrice * (buyingCostsPercent / 100);

  // Convert annual rates to the equivalent monthly compounding rate.
  const mAppreciation = Math.pow(1 + homeAppreciationPercent / 100, 1 / 12) - 1;
  const mInvestment = Math.pow(1 + investmentReturnPercent / 100, 1 / 12) - 1;
  const mMortgage = mortgageRatePercent / 100 / 12;

  const termMonths = Math.round(mortgageTermYears * 12);
  let mortgagePayment = 0;
  if (loanPrincipal > 0) {
    mortgagePayment = calculateLoan({
      principal: loanPrincipal,
      annualRatePercent: mortgageRatePercent,
      termMonths,
    }).monthlyPayment;
  }

  let homeValue = homePrice;
  let balance = loanPrincipal;
  let rent = monthlyRent;

  // The renter starts with the cash the buyer just spent and cannot invest.
  let renterPortfolio = downPayment + purchaseCosts;
  let buyerPortfolio = 0;

  let totalInterestPaid = 0;
  let totalRentPaid = 0;
  let totalOwnershipCost = 0; // everything that doesn't build equity
  const yearRows = [];

  for (let m = 1; m <= months; m++) {
    // --- buyer's monthly outgoings, based on the home's CURRENT value -----
    let interest = 0;
    let payment = 0;
    if (balance > 0.005) {
      interest = balance * mMortgage;
      payment = Math.min(mortgagePayment, balance + interest);
      balance = balance + interest - payment;
      totalInterestPaid += interest;
    }
    const propertyTax = (homeValue * (propertyTaxPercent / 100)) / 12;
    const maintenance = (homeValue * (maintenancePercent / 100)) / 12;
    const insurance = annualHomeInsurance / 12;
    // PMI applies while the loan exceeds 80% of the ORIGINAL purchase price,
    // which is the standard automatic-termination rule.
    const pmi = (balance > homePrice * 0.8) ? (loanPrincipal * (pmiAnnualPercent / 100)) / 12 : 0;

    const buyerCost = payment + propertyTax + maintenance + insurance + monthlyHoa + pmi;
    const renterCost = rent;

    totalOwnershipCost += interest + propertyTax + maintenance + insurance + monthlyHoa + pmi;
    totalRentPaid += rent;

    // --- whoever spends less invests the difference ----------------------
    const difference = buyerCost - renterCost;
    if (difference > 0) renterPortfolio += difference;
    else buyerPortfolio += -difference;

    renterPortfolio *= 1 + mInvestment;
    buyerPortfolio *= 1 + mInvestment;
    homeValue *= 1 + mAppreciation;

    // Rent resets once a year, not every month.
    if (m % 12 === 0) rent *= 1 + rentGrowthPercent / 100;

    if (m % 12 === 0 || m === months) {
      const saleProceeds = homeValue * (1 - sellingCostsPercent / 100) - balance;
      yearRows.push({
        year: Math.ceil(m / 12),
        homeValue: round2(homeValue),
        mortgageBalance: round2(Math.max(0, balance)),
        buyNetWorth: round2(saleProceeds + buyerPortfolio),
        rentNetWorth: round2(renterPortfolio),
      });
    }
  }

  const sellingCosts = homeValue * (sellingCostsPercent / 100);
  const buyNetWorth = homeValue - sellingCosts - balance + buyerPortfolio;
  const rentNetWorth = renterPortfolio;
  const advantage = buyNetWorth - rentNetWorth;

  return {
    monthlyMortgagePayment: round2(mortgagePayment),
    downPayment: round2(downPayment),
    purchaseCosts: round2(purchaseCosts),
    finalHomeValue: round2(homeValue),
    remainingMortgage: round2(Math.max(0, balance)),
    sellingCosts: round2(sellingCosts),
    totalInterestPaid: round2(totalInterestPaid),
    totalRentPaid: round2(totalRentPaid),
    totalOwnershipCost: round2(totalOwnershipCost),
    buyNetWorth: round2(buyNetWorth),
    rentNetWorth: round2(rentNetWorth),
    advantage: round2(advantage),
    betterOption: Math.abs(advantage) < 1 ? 'tie' : (advantage > 0 ? 'buy' : 'rent'),
    yearRows,
  };
}

/**
 * The appreciation rate at which buying and renting come out level, holding
 * every other assumption fixed. This is the single most useful number on the
 * page: it converts "buying wins" into "buying wins IF homes appreciate faster
 * than X", which is a claim the reader can actually judge.
 *
 * Returns null when no crossing exists in a plausible range (-10% to +20%),
 * which happens when one option wins regardless.
 */
function rentVsBuyBreakEvenAppreciation(input) {
  const at = (rate) => calculateRentVsBuy({ ...input, homeAppreciationPercent: rate }).advantage;

  let lo = -10;
  let hi = 20;
  let fLo = at(lo);
  let fHi = at(hi);
  if (fLo === 0) return lo;
  if (fHi === 0) return hi;
  if (fLo > 0 === fHi > 0) return null; // same sign at both ends: no crossing

  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const fMid = at(mid);
    if (fMid > 0 === fLo > 0) { lo = mid; fLo = fMid; }
    else { hi = mid; }
  }
  return round2((lo + hi) / 2);
}

// ---------------------------------------------------------------------

/**
 * Sales tax, in both directions.
 *
 * mode 'add'     — you have a pre-tax price and want the total.
 * mode 'extract' — you have a tax-inclusive total and want the pre-tax amount.
 *
 * The extract case is the one people get wrong by hand: removing 8% from a
 * total is a division by 1.08, not a subtraction of 8%.
 */
function calculateSalesTax(input) {
  const { amount, taxRatePercent, mode = 'add' } = input;
  if (!(amount >= 0)) throw new Error('Amount cannot be negative.');
  if (!Number.isFinite(amount)) throw new Error('Enter a valid amount.');
  if (!(taxRatePercent >= 0)) throw new Error('Tax rate cannot be negative.');
  if (!Number.isFinite(taxRatePercent)) throw new Error('Enter a valid tax rate.');

  const rate = taxRatePercent / 100;
  let netAmount, taxAmount, grossAmount;

  if (mode === 'extract') {
    grossAmount = amount;
    netAmount = amount / (1 + rate);
    taxAmount = grossAmount - netAmount;
  } else {
    netAmount = amount;
    taxAmount = amount * rate;
    grossAmount = netAmount + taxAmount;
  }

  return {
    netAmount: round2(netAmount),
    taxAmount: round2(taxAmount),
    grossAmount: round2(grossAmount),
    effectiveRatePercent: netAmount > 0 ? round2((taxAmount / netAmount) * 100) : 0,
  };
}

/**
 * Purchasing power at a given inflation rate.
 *
 * Deliberately rate-based rather than driven by a historical CPI table: a CPI
 * series would have to be sourced, dated and maintained, and quoting one from
 * memory would be exactly the kind of unverified figure this project avoids.
 * The user supplies the rate, so the result is theirs to judge.
 *
 * direction 'future' — what today's amount will be worth later.
 * direction 'past'   — what a past amount is worth in today's money.
 */
function calculateInflation(input) {
  const { amount, annualRatePercent, years, direction = 'future' } = input;
  if (!(amount > 0)) throw new Error('Amount must be greater than zero.');
  if (!(years > 0)) throw new Error('Number of years must be greater than zero.');
  if (years > 200) throw new Error('Try a period of 200 years or less.');
  if (!Number.isFinite(annualRatePercent)) throw new Error('Enter a valid inflation rate.');
  if (annualRatePercent <= -100) throw new Error('Inflation rate must be above -100%.');

  const factor = Math.pow(1 + annualRatePercent / 100, years);

  // 'future': the same nominal sum buys less later, so we report its real value.
  // 'past':   an older sum is restated in today's money by inflating it forward.
  const equivalentAmount = direction === 'past' ? amount * factor : amount / factor;
  const nominalNeeded = amount * factor;

  return {
    equivalentAmount: round2(equivalentAmount),
    nominalNeeded: round2(nominalNeeded),
    purchasingPowerLostPercent: round2((1 - 1 / factor) * 100),
    totalInflationPercent: round2((factor - 1) * 100),
    cumulativeFactor: round2(factor * 10000) / 10000,
  };
}

/**
 * Solve for the interest rate implied by a loan's principal, payment and term.
 *
 * There is no closed form for the rate in the amortization formula, so this
 * bisects. The payment rises monotonically with the rate, which makes bisection
 * both safe and exact to well below a basis point.
 */
function solveInterestRate(input) {
  const { principal, monthlyPayment, termMonths } = input;
  if (!(principal > 0)) throw new Error('Loan amount must be greater than zero.');
  if (!(monthlyPayment > 0)) throw new Error('Monthly payment must be greater than zero.');
  if (!(termMonths > 0)) throw new Error('Loan term must be greater than zero.');
  if (termMonths > 1200) throw new Error('Loan term looks unusually long (over 100 years).');

  const n = Math.round(termMonths);

  // A payment at or below principal/n implies a zero or negative rate.
  // The payment is normally supplied rounded to cents, so across n payments the
  // total can fall up to half a cent per payment short of the principal without
  // the rate actually being negative. A flat one-cent tolerance wrongly rejected
  // genuine 0% loans (e.g. $8,000 over 24 months at $333.33 totals $7,999.92).
  const roundingSlack = 0.005 * n + 0.01;
  if (monthlyPayment * n <= principal + roundingSlack) {
    if (monthlyPayment * n >= principal - roundingSlack) {
      return { annualRatePercent: 0, monthlyRatePercent: 0, totalInterest: 0, totalPaid: round2(principal) };
    }
    throw new Error('That payment is too small to ever repay this loan — total payments come to less than the amount borrowed.');
  }

  const paymentAt = (monthlyRate) => {
    if (monthlyRate === 0) return principal / n;
    const f = Math.pow(1 + monthlyRate, n);
    return (principal * monthlyRate * f) / (f - 1);
  };

  let lo = 0;
  let hi = 1; // 100% per month, far above any real loan
  if (paymentAt(hi) < monthlyPayment) throw new Error('That payment is unusually high for this balance and term — check the figures.');

  for (let i = 0; i < 200; i++) {
    const mid = (lo + hi) / 2;
    if (paymentAt(mid) < monthlyPayment) lo = mid; else hi = mid;
  }
  const monthlyRate = (lo + hi) / 2;
  const totalPaid = monthlyPayment * n;

  return {
    annualRatePercent: round2(monthlyRate * 12 * 100),
    monthlyRatePercent: Math.round(monthlyRate * 100 * 10000) / 10000,
    totalPaid: round2(totalPaid),
    totalInterest: round2(totalPaid - principal),
  };
}

/**
 * Full month-by-month amortization schedule.
 *
 * amortizationScheduleByYear already summarises by year; this returns every
 * payment, which is what someone checking a servicer's statement needs.
 */
function amortizationScheduleMonthly(input) {
  const { principal, annualRatePercent, termMonths } = input;
  const { monthlyPayment, numberOfPayments } = calculateLoan(input);
  const r = annualRatePercent / 100 / 12;

  let balance = principal;
  let cumulativeInterest = 0;
  let cumulativePrincipal = 0;
  const rows = [];

  for (let month = 1; month <= numberOfPayments; month++) {
    const interestPortion = round2(balance * r);
    let principalPortion = round2(monthlyPayment - interestPortion);
    // Final payment clears the balance exactly rather than leaving a stray cent.
    if (month === numberOfPayments) principalPortion = round2(balance);

    balance = round2(balance - principalPortion);
    cumulativeInterest = round2(cumulativeInterest + interestPortion);
    cumulativePrincipal = round2(cumulativePrincipal + principalPortion);

    rows.push({
      month,
      payment: round2(interestPortion + principalPortion),
      interestPortion,
      principalPortion,
      cumulativeInterest,
      cumulativePrincipal,
      remainingBalance: Math.max(0, balance),
    });
  }

  return {
    monthlyPayment,
    numberOfPayments,
    totalInterest: cumulativeInterest,
    // calculateLoan derives total interest from the closed form
    // (payment x n - principal), whereas a schedule rounds each month's
    // interest to whole cents and trims the final payment — which is what a
    // servicer actually does. Over a 30-year loan the two differ by a few
    // dollars (under a cent per payment). The schedule figure is the truer one;
    // both are returned so the discrepancy is visible rather than surprising.
    closedFormTotalInterest: round2(monthlyPayment * numberOfPayments - principal),
    roundingDifference: round2(cumulativeInterest - (monthlyPayment * numberOfPayments - principal)),
    rows,
    // The month where principal first exceeds interest in a single payment —
    // the point a long loan starts genuinely paying itself down.
    crossoverMonth: (rows.find(x => x.principalPortion > x.interestPortion) || {}).month || null,
  };
}

/**
 * Investment projection, reported in both nominal and inflation-adjusted terms.
 *
 * A 30-year nominal figure without a real-terms counterpart flatters itself
 * badly, so both are always returned.
 */
function investmentProjection(input) {
  const {
    initialAmount = 0, monthlyContribution = 0, annualReturnPercent,
    years, inflationPercent = 0,
  } = input;

  if (initialAmount < 0) throw new Error('Starting amount cannot be negative.');
  if (monthlyContribution < 0) throw new Error('Monthly contribution cannot be negative.');
  if (!(years > 0)) throw new Error('Number of years must be greater than zero.');
  if (years > 100) throw new Error('Try a period of 100 years or less.');
  if (!Number.isFinite(annualReturnPercent)) throw new Error('Enter a valid return rate.');
  if (!Number.isFinite(inflationPercent)) throw new Error('Enter a valid inflation rate.');
  if (initialAmount === 0 && monthlyContribution === 0) throw new Error('Enter a starting amount or a monthly contribution.');

  const r = annualReturnPercent / 100 / 12;
  const n = Math.round(years * 12);

  let balance = initialAmount;
  let contributed = initialAmount;
  const yearRows = [];

  for (let m = 1; m <= n; m++) {
    balance = balance * (1 + r) + monthlyContribution;
    contributed += monthlyContribution;
    if (m % 12 === 0 || m === n) {
      yearRows.push({
        year: Math.ceil(m / 12),
        balance: round2(balance),
        contributed: round2(contributed),
        growth: round2(balance - contributed),
      });
    }
  }

  const inflationFactor = Math.pow(1 + inflationPercent / 100, years);

  return {
    finalBalance: round2(balance),
    totalContributed: round2(contributed),
    totalGrowth: round2(balance - contributed),
    realFinalBalance: round2(balance / inflationFactor),
    yearRows,
  };
}

/**
 * Retirement: accumulate to a retirement date, then draw down against it.
 *
 * Reports the year savings run out, if they do. Spending is inflated each year
 * while the balance keeps earning, which is the interaction that decides
 * whether a pot lasts — treating either as static gives a badly wrong answer.
 */
function retirementProjection(input) {
  const {
    currentAge, retirementAge, currentSavings = 0, monthlyContribution = 0,
    annualReturnPercent, annualSpending, inflationPercent = 2.5,
    returnInRetirementPercent, lifeExpectancy = 95,
  } = input;

  if (!(currentAge >= 0)) throw new Error('Current age cannot be negative.');
  if (!(retirementAge > currentAge)) throw new Error('Retirement age must be greater than your current age.');
  if (!(lifeExpectancy > retirementAge)) throw new Error('Life expectancy must be greater than your retirement age.');
  if (currentSavings < 0) throw new Error('Current savings cannot be negative.');
  if (monthlyContribution < 0) throw new Error('Monthly contribution cannot be negative.');
  if (!(annualSpending > 0)) throw new Error('Annual spending in retirement must be greater than zero.');
  assertFiniteNumbers({ annualReturnPercent, inflationPercent, annualSpending });

  const drawdownReturn = returnInRetirementPercent === undefined
    ? annualReturnPercent : returnInRetirementPercent;

  // --- accumulation ---
  const yearsToRetirement = retirementAge - currentAge;
  const r = annualReturnPercent / 100 / 12;
  let balance = currentSavings;
  let contributed = currentSavings;
  const rows = [];

  for (let m = 1; m <= Math.round(yearsToRetirement * 12); m++) {
    balance = balance * (1 + r) + monthlyContribution;
    contributed += monthlyContribution;
    if (m % 12 === 0) {
      rows.push({ age: currentAge + m / 12, balance: round2(balance), phase: 'saving' });
    }
  }
  const balanceAtRetirement = balance;

  // --- drawdown: spending inflates, the remaining balance keeps earning ---
  const dr = drawdownReturn / 100;
  const inf = inflationPercent / 100;
  // Spending is given in today's money; it must first be inflated to the
  // retirement date before drawdown begins.
  let spending = annualSpending * Math.pow(1 + inf, yearsToRetirement);
  let ranOutAtAge = null;

  for (let age = retirementAge; age < lifeExpectancy; age++) {
    balance = balance * (1 + dr) - spending;
    if (balance <= 0 && ranOutAtAge === null) {
      ranOutAtAge = age + 1;
      balance = 0;
    }
    rows.push({ age: age + 1, balance: round2(Math.max(0, balance)), phase: 'retired' });
    spending *= 1 + inf;
  }

  return {
    balanceAtRetirement: round2(balanceAtRetirement),
    totalContributed: round2(contributed),
    growthDuringSaving: round2(balanceAtRetirement - contributed),
    firstYearSpending: round2(annualSpending * Math.pow(1 + inf, yearsToRetirement)),
    balanceAtLifeExpectancy: round2(Math.max(0, balance)),
    ranOutAtAge,
    yearsOfRetirementFunded: ranOutAtAge === null ? lifeExpectancy - retirementAge : ranOutAtAge - retirementAge,
    shortfallYears: ranOutAtAge === null ? 0 : lifeExpectancy - ranOutAtAge,
    rows,
  };
}

// ---------------------------------------------------------------------

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Full mortgage model: month by month, with everything that actually moves.
 *
 * calculateMortgage() above answers "what is the payment" and holds every cost
 * static forever. That is fine for a headline figure and wrong for a thirty-year
 * projection, because property tax and insurance rise, PMI falls away, and extra
 * payments shorten the loan. This runs the whole term and reports what changes.
 *
 * Specifically it models:
 *   - extra payments: monthly, annual, and a one-off in a chosen month
 *   - PMI terminating automatically once the balance reaches 78% of the
 *     original purchase price, which is the US federal rule
 *   - property tax, insurance and HOA escalating by their own annual rates
 *   - real calendar dates, so a payoff month is a date rather than "month 284"
 *   - a biweekly comparison, since half a payment every two weeks is 13 monthly
 *     payments a year rather than 12
 */
function calculateMortgageDetailed(input) {
  const {
    homePrice,
    downPayment,
    annualRatePercent,
    termYears,
    propertyTaxAnnualPercent = 1.1,
    homeInsuranceAnnual = 1800,
    hoaMonthly = 0,
    otherMonthly = 0,
    pmiAnnualPercent = 0.5,
    // annual escalation of the ownership costs
    taxIncreasePercent = 0,
    insuranceIncreasePercent = 0,
    hoaIncreasePercent = 0,
    // extra payments
    extraMonthly = 0,
    extraAnnual = 0,
    extraAnnualMonth = 1,      // 1-12, which calendar month the annual extra lands
    extraOneTime = 0,
    extraOneTimeMonth = 1,     // payment number the lump sum lands on
    startMonth = 1,            // 1-12
    startYear = 2026,
  } = input;

  if (!(homePrice > 0)) throw new Error('Home price must be greater than zero.');
  if (!(downPayment >= 0)) throw new Error('Down payment cannot be negative.');
  if (downPayment >= homePrice) throw new Error('Down payment must be less than the home price.');
  if (!(termYears > 0)) throw new Error('Loan term must be greater than zero.');
  assertFiniteNumbers({
    propertyTaxAnnualPercent, homeInsuranceAnnual, hoaMonthly, otherMonthly,
    pmiAnnualPercent, taxIncreasePercent, insuranceIncreasePercent, hoaIncreasePercent,
    extraMonthly, extraAnnual, extraOneTime,
  });
  if (extraMonthly < 0 || extraAnnual < 0 || extraOneTime < 0) {
    throw new Error('Extra payments cannot be negative.');
  }

  const loanPrincipal = homePrice - downPayment;
  const termMonths = Math.round(termYears * 12);
  const base = calculateLoan({ principal: loanPrincipal, annualRatePercent, termMonths });
  const scheduled = base.monthlyPayment;
  const r = annualRatePercent / 100 / 12;
  const downPaymentPercent = (downPayment / homePrice) * 100;

  // PMI applies while the balance exceeds 78% of the ORIGINAL purchase price —
  // the automatic-termination threshold in the US Homeowners Protection Act.
  const pmiThreshold = homePrice * 0.78;
  const pmiMonthlyBase = downPaymentPercent < 20
    ? (loanPrincipal * pmiAnnualPercent) / 100 / 12
    : 0;

  let balance = loanPrincipal;
  let month = 0;
  let totalInterest = 0;
  let totalPrincipal = 0;
  let totalTax = 0, totalInsurance = 0, totalHoa = 0, totalPmi = 0, totalOther = 0;
  let pmiEndsMonth = pmiMonthlyBase > 0 ? null : 0;

  let taxAnnual = homePrice * (propertyTaxAnnualPercent / 100);
  let insAnnual = homeInsuranceAnnual;
  let hoaM = hoaMonthly;
  let otherM = otherMonthly;

  const rows = [];

  while (balance > 0.005 && month < termMonths) {
    month++;
    // calendar position of this payment
    const monthIndex = (startMonth - 1 + month - 1) % 12;
    const year = startYear + Math.floor((startMonth - 1 + month - 1) / 12);

    // escalate the ownership costs once per year of the loan
    if (month > 1 && (month - 1) % 12 === 0) {
      taxAnnual *= 1 + taxIncreasePercent / 100;
      insAnnual *= 1 + insuranceIncreasePercent / 100;
      hoaM *= 1 + hoaIncreasePercent / 100;
      otherM *= 1 + hoaIncreasePercent / 100;
    }

    const interest = balance * r;
    let principalPortion = scheduled - interest;

    let extra = extraMonthly;
    if (extraAnnual > 0 && monthIndex === (extraAnnualMonth - 1)) extra += extraAnnual;
    if (extraOneTime > 0 && month === Math.round(extraOneTimeMonth)) extra += extraOneTime;
    principalPortion += extra;

    // never overpay the balance
    if (principalPortion > balance) principalPortion = balance;

    balance = balance - principalPortion;
    totalInterest += interest;
    totalPrincipal += principalPortion;

    const pmi = (pmiMonthlyBase > 0 && balance > pmiThreshold) ? pmiMonthlyBase : 0;
    if (pmiMonthlyBase > 0 && pmi === 0 && pmiEndsMonth === null) pmiEndsMonth = month;

    const taxM = taxAnnual / 12;
    const insM = insAnnual / 12;
    totalTax += taxM; totalInsurance += insM; totalHoa += hoaM; totalPmi += pmi; totalOther += otherM;

    rows.push({
      month,
      label: `${MONTH_SHORT[monthIndex]} ${year}`,
      monthIndex, year,
      interest: round2(interest),
      principal: round2(principalPortion),
      extra: round2(extra),
      pmi: round2(pmi),
      balance: round2(Math.max(0, balance)),
    });
  }

  const payoffRow = rows[rows.length - 1];
  const firstRow = rows[0];

  // --- biweekly: half the payment every two weeks = 26 half-payments a year ---
  let biweekly = null;
  {
    const half = round2(scheduled / 2);
    let b = loanPrincipal, weeks = 0, bwInterest = 0;
    // interest accrues monthly on the balance; 26 half-payments land per year
    const weeklyRate = annualRatePercent / 100 / 52;
    while (b > 0.005 && weeks < termMonths * 5) {
      weeks += 2;
      const i = b * weeklyRate * 2;
      let pay = Math.min(half, b + i);
      b = b + i - pay;
      bwInterest += i;
    }
    const bwMonths = Math.ceil(weeks / 4.333333);
    biweekly = {
      paymentPerFortnight: half,
      months: bwMonths,
      totalInterest: round2(bwInterest),
      monthsSaved: Math.max(0, base.numberOfPayments - bwMonths),
      interestSaved: round2(base.totalInterest - bwInterest),
    };
  }

  const principalAndInterest = scheduled;
  const firstMonthTax = round2((homePrice * (propertyTaxAnnualPercent / 100)) / 12);
  const firstMonthIns = round2(homeInsuranceAnnual / 12);
  const firstMonthPmi = round2(pmiMonthlyBase);
  const totalMonthly = round2(principalAndInterest + firstMonthTax + firstMonthIns
    + hoaMonthly + otherMonthly + firstMonthPmi);

  const lifetimeTotal = round2(loanPrincipal + totalInterest + totalTax + totalInsurance
    + totalHoa + totalPmi + totalOther);

  return {
    loanPrincipal: round2(loanPrincipal),
    downPaymentPercent: round2(downPaymentPercent),
    principalAndInterest,
    // first-month figures, which is what a payment breakdown should show
    propertyTaxMonthly: firstMonthTax,
    insuranceMonthly: firstMonthIns,
    hoaMonthly: round2(hoaMonthly),
    otherMonthly: round2(otherMonthly),
    pmiMonthly: firstMonthPmi,
    totalMonthly,
    // lifetime figures
    numberOfPayments: month,
    baselinePayments: base.numberOfPayments,
    monthsSaved: base.numberOfPayments - month,
    totalInterest: round2(totalInterest),
    baselineInterest: base.totalInterest,
    interestSaved: round2(base.totalInterest - totalInterest),
    totalTax: round2(totalTax),
    totalInsurance: round2(totalInsurance),
    totalHoa: round2(totalHoa),
    totalPmi: round2(totalPmi),
    totalOther: round2(totalOther),
    totalOfPayments: round2(loanPrincipal + totalInterest),
    lifetimeTotal,
    // dates
    firstPaymentLabel: firstRow ? `${MONTH_NAMES[firstRow.monthIndex]} ${firstRow.year}` : null,
    payoffLabel: payoffRow ? `${MONTH_NAMES[payoffRow.monthIndex]} ${payoffRow.year}` : null,
    pmiEndsMonth,
    pmiEndsLabel: (pmiEndsMonth && rows[pmiEndsMonth - 1])
      ? `${MONTH_NAMES[rows[pmiEndsMonth - 1].monthIndex]} ${rows[pmiEndsMonth - 1].year}` : null,
    biweekly,
    rows,
    MONTH_NAMES, MONTH_SHORT,
  };
}

// ---------------------------------------------------------------------

// Cash down changes borrowing, not the vehicle tax base. Fees supplied after tax.
function vehicleLoan({price, down, trade, payoff, fees, taxRate, fullPrice, rate, months}) {
  if (![price,down,trade,payoff,fees,taxRate,rate].every(x => Number.isFinite(x) && x >= 0)
      || !Number.isInteger(months) || months < 1 || months > 1200 || !price || rate > 100 || taxRate > 100) {
    throw new Error('Check price, nonnegative amounts, rates (0–100%) and whole months (1–1200).');
  }
  const tax = round2(Math.max(0, price - (fullPrice ? 0 : trade)) * taxRate / 100);
  const principal = round2(price + tax + payoff + fees - trade - down);
  if (!Number.isFinite(principal) || principal <= 0) throw new Error('No positive balance to finance. Check cash and trade-in amounts.');
  const loan = calculateLoan({principal, annualRatePercent: rate, termMonths: months});
  if (!Number.isFinite(loan.totalPayment)) throw new Error('Check the amount and interest rate.');
  return {tax, principal, loan};
}

function renewalPayment(balance, annualRatePercent, remainingYears, compounding) {
  if (!(remainingYears > 0 && balance > 0 && annualRatePercent >= 0)) throw new Error('Check renewal assumptions.');
  const monthly = canadaPeriodicRate(annualRatePercent, 12, compounding);
  return round2(monthly === 0 ? balance / (12 * remainingYears)
    : balance * monthly / -Math.expm1(-12 * remainingYears * Math.log1p(monthly)));
}

const FinanceTools = { vehicleLoan, renewalPayment, calculateCanadianMortgage, calculateCanadianAffordability, CANADA_STRESS_TEST, canadaMinimumDownPayment, cmhcPremiumRate, CMHC_PREMIUM_BANDS, CANADA_PAYMENT_FREQUENCIES, SUPPORTED_TAX_YEARS, defaultTaxYear, STANDARD_DEDUCTION_2027, TAX_BRACKETS_2027, STANDARD_DEDUCTION_BY_YEAR, TAX_BRACKETS_BY_YEAR, CRA_FEDERAL_BRACKETS_2027, CRA_BPA_2027, CRA_FEDERAL_BRACKETS_BY_YEAR, CRA_BPA_BY_YEAR, FICA_2027, FICA_BY_YEAR, CPP_EI_2027, CPP_EI_BY_YEAR, CONTRIB_401K_2027, CONTRIB_401K_BY_YEAR, calculateLoan, amortizationScheduleByYear, calculateMortgage, compoundInterest, requiredMonthlyContribution, savingsDepositSchedule, calculateFederalIncomeTax, TAX_BRACKETS_2026, STANDARD_DEDUCTION_2026, FILING_STATUS_LABELS, calculateFederalIncomeTaxCRA, CRA_FEDERAL_BRACKETS_2026, CRA_BPA_2026, calculateStateTax, STATE_TAX_2026, getProvinceTaxStatus, PROVINCE_TAX_2026, PROVINCE_TAX_2027, PROVINCE_TAX_BY_YEAR, calculateChildTaxCredit, CHILD_TAX_CREDIT_BY_YEAR, calculateRRSPRefund, canadaTotalIncomeTax, RRSP_DOLLAR_LIMITS, calculateTfsaVsRrsp, TFSA_DOLLAR_LIMITS, calculateFICA, FICA_2026, calculateCPPEI, CPP_EI_2026, monthsToPayoff, typicalMinimumPayment, calculateDiscount, findDiscountPercent, calculate401kProjection, employee401kLimit, CONTRIB_401K_2026, calculateTip, PercentageTools, round2, calculateExtraPayment, calculateRefinanceBreakEven, calculateRentVsBuy, rentVsBuyBreakEvenAppreciation, calculateSalesTax, calculateInflation, solveInterestRate, amortizationScheduleMonthly, investmentProjection, retirementProjection, calculateMortgageDetailed, MONTH_NAMES, MONTH_SHORT };

// ---------------------------------------------------------------------------
// Never show a visitor "NaN" or "Infinity". Extreme inputs (a 1,000,000% rate,
// a million-year horizon) overflow Math.pow to Infinity, and Infinity/Infinity
// is NaN, which every page would otherwise format as "NaN / month". Rather than
// patching each engine, every exported function is wrapped once here: if any
// number in its result is not finite, it throws the same kind of Error the
// engines already throw for bad input, and each page's existing catch block
// shows the message. Results that are all finite pass through untouched.
const NON_FINITE_MESSAGE = 'These inputs produce a result too large to calculate reliably. Check the interest rate and time period.';
function hasNonFinite(value, depth) {
  if (typeof value === 'number') return !Number.isFinite(value);
  if (depth > 6 || value === null || typeof value !== 'object') return false;
  for (const k in value) if (hasNonFinite(value[k], depth + 1)) return true;
  return false;
}
function guardFinite(fn) {
  return function guarded() {
    const result = fn.apply(this, arguments);
    if (hasNonFinite(result, 0)) throw new Error(NON_FINITE_MESSAGE);
    return result;
  };
}
for (const key of Object.keys(FinanceTools)) {
  const v = FinanceTools[key];
  if (typeof v === 'function') FinanceTools[key] = guardFinite(v);
  else if (v && typeof v === 'object' && Object.values(v).some(x => typeof x === 'function')) {
    const wrapped = {};
    for (const k of Object.keys(v)) wrapped[k] = typeof v[k] === 'function' ? guardFinite(v[k]) : v[k];
    FinanceTools[key] = wrapped;
  }
}
FinanceTools.NON_FINITE_MESSAGE = NON_FINITE_MESSAGE;

// Parse visitor input without silently stripping decimal separators.
// Percentages use dot or comma as decimal (never thousands grouping).
// Amounts/other numbers accept US grouping or space-grouped decimal comma.
// A lone comma with exactly three following digits is a thousands separator
// for amounts/numbers, not percentages. Invalid or ambiguous mixed grouping
// returns NaN; the calculator's existing validation displays the error.
function parseFinancialInput(raw, kind = 'number') {
  if (raw == null) return NaN;
  let s = String(raw).trim(), sign = '';
  if (s.startsWith('-')) { sign = '-'; s = s.slice(1); }
  if (kind === 'amount' && s.startsWith('$')) s = s.slice(1).trimStart();
  if (kind === 'percent') s = s.replace(/\s*%$/, '');
  let normalized;
  if (/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(s)) normalized = s;
  else if (kind !== 'percent' && /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) normalized = s.replace(/,/g, '');
  else if (kind !== 'percent' && /^\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?:[.,]\d+)?$/.test(s))
    normalized = s.replace(/[ \u00a0\u202f]/g, '').replace(',', '.');
  else if (/^(?:\d+,\d+|,\d+)$/.test(s)) normalized = s.replace(',', '.');
  else return NaN;
  const value = Number(sign + normalized);
  return Number.isFinite(value) ? value : NaN;
}
// Input parsing deliberately sits outside the finite-output engine guard:
FinanceTools.parseInput = parseFinancialInput;
FinanceTools.readInput = function (element) {
  return element ? parseFinancialInput(element.value, element.dataset && element.dataset.numberKind) : NaN;
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = FinanceTools;
} else if (typeof window !== 'undefined') {
  window.FinanceTools = FinanceTools;
}
