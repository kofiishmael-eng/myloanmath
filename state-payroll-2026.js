/**
 * Mandatory state payroll contributions withheld from employees' wages, 2026.
 * Employee share only, at the maximum an employer may withhold. Used by the
 * state take-home comparison guides (build-state-pages.js). Each entry cites
 * the agency page it was verified against on 2026-12-10.
 */
const SS_WAGE_BASE_2026 = 184500;

const STATE_PAYROLL_2026 = {
  CA: [
    { name: 'State Disability Insurance (SDI)', rate: 1.3, cap: null,
      source: ['California EDD: Contribution Rates, Withholding Schedules', 'https://edd.ca.gov/en/payroll_taxes/rates_and_withholding/'],
      detail: '1.3% of all wages in 2026, with no wage ceiling since 2024; it funds disability and Paid Family Leave benefits' },
  ],
  WA: [
    { name: 'WA Cares Fund (long-term care)', rate: 0.58, cap: null,
      source: ['Washington Paid Leave / WA Cares employer toolkit 2026', 'https://paidleave.wa.gov/app/uploads/2021/12/Employer-Wage-Reporting-and-Premiums-Toolkit-v25.1-2026.06.26.pdf'],
      detail: '0.58% of all wages, paid by the employee, with no wage ceiling' },
    { name: 'Paid Family & Medical Leave', rate: 1.13 * 0.7143, cap: SS_WAGE_BASE_2026,
      source: ['Washington Paid Leave: premiums', 'https://paidleave.wa.gov/employer-roles-responsibilities/'],
      detail: 'a 1.13% premium of which employees pay 71.43% (about 0.81% of wages), on wages up to $184,500' },
  ],
  NY: [
    { name: 'Paid Family Leave', rate: 0.432, cap: null, max: 411.91,
      source: ['New York Paid Family Leave: updates for 2026', 'https://paidfamilyleave.ny.gov/2026'],
      detail: '0.432% of wages, up to $411.91 a year' },
    { name: 'Disability benefits (DBL)', rate: 0.5, cap: null, max: 31.2,
      source: ['NYS Workers’ Compensation Board: Disability Benefits Law', 'https://www.wcb.ny.gov/content/main/DisabilityBenefits/employee-disability-benefits.jsp'],
      detail: 'up to 0.5% of wages but no more than 60 cents a week ($31.20 a year), if your employer chooses to collect it' },
  ],
  MA: [
    { name: 'Paid Family and Medical Leave', rate: 0.46, cap: SS_WAGE_BASE_2026,
      source: ['Mass.gov: PFML contribution rates', 'https://www.mass.gov/info-details/paid-family-and-medical-leave-employer-contribution-rates-and-calculator'],
      detail: 'up to 0.46% of wages (0.18% family leave plus 0.28% medical leave), on wages up to the Social Security limit of $184,500' },
  ],
  OR: [
    { name: 'Paid Leave Oregon', rate: 0.6, cap: SS_WAGE_BASE_2026,
      source: ['Oregon Employment Department: current tax and contribution rates', 'https://www.oregon.gov/employ/businesses/pages/current-tax-rate.aspx'],
      detail: 'employees pay 60% of the 1% contribution (0.6% of wages), on wages up to $184,500' },
    { name: 'Statewide transit tax', rate: 0.1, cap: null,
      source: ['Oregon DOR: 2026 Combined Payroll Tax Report', 'https://www.oregon.gov/dor/forms/FormsPubs/combined-payroll_211-155-2_2026.pdf'],
      detail: '0.1% of all wages' },
  ],
};

function statePayroll(stateCode, wages) {
  const items = (STATE_PAYROLL_2026[stateCode] || []).map(p => {
    let amt = (p.cap ? Math.min(wages, p.cap) : wages) * p.rate / 100;
    if (p.max !== undefined) amt = Math.min(amt, p.max);
    return { name: p.name, amount: Math.round(amt * 100) / 100, detail: p.detail, source: p.source };
  });
  return { items, total: Math.round(items.reduce((a, i) => a + i.amount, 0) * 100) / 100 };
}

module.exports = { STATE_PAYROLL_2026, statePayroll, SS_WAGE_BASE_2026 };
