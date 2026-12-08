/**
 * HR sets an employee's leave balance by hand (LeaveAdjustment).
 *
 * Runs against a throwaway in-memory MongoDB, so it never touches real data:
 *   node src/test_leave_adjustment.js
 */
const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const Department = require('./models/Department');
const User = require('./models/User');
const OrgSettings = require('./models/OrgSettings');
const LeaveAdjustment = require('./models/LeaveAdjustment');
const { getLeaveBalance, getEncashableDays, allocateLeave, withLeaveBalances } = require('./utils/leavePolicy');
const {
  createLeaveAdjustment,
  getLeaveAdjustments,
  deleteLeaveAdjustment,
} = require('./controllers/leaveAdjustmentController');

let failures = 0;
const check = (label, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures += 1;
  console.log(`${ok ? '  ✅' : '  ❌'} ${label}${ok ? '' : ` — expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`}`);
};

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

const Y = new Date().getFullYear();
const M = new Date().getMonth() + 1;
const KEY = `${Y}-${String(M).padStart(2, '0')}`;

(async () => {
  const mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());

  try {
    await OrgSettings.getSettings();
    await Department.create({
      name: 'Insta',
      leavePolicy: { earnedPerMonth: 1, mode: 'annualEncash', casualPerMonth: 1 },
    });
    await Department.create({ name: 'Tube', leavePolicy: { earnedPerMonth: 2 } });

    const admin = await User.create({
      employeeId: 'A1', name: 'Admin', email: 'a@t.com', password: 'secret123', role: 'admin', department: 'Tube',
    });
    const ritu = await User.create({
      employeeId: 'I1', name: 'Ritu', email: 'r@t.com', password: 'secret123', department: 'Insta',
      joiningDate: new Date(Y - 1, 0, 1),
    });
    const tara = await User.create({
      employeeId: 'T1', name: 'Tara', email: 't@t.com', password: 'secret123', department: 'Tube',
      joiningDate: new Date(Y - 1, 0, 1),
    });
    const set = (user, body) =>
      call(createLeaveAdjustment, { params: { id: user._id.toString() }, body, user: admin });

    console.log('\n📌 Validation');
    check('missing reason refused', (await set(ritu, { leaveType: 'Paid', balance: 2 })).status, 400);
    check('negative refused', (await set(ritu, { leaveType: 'Paid', balance: -1, reason: 'x' })).status, 400);
    check('0.3 refused', (await set(ritu, { leaveType: 'Paid', balance: 0.3, reason: 'x' })).status, 400);
    check('CL/SL refused where not offered', (await set(tara, { leaveType: 'Casual', balance: 1, reason: 'x' })).status, 400);
    check('same balance refused', (await set(ritu, { leaveType: 'Paid', balance: M, reason: 'x' })).status, 400);

    console.log('\n📌 Yearly earned: lower the balance');
    const down = await set(ritu, { leaveType: 'Paid', balance: 0.5, reason: 'taken before portal' });
    check('saved', down.status, 201);
    check('stored difference', down.body.adjustment.days, 0.5 - M);
    check('balance now 0.5', down.body.updatedBalance.paid, 0.5);
    const listed = await withLeaveBalances([ritu]);
    check('directory sees it too', listed[0].leaveBalance.paid, 0.5);
    check('December payout follows', (await getEncashableDays([ritu], Y)).get(ritu._id.toString()), 0.5 + (12 - M));
    const req = await allocateLeave(ritu, [{ month: KEY, days: 2 }], { leaveType: 'Paid' });
    check('leave beyond corrected balance is unpaid', req.unpaidDays, 1.5);

    console.log('\n📌 Raise it again and CL/SL');
    const up = await set(ritu, { leaveType: 'Paid', balance: 5, reason: 'correction' });
    check('balance now 5', up.body.updatedBalance.paid, 5);
    const cl = await set(ritu, { leaveType: 'Casual', balance: 0, reason: 'sick leave on 2nd' });
    check('CL/SL now 0', cl.body.updatedBalance.casual, 0);
    check('earned untouched by CL/SL', cl.body.updatedBalance.paid, 5);

    console.log('\n📌 Monthly department');
    const t = await set(tara, { leaveType: 'Paid', balance: 3, reason: 'bonus day' });
    check('monthly balance 3', t.body.updatedBalance.paid, 3);

    console.log('\n📌 History and undo');
    const hist = await call(getLeaveAdjustments, { params: { id: ritu._id.toString() } });
    check('three corrections, newest first', hist.body.adjustments.map((a) => a.leaveType), ['Casual', 'Paid', 'Paid']);
    const undo = await call(deleteLeaveAdjustment, {
      params: { id: ritu._id.toString(), adjustmentId: up.body.adjustment._id.toString() },
    });
    check('undo restores 0.5', undo.body.updatedBalance.paid, 0.5);
    const old = await LeaveAdjustment.create({
      userId: ritu._id, leaveType: 'Paid', month: `${Y - 1}-01`, days: 1, balanceBefore: 0, balanceAfter: 1,
      reason: 'old', createdBy: admin._id,
    });
    const undoOld = await call(deleteLeaveAdjustment, {
      params: { id: ritu._id.toString(), adjustmentId: old._id.toString() },
    });
    check("older month's correction can't be undone", undoOld.status, 400);
    check('last year does not leak into this year', (await getLeaveBalance(ritu)).paid, 0.5);
  } catch (err) {
    failures += 1;
    console.error('❌ Test crashed:', err);
  } finally {
    await mongoose.disconnect();
    await mongo.stop();
  }

  console.log(failures ? `\n❌ ${failures} check(s) failed` : '\n✅ All leave adjustment checks passed');
  process.exit(failures ? 1 : 0);
})();
