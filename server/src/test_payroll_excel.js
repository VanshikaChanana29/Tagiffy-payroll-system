// Payroll Excel export: admin and super admin only, same rows as the page.
//
// Always uses a throwaway in-memory database, never server/.env's DB.
process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/unreachable';
process.env.ALLOW_MEMORY_DB = 'true';
process.env.PORT = process.env.TEST_PORT || '5062';

const mongoose = require('mongoose');
const XLSX = require('xlsx');

const wait = (ms = 300) => new Promise((r) => setTimeout(r, ms));
const base = `http://localhost:${process.env.PORT}/api`;

(async () => {
  require('./server');
  while (mongoose.connection.readyState !== 1) await wait();
  const User = require('./models/User');
  const Salary = require('./models/Salary');
  while ((await User.countDocuments()) === 0) await wait();
  await wait(3000); // let seeding finish

  let failures = 0;
  const check = (label, ok, detail = '') => {
    if (!ok) failures += 1;
    console.log(`  ${ok ? '✅' : '❌'} ${label}${ok ? '' : ` — ${detail}`}`);
  };
  const login = async (email, password) =>
    (await (await fetch(`${base}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    })).json()).token;
  const exportAs = (token, qs) =>
    fetch(`${base}/salaries/export?${qs}`, { headers: { Authorization: `Bearer ${token}` } });

  try {
    const ananya = await User.findOne({ email: 'alex@dayflow.com' });
    await User.updateOne(
      { _id: ananya._id },
      { 'bankDetails.accountNumber': '123456789012345', 'bankDetails.ifscCode': 'HDFC0001234', 'bankDetails.bankName': 'HDFC Bank' }
    );
    const other = await User.findOne({ email: { $ne: 'alex@dayflow.com' }, role: 'employee' });
    await Salary.deleteMany({ month: 3, year: 2025 });
    await Salary.create([
      { userId: ananya._id, month: 3, year: 2025, basicSalary: 30000, incentive: 2000,
        deductions: { unpaidLeaveDeduction: 1000, advance: 500 }, grossSalary: 32000, netSalary: 30500, paymentStatus: 'Paid' },
      { userId: other._id, month: 3, year: 2025, basicSalary: 40000, grossSalary: 40000, netSalary: 40000, paymentStatus: 'Pending' },
    ]);

    const admin = await login('admin@dayflow.com', 'admin123');
    const owner = await login('owner@dayflow.com', 'owner123');
    const employee = await login('alex@dayflow.com', 'employee123');
    const manager = await login('vikram@dayflow.com', 'manager123');

    const res = await exportAs(admin, 'month=3&year=2025');
    check('Admin gets the file', res.status === 200, res.status);
    check('It is an Excel file', /spreadsheetml/.test(res.headers.get('content-type')));
    check('Named after the month', /Payroll_March_2025\.xlsx/.test(res.headers.get('content-disposition')));

    const wb = XLSX.read(Buffer.from(await res.arrayBuffer()), { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets.Payroll);
    const row = rows.find((r) => r.Name === ananya.name);
    check('One row per payslip plus a total', rows.length === 3, rows.length);
    check('Net pay', row?.['Net pay'] === 30500, row?.['Net pay']);
    check('Loss of pay and advance', row?.['Loss of pay'] === 1000 && row?.['Advance recovered'] === 500);
    check('Total deductions', row?.['Total deductions'] === 1500, row?.['Total deductions']);
    check('Account number kept as text', row?.['Account number'] === '123456789012345', row?.['Account number']);
    check('IFSC', row?.IFSC === 'HDFC0001234');
    check('Totals row adds up', rows[2]['Employee ID'] === 'TOTAL' && rows[2]['Net pay'] === 70500, JSON.stringify(rows[2]));

    const paid = XLSX.utils.sheet_to_json(
      XLSX.read(Buffer.from(await (await exportAs(admin, 'month=3&year=2025&paymentStatus=Paid')).arrayBuffer())).Sheets.Payroll
    );
    check('Page filters apply to the file', paid.length === 2, paid.length);

    check('Super admin gets the file', (await exportAs(owner, 'month=3&year=2025')).status === 200);
    check('Employee is refused', (await exportAs(employee, 'month=3&year=2025')).status === 403);
    check('Manager is refused', (await exportAs(manager, 'month=3&year=2025')).status === 403);
    check('Signed-out is refused', (await fetch(`${base}/salaries/export?month=3&year=2025`)).status === 401);

    const list = await fetch(`${base}/salaries/all?month=3&year=2025`, { headers: { Authorization: `Bearer ${admin}` } });
    check('Payroll list still works', (await list.json()).count === 2);
  } catch (err) {
    failures += 1;
    console.error(err);
  }
  console.log(failures ? `\n❌ ${failures} check(s) failed` : '\n🎉 All payroll Excel checks passed');
  process.exit(failures ? 1 : 0);
})();
