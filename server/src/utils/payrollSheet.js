const XLSX = require('xlsx');

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const HEADERS = [
  'Employee ID', 'Name', 'Department', 'Designation', 'Office', 'Month',
  'Earnings', 'Incentive', 'Leave encashment', 'Gross',
  'Loss of pay', 'PF', 'Professional tax', 'Other deductions', 'Advance recovered',
  'Total deductions', 'Net pay', 'Payment status', 'Payment date',
  'Bank name', 'Account number', 'IFSC', 'Remarks',
];

const num = (n) => Number(n) || 0;

/**
 * One row per payslip, plus a totals row, for HR to open in Excel or Google
 * Sheets. Bank account numbers stay text so Excel does not turn them into
 * 1.23E+15.
 */
const buildPayrollWorkbook = (records, officeNames = new Map()) => {
  const rows = records.map((r) => {
    const u = r.userId || {};
    const d = r.deductions || {};
    const deductions =
      num(d.unpaidLeaveDeduction) + num(d.pf) + num(d.tax) + num(d.other) + num(d.advance);
    return [
      u.employeeId || '',
      u.name || '',
      u.department || '',
      u.designation || '',
      (u.officeLocationId && officeNames.get(u.officeLocationId.toString())) || '',
      `${MONTHS[r.month - 1]} ${r.year}`,
      num(r.basicSalary) + num(r.hra) + num(r.allowances),
      num(r.incentive),
      num(r.leaveEncashment),
      num(r.grossSalary),
      num(d.unpaidLeaveDeduction),
      num(d.pf),
      num(d.tax),
      num(d.other),
      num(d.advance),
      deductions,
      num(r.netSalary),
      r.paymentStatus || '',
      r.paymentDate ? new Date(r.paymentDate).toLocaleDateString('en-IN') : '',
      u.bankDetails?.bankName || '',
      String(u.bankDetails?.accountNumber || ''),
      u.bankDetails?.ifscCode || '',
      r.remarks || '',
    ];
  });

  // Sum every money column (Earnings .. Net pay).
  const totals = HEADERS.map((_, i) =>
    i === 0 ? 'TOTAL' : i >= 6 && i <= 16 ? rows.reduce((s, row) => s + row[i], 0) : ''
  );

  const sheet = XLSX.utils.aoa_to_sheet([HEADERS, ...rows, ...(rows.length ? [totals] : [])]);
  const widths = { Name: 28, Department: 18, Designation: 22, 'Account number': 22, Remarks: 60 };
  sheet['!cols'] = HEADERS.map((h) => ({ wch: widths[h] || 15 }));
  sheet['!autofilter'] = { ref: `A1:${XLSX.utils.encode_col(HEADERS.length - 1)}${rows.length + 1}` };

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Payroll');
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
};

module.exports = { buildPayrollWorkbook, MONTHS };
