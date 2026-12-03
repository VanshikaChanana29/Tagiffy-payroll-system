/**
 * Earned leave encashed yearly or monthly, and Casual/Sick leave.
 *
 * Runs against a throwaway in-memory MongoDB, so it never touches real data:
 *   node src/test_leave_encashment.js
 */
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Department = require('./models/Department');
const User = require('./models/User');
const Leave = require('./models/Leave');
const Salary = require('./models/Salary');
const OrgSettings = require('./models/OrgSettings');
const { buildSalaryBreakup } = require('./utils/salaryStructure');
const {
  allocateLeave,
  getLeaveBalance,
  getEncashableDays,
  parseDepartmentLeavePolicy,
} = require('./utils/leavePolicy');
const { applyLeave, updateLeaveStatus } = require('./controllers/leaveController');
const { runPayroll } = require('./controllers/payrollRunController');
const { createDepartment, updateDepartment } = require('./controllers/departmentController');

let failures = 0;
const check = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? '  ✅' : '  ❌'} ${label}${ok ? '' : ` — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
};

// Calls an Express handler and resolves with { status, body }.
const call = (handler, req) =>
  new Promise((resolve, reject) => {
    const res = {
      statusCode: 200,
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        resolve({ status: this.statusCode, body });
        return this;
      },
    };
    Promise.resolve(handler(req, res)).catch(reject);
  });

const pad = (n) => String(n).padStart(2, '0');
// First Monday of a month, as YYYY-MM-DD; Monday + n-1 days stays inside the week.
const monday = (year, month, offset = 0) => {
  const d = new Date(year, month - 1, 1);
  while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
  d.setDate(d.getDate() + offset);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};
const plusDays = (dateStr, n) => {
  const d = new Date(`${dateStr}T00:00:00`);
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const Y = new Date().getFullYear();
const CURRENT_MONTH = new Date().getMonth() + 1;

const makeUser = (overrides) =>
  User.create({
    password: 'secret123',
    salary: { ...buildSalaryBreakup(360000), effectiveFrom: new Date(Date.UTC(Y - 1, 0, 1)) },
    ...overrides,
  });

// Saves a leave with its months already allocated, as applyLeave would.
const saveLeave = async (user, leaveType, startDate, days, status) => {
  const month = startDate.slice(0, 7);
  const alloc = await allocateLeave(user, [{ month, days }], { leaveType });
  return Leave.create({
    userId: user._id,
    leaveType,
    startDate,
    endDate: plusDays(startDate, days - 1),
    daysCount: days,
    calendarDays: days,
    monthlyDays: alloc.monthlyDays,
    unpaidDays: alloc.unpaidDays,
    reason: 'test',
    status,
  });
};

(async () => {
  const mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  try {
    const settings = await OrgSettings.getSettings();
    settings.salaryStructure.countAbsentAsLop = false; // keep payroll to leave only
    await settings.save();

    console.log('\n📌 Department policy validation');
    check('valid policy accepted', parseDepartmentLeavePolicy({ mode: 'annualEncash', casualPerMonth: 1 }).value, {
      casualPerMonth: 1,
      mode: 'annualEncash',
    });
    check('unknown mode refused', !!parseDepartmentLeavePolicy({ mode: 'weekly' }).error, true);
    check('casual 0.3 refused', !!parseDepartmentLeavePolicy({ casualPerMonth: 0.3 }).error, true);

    await Department.create({
      name: 'Sales',
      leavePolicy: { earnedPerMonth: 1, mode: 'annualEncash', casualPerMonth: 1 },
    });
    await Department.create({ name: 'Ops', leavePolicy: { earnedPerMonth: 1 } });

    const admin = await makeUser({
      employeeId: 'ADM1',
      name: 'Admin',
      email: 'admin@test.com',
      role: 'admin',
      department: 'Ops',
    });
    const asha = await makeUser({
      employeeId: 'S1',
      name: 'Asha',
      email: 'asha@test.com',
      department: 'Sales',
      joiningDate: new Date(Y - 1, 5, 1),
    });
    const bilal = await makeUser({
      employeeId: 'S2',
      name: 'Bilal',
      email: 'bilal@test.com',
      department: 'Sales',
      joiningDate: new Date(Y, 0, 20), // after the 15th: earns from February
    });
    const chen = await makeUser({
      employeeId: 'O1',
      name: 'Chen',
      email: 'chen@test.com',
      department: 'Ops',
      joiningDate: new Date(Y - 1, 0, 1),
    });

    console.log('\n📌 Yearly earned leave accumulates');
    await saveLeave(asha, 'Paid', monday(Y, 2), 2, 'Approved'); // Feb: 2 of 2 accrued
    await saveLeave(asha, 'Paid', monday(Y, 3), 1, 'Pending'); // Mar: pending holds a day
    const febCheck = await Leave.findOne({ userId: asha._id, startDate: monday(Y, 2) });
    check('Feb: 2 days covered by Jan+Feb credit', febCheck.unpaidDays, 0);

    const bal = await getLeaveBalance(asha);
    check('mode is annualEncash', bal.mode, 'annualEncash');
    check('credit = months so far this year', bal.credit, CURRENT_MONTH);
    check('used / pending are year totals', [bal.used, bal.pending], [2, 1]);
    if (CURRENT_MONTH >= 3) check('available = credit − 3', bal.paid, CURRENT_MONTH - 3);
    check('casual credit this month', [bal.casualPerMonth, bal.casual], [1, 1]);

    console.log('\n📌 No borrowing from later months');
    const jan = await allocateLeave(asha, [{ month: `${Y}-01`, days: 2 }], { leaveType: 'Paid' });
    check('Jan request: Feb/Mar already use all accrued credit → unpaid', jan.unpaidDays, 2);
    const late = await allocateLeave(asha, [{ month: `${Y}-06`, days: 4 }], { leaveType: 'Paid' });
    check('Jun request: 6 accrued − 3 used = 3 covered, 1 unpaid', late.unpaidDays, 1);
    const cross = await allocateLeave(
      asha,
      [
        { month: `${Y}-12`, days: 2 },
        { month: `${Y + 1}-01`, days: 2 },
      ],
      { leaveType: 'Paid' }
    );
    check('Dec→Jan: new year starts from its own 1 day', cross.monthlyDays.map((m) => m.unpaidDays), [0, 1]);

    const bilalJan = await allocateLeave(bilal, [{ month: `${Y}-02`, days: 2 }], { leaveType: 'Paid' });
    check('joined after 15 Jan: only Feb credit by Feb', bilalJan.unpaidDays, 1);

    console.log('\n📌 Monthly-lapse department unchanged');
    const chenBal = await getLeaveBalance(chen);
    check('Ops: monthly credit only', [chenBal.mode, chenBal.credit, chenBal.casualPerMonth], ['monthlyLapse', 1, 0]);
    const chenAlloc = await allocateLeave(chen, [{ month: `${Y}-04`, days: 2 }], { leaveType: 'Paid' });
    check('Ops: 2 days in a month → 1 unpaid', chenAlloc.unpaidDays, 1);

    console.log('\n📌 Casual/Sick leave');
    const casualStart = monday(Y, 5);
    const applied = await call(applyLeave, {
      user: asha,
      body: { leaveType: 'Casual', startDate: casualStart, endDate: plusDays(casualStart, 1), reason: 'fever' },
    });
    check('apply Casual 2 days → created', applied.status, 201);
    check('1 covered, 1 unpaid', applied.body.leave?.unpaidDays, 1);

    const refused = await call(applyLeave, {
      user: chen,
      body: { leaveType: 'Casual', startDate: casualStart, endDate: casualStart, reason: 'fever' },
    });
    check('Casual refused where department has none', refused.status, 400);

    const approved = await call(updateLeaveStatus, {
      user: admin,
      params: { id: applied.body.leave._id.toString() },
      body: { status: 'Approved' },
    });
    check('approve Casual', approved.status, 200);

    const may = await call(runPayroll, { user: admin, body: { month: 5, year: Y, dryRun: true } });
    const ashaMay = may.body.payslips.find((p) => p.employeeId === 'S1');
    check('May payroll: 1 LOP day for casual beyond balance', ashaMay.lop.lopDays, 1);
    check(
      'May payroll: 1 casual day covered',
      ashaMay.lop.paidLeaveTaken.map((x) => x.type),
      ['Casual/Sick leave']
    );
    check('May payroll: no encashment', ashaMay.leaveEncashment, undefined);

    console.log('\n📌 Year-end encashment in December payroll');
    const encash = await getEncashableDays([asha, bilal, chen], Y);
    check('Asha: 12 − 3 earned days = 9', encash.get(asha._id.toString()), 9);
    check('Bilal: 11 credited (from Feb), none used', encash.get(bilal._id.toString()), 11);
    check('Ops employee not encashed', encash.has(chen._id.toString()), false);

    const preview = await call(runPayroll, { user: admin, body: { month: 12, year: Y, dryRun: true } });
    const ashaDec = preview.body.payslips.find((p) => p.employeeId === 'S1');
    check('per-day rate = 30000 / 30', ashaDec.leaveEncashment.perDayRate, 1000);
    check('encashment = 9 × 1000', ashaDec.leaveEncashment.amount, 9000);
    check('gross includes encashment', ashaDec.grossSalary, 39000);
    check(
      'Ops employee gets no encashment',
      preview.body.payslips.find((p) => p.employeeId === 'O1').leaveEncashment,
      undefined
    );
    check('totals carry encashment', preview.body.totals.leaveEncashment, 9000 + 11000);

    const commit = await call(runPayroll, { user: admin, body: { month: 12, year: Y, dryRun: false } });
    check('December payroll committed', commit.status, 201);
    const slip = await Salary.findOne({ userId: asha._id, month: 12, year: Y });
    check('payslip stores encashment', [slip.leaveEncashment, slip.leaveEncashmentDays], [9000, 9]);
    check('payslip gross includes it', slip.grossSalary, 39000);

    const again = await call(runPayroll, { user: admin, body: { month: 12, year: Y, dryRun: false } });
    check('second December run pays nobody again', again.body.created, 0);
    check('still one December payslip', await Salary.countDocuments({ userId: asha._id, month: 12, year: Y }), 1);

    console.log('\n📌 Monthly payout department');
    check('start month required', !!parseDepartmentLeavePolicy({ mode: 'monthlyEncash' }).error, true);
    check(
      'bad start month refused',
      !!parseDepartmentLeavePolicy({ mode: 'monthlyEncash', encashFrom: '2026-13' }).error,
      true
    );
    const created = await call(createDepartment, {
      body: {
        name: 'Video',
        leavePolicy: { earnedPerMonth: 2, mode: 'monthlyEncash', encashFrom: `${Y}-08`, casualPerMonth: 1 },
      },
    });
    check('department created with start month', created.body.department?.leavePolicy.encashFrom, `${Y}-08`);

    const video = (employeeId, joiningDate = new Date(Y - 1, 0, 1)) =>
      makeUser({ employeeId, name: employeeId, email: `${employeeId}@test.com`, department: 'Video', joiningDate });
    const v0 = await video('V0');
    const v1 = await video('V1');
    const v3 = await video('V3');
    const vPending = await video('VP');
    const vLate = await video('VL', new Date(Y, 7, 20)); // joins 20 Aug: no August credit
    await saveLeave(v1, 'Paid', monday(Y, 8), 1, 'Approved');
    await saveLeave(v3, 'Paid', monday(Y, 8), 3, 'Approved');
    await saveLeave(vPending, 'Paid', monday(Y, 8), 1, 'Pending');

    const payrollFor = async (month) => {
      const r = await call(runPayroll, { user: admin, body: { month, year: Y, dryRun: true } });
      return (id) => {
        const p = r.body.payslips.find((x) => x.employeeId === id);
        return [p.leaveEncashment?.days || 0, p.netSalary];
      };
    };
    const jul = await payrollFor(7);
    check('July, before start month: nothing paid', jul('V0'), [0, 30000]);
    const aug = await payrollFor(8);
    check('0 taken: 2 days paid', aug('V0'), [2, 32000]);
    check('1 taken: 1 day paid', aug('V1'), [1, 31000]);
    check('3 taken: none paid, 1 day LOP', [aug('V3')[0], aug('V3')[1] < 30000], [0, true]);
    check('pending leave counts as used', aug('VP'), [1, 31000]);
    check('joined 20 Aug: no credit, paid 12 of 31 days', aug('VL'), [0, 11613]);
    check('lapsing department: none paid', aug('O1'), [0, 30000]);
    check('yearly department: none paid in August', aug('S1'), [0, 30000]);
    const sep = await payrollFor(9);
    check('September: only its own 2 days', sep('V0'), [2, 32000]);

    const augRun = await call(runPayroll, { user: admin, body: { month: 8, year: Y, dryRun: false } });
    check('August payroll committed', augRun.status, 201);
    const augSlip = await Salary.findOne({ userId: v0._id, month: 8, year: Y });
    check('payslip stores the payout', [augSlip.leaveEncashment, augSlip.leaveEncashmentDays, augSlip.netSalary], [2000, 2, 32000]);

    await Salary.deleteMany({ month: 12, year: Y });
    const dec = await payrollFor(12);
    check('December: monthly pays 2, not the year', dec('V0'), [2, 32000]);
    check('December: yearly department still pays the year', dec('S1'), [9, 39000]);

    const switched = await call(updateDepartment, {
      params: { id: created.body.department._id.toString() },
      body: { leavePolicy: { mode: 'monthlyLapse', encashFrom: null } },
    });
    check('switched back to lapsing', switched.status, 200);
    check('lapsing again: nothing paid', (await payrollFor(9))('V0'), [0, 30000]);
  } catch (err) {
    failures += 1;
    console.error('❌ Test crashed:', err);
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
  }

  console.log(failures ? `\n❌ ${failures} check(s) failed` : '\n✅ All leave encashment checks passed');
  process.exit(failures ? 1 : 0);
})();
