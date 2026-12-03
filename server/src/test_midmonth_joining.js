// Someone who joins mid-month is paid only from their joining date.
//
// Always uses a throwaway in-memory database, never server/.env's DB.
process.env.MONGODB_URI = 'mongodb://127.0.0.1:1/unreachable';
process.env.ALLOW_MEMORY_DB = 'true';
process.env.PORT = process.env.TEST_PORT || '5061';

const mongoose = require('mongoose');

const wait = () => new Promise((r) => setTimeout(r, 300));

(async () => {
  require('./server');
  while (mongoose.connection.readyState !== 1) await wait();
  const User = require('./models/User');
  const Salary = require('./models/Salary');
  const OrgSettings = require('./models/OrgSettings');
  const { runPayroll } = require('./controllers/payrollRunController');
  while ((await User.countDocuments()) === 0) await wait();
  await new Promise((r) => setTimeout(r, 3000)); // let seeding finish

  let failures = 0;
  const check = (label, got, want) => {
    const ok = got === want;
    if (!ok) failures += 1;
    console.log(`  ${ok ? '✅' : '❌'} ${label}${ok ? '' : ` — got ${got}, want ${want}`}`);
  };

  try {
    await User.updateMany({}, { status: 'Inactive' });
    const make = (id, joiningDate) =>
      User.create({
        employeeId: id,
        name: id,
        email: `${id.toLowerCase()}@test.com`,
        password: 'employee123',
        role: 'employee',
        department: 'Finance',
        designation: 'Analyst',
        joiningDate,
        salary: { annualCtc: 360000, monthlyGross: 30000, basic: 30000, effectiveFrom: null },
      });
    // June 2025: 30 calendar days, starts on a Sunday.
    const mid = await make('MID', new Date(2025, 5, 16));
    const first = await make('FIRST', new Date(2025, 5, 1));
    const old = await make('OLD', new Date(2024, 0, 10));
    await make('LATER', new Date(2025, 6, 5));

    const run = async (month, dryRun = true) => {
      let body;
      const res = { status: () => res, json: (b) => ((body = b), res) };
      await runPayroll({ body: { month, year: 2025, dryRun } }, res);
      return body;
    };
    const slip = (r, u) => r.payslips.find((p) => p.userId.toString() === u._id.toString());

    const settings = await OrgSettings.getSettings();
    settings.salaryStructure.lopBasis = 'calendarDays';
    settings.salaryStructure.countAbsentAsLop = false;
    await settings.save();

    let june = await run(6);
    check('Joined 16 June: 15 of 30 days', slip(june, mid)?.netSalary, 15000);
    check('Joined on the 1st: full pay', slip(june, first)?.netSalary, 30000);
    check('Existing employee: full pay', slip(june, old)?.netSalary, 30000);
    check('Joined in July: skipped for June', /Joined after/.test(june.skipped.find((s) => s.employeeId === 'LATER')?.reason), true);
    check('Full pay the month after joining', slip(await run(7), mid)?.netSalary, 30000);

    settings.salaryStructure.lopBasis = 'workingDays';
    await settings.save();
    const w = slip(await run(6), mid);
    check('Working-day basis', w.netSalary, Math.round((30000 * w.lop.payableDays) / w.lop.workingDays));
    check('Working-day basis reduces pay', w.lop.preJoiningDays > 0 && w.netSalary < 30000, true);

    settings.salaryStructure.lopBasis = 'calendarDays';
    settings.salaryStructure.countAbsentAsLop = true;
    await settings.save();
    const a = slip(await run(6), mid);
    check('Days before joining not charged again as absent', a.lop.lopDetails.every((x) => x.date >= '2025-06-16'), true);
    check('Absences come off the prorated pay', a.netSalary, Math.max(0, 15000 - a.lop.lopAmount));

    settings.salaryStructure.countAbsentAsLop = false;
    await settings.save();
    await run(6, false);
    const saved = await Salary.findOne({ userId: mid._id, month: 6, year: 2025 });
    check('Saved payslip is prorated', saved?.netSalary, 15000);
    console.log('  remarks:', saved?.remarks);
  } catch (err) {
    failures += 1;
    console.error(err);
  }
  console.log(failures ? `\n❌ ${failures} check(s) failed` : '\n🎉 All mid-month joining checks passed');
  process.exit(failures ? 1 : 0);
})();
