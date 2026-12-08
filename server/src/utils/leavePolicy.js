/**
 * Leave balances. Two kinds of leave draw on a balance:
 *
 * Earned leave (stored as 'Paid') is credited at the start of every month at a
 * rate set per department (or per employee, overriding the department). What
 * happens to unused days depends on the department's mode:
 *   - 'monthlyLapse' (default): unused days lapse at month end.
 *   - 'annualEncash': unused days accumulate through the calendar year, and
 *     whatever is left at the end of December is paid out as cash in
 *     December's payroll. January starts again from zero.
 *   - 'monthlyEncash': nothing carries forward, and each month's unused days
 *     are paid out as cash in that month's payroll. Months before the
 *     department's encashFrom lapse as usual.
 *
 * Casual/Sick leave (stored as 'Casual') is credited monthly at the
 * department's casualPerMonth rate (0 = not offered) and always lapses at
 * month end. It is never encashed.
 *
 * HR can correct a balance by hand (LeaveAdjustment): the correction's days are
 * added to the credit of the month it was made in, so they follow the same
 * rules as that month's credit.
 *
 * Nothing is stored as a running balance. Balances are always computed from
 * the credits and the leaves themselves (pending + approved), so a new month or
 * year simply starts from the credit again, approving can never double-deduct,
 * cancelling frees days automatically, and a rate change applies at once.
 */
const { format, parseISO, startOfMonth, endOfMonth, addMonths } = require('date-fns');
const Leave = require('../models/Leave');
const Department = require('../models/Department');
const LeaveAdjustment = require('../models/LeaveAdjustment');
const OrgSettings = require('../models/OrgSettings');
const { countWorkingDays } = require('./attendanceRules');

const DEFAULT_EARNED_PER_MONTH = 1;

const LEAVE_MODES = ['monthlyLapse', 'annualEncash', 'monthlyEncash'];
const DEFAULT_MODE = 'monthlyLapse';

// An encashed day of leave pays monthly pay divided by this.
const ENCASHMENT_DAY_DIVISOR = 30;

// Someone who joins after the 15th starts earning from the following month.
const JOINING_CUTOFF_DAY = 15;

const monthKey = (date) => format(date, 'yyyy-MM');
const currentMonthKey = () => monthKey(new Date());
const monthLabel = (month) => format(parseISO(`${month}-01`), 'MMM yyyy');
const yearMonths = (year) =>
  Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
// Every month of every calendar year the given months fall in.
const monthsOfYears = (months) => [
  ...new Set(months.flatMap((m) => yearMonths(m.slice(0, 4)))),
];

const hasRate = (value) => value !== null && value !== undefined;

/** Every department's policy, loaded once per request. */
const loadPolicyContext = async (settings = null) => {
  const [orgSettings, departments] = await Promise.all([
    settings || OrgSettings.getSettings(),
    Department.find().select('name leavePolicy'),
  ]);

  const defaultRate = orgSettings.leavePolicy?.earnedPerMonth ?? DEFAULT_EARNED_PER_MONTH;
  const deptRates = new Map();
  const deptCasual = new Map();
  const deptModes = new Map();
  const deptEncashFrom = new Map();
  departments.forEach((d) => {
    const p = d.leavePolicy || {};
    if (hasRate(p.earnedPerMonth)) deptRates.set(d.name, p.earnedPerMonth);
    if (hasRate(p.casualPerMonth)) deptCasual.set(d.name, p.casualPerMonth);
    if (LEAVE_MODES.includes(p.mode)) deptModes.set(d.name, p.mode);
    if (p.encashFrom) deptEncashFrom.set(d.name, p.encashFrom);
  });

  return { defaultRate, deptRates, deptCasual, deptModes, deptEncashFrom };
};

/**
 * Where a user's monthly earned rate comes from: their own override, else
 * their department's rate, else the company default.
 */
const resolveEarnedRate = (user, ctx) => {
  if (hasRate(user.leavePolicy?.earnedPerMonth)) {
    return { rate: user.leavePolicy.earnedPerMonth, source: 'employee' };
  }
  if (ctx.deptRates.has(user.department)) {
    return { rate: ctx.deptRates.get(user.department), source: 'department' };
  }
  return { rate: ctx.defaultRate, source: 'company' };
};

const earnedPerMonthFor = (user, ctx) => resolveEarnedRate(user, ctx).rate;
const casualPerMonthFor = (user, ctx) => ctx.deptCasual.get(user.department) || 0;
// The mode follows the employee's current department for the whole year.
const leaveModeFor = (user, ctx) => ctx.deptModes.get(user.department) || DEFAULT_MODE;
// Whether unused earned leave of `month` (YYYY-MM) is paid out in that month.
const paysOutMonthly = (user, month, ctx) => {
  const from = ctx.deptEncashFrom.get(user.department);
  return leaveModeFor(user, ctx) === 'monthlyEncash' && !!from && month >= from;
};

const adjustmentKey = (userId, leaveType, month) => `${userId}|${leaveType}|${month}`;

/**
 * Returns a copy of `ctx` that also knows the HR corrections of the given users
 * in the given months. Every function that computes balances calls this, so a
 * ctx passed in from outside never needs it.
 */
const withAdjustments = async (ctx, userIds, months) => {
  const adjustments = new Map();
  if (userIds.length && months.length) {
    const rows = await LeaveAdjustment.find({
      userId: { $in: userIds },
      month: { $in: [...new Set(months)] },
    }).select('userId leaveType month days');
    rows.forEach((r) => {
      const key = adjustmentKey(r.userId.toString(), r.leaveType, r.month);
      adjustments.set(key, (adjustments.get(key) || 0) + r.days);
    });
  }
  return { ...ctx, adjustments };
};

const adjustmentFor = (user, month, ctx, leaveType) =>
  ctx.adjustments?.get(adjustmentKey(user._id.toString(), leaveType, month)) || 0;

/**
 * What one employee is credited for one month, honouring their joining date,
 * plus any HR correction made in that month. May be negative when HR lowered a
 * yearly balance below this month's credit.
 */
const creditForMonth = (user, month, ctx, leaveType = 'Paid') => {
  const adjustment = adjustmentFor(user, month, ctx, leaveType);
  const rate = leaveType === 'Casual' ? casualPerMonthFor(user, ctx) : earnedPerMonthFor(user, ctx);
  if (!user.joiningDate) return rate + adjustment;

  const joining = new Date(user.joiningDate);
  const joiningMonth = monthKey(joining);
  if (month < joiningMonth) return adjustment;
  if (month === joiningMonth && joining.getDate() > JOINING_CUTOFF_DAY) return adjustment;
  return rate + adjustment;
};

/** Splits a leave range into working days per month, e.g. a request over a month end. */
const splitWorkingDaysByMonth = (startDate, endDate, settings, holidayMap, weeklyOffDays) => {
  const result = [];
  let cursor = startOfMonth(parseISO(startDate));
  const last = parseISO(endDate);

  while (cursor <= last) {
    const segStart = format(cursor, 'yyyy-MM-dd') < startDate ? startDate : format(cursor, 'yyyy-MM-dd');
    const monthEndStr = format(endOfMonth(cursor), 'yyyy-MM-dd');
    const segEnd = monthEndStr > endDate ? endDate : monthEndStr;

    const { workingDays } = countWorkingDays(segStart, segEnd, settings, holidayMap, weeklyOffDays);
    if (workingDays > 0) result.push({ month: monthKey(cursor), days: workingDays });

    cursor = addMonths(cursor, 1);
  }
  return result;
};

// Leaves saved before monthlyDays existed are charged to their start month.
const leaveDaysByMonth = (leave) =>
  leave.monthlyDays?.length
    ? leave.monthlyDays
    : [{ month: leave.startDate.slice(0, 7), days: leave.daysCount }];

/**
 * Leave of one type already taken per user per month, as
 * Map(userId -> Map(month -> { approved, pending })).
 */
const getUsage = async (userIds, months, { leaveType = 'Paid', excludeLeaveId = null } = {}) => {
  const sorted = [...months].sort();
  const query = {
    userId: { $in: userIds },
    leaveType,
    status: { $in: ['Pending', 'Approved'] },
    startDate: { $lte: format(endOfMonth(parseISO(`${sorted[sorted.length - 1]}-01`)), 'yyyy-MM-dd') },
    endDate: { $gte: `${sorted[0]}-01` },
  };
  if (excludeLeaveId) query._id = { $ne: excludeLeaveId };

  const leaves = await Leave.find(query).select('userId startDate daysCount monthlyDays status');

  const usage = new Map();
  leaves.forEach((leave) => {
    const uid = leave.userId.toString();
    if (!usage.has(uid)) usage.set(uid, new Map());
    const byMonth = usage.get(uid);

    // Days beyond the credit are loss of pay, not covered leave, so they don't
    // use up the balance.
    leaveDaysByMonth(leave).forEach(({ month, days, unpaidDays = 0 }) => {
      if (!months.includes(month)) return;
      const covered = Math.max(0, days - unpaidDays);
      const entry = byMonth.get(month) || { approved: 0, pending: 0 };
      if (leave.status === 'Approved') entry.approved += covered;
      else entry.pending += covered;
      byMonth.set(month, entry);
    });
  });
  return usage;
};

const usageIn = (byMonth, month) => byMonth?.get(month) || { approved: 0, pending: 0 };
const usedIn = (byMonth, month) => {
  const e = usageIn(byMonth, month);
  return e.approved + e.pending;
};

/**
 * Days of leave that can still be covered in `month`.
 *
 * Lapsing leave: that month's credit less what it has already used.
 *
 * Yearly earned leave: credit accrues month by month and nothing may be
 * borrowed from a later month. Leave in month m can only be covered if, for
 * every month k from m to December, the leave covered up to k still fits the
 * credit accrued up to k. So the room left in m is the smallest such margin.
 */
const availableIn = (user, month, byMonth, ctx, leaveType) => {
  if (leaveType === 'Casual' || leaveModeFor(user, ctx) !== 'annualEncash') {
    return Math.max(0, creditForMonth(user, month, ctx, leaveType) - usedIn(byMonth, month));
  }

  let cumCredit = 0;
  let cumUsed = 0;
  let room = Infinity;
  yearMonths(month.slice(0, 4)).forEach((k) => {
    cumCredit += creditForMonth(user, k, ctx, 'Paid');
    cumUsed += usedIn(byMonth, k);
    if (k >= month) room = Math.min(room, cumCredit - cumUsed);
  });
  return Math.max(0, room);
};

/**
 * Earned leave left to pay out for a calendar year: the full year's credit less
 * the leave it covered. Zero unless the employee's department encashes.
 */
const encashableDaysFrom = (user, year, byMonth, ctx) => {
  if (leaveModeFor(user, ctx) !== 'annualEncash') return 0;
  const months = yearMonths(year);
  const credit = months.reduce((sum, m) => sum + creditForMonth(user, m, ctx, 'Paid'), 0);
  const used = months.reduce((sum, m) => sum + usedIn(byMonth, m), 0);
  return Math.max(0, credit - used);
};

/**
 * The balance object the app shows. `paid` is the earned leave available right
 * now and `credit` what has been credited for the period (this month, or the
 * year so far for yearly leave); both keep their names so existing screens
 * read them unchanged.
 */
const buildBalance = (user, month, paidUsage, casualUsage, ctx) => {
  const uid = user._id.toString();
  const paidByMonth = paidUsage.get(uid);
  const casualByMonth = casualUsage.get(uid);
  // Until its start month, a monthly payout department still lapses.
  const deptMode = leaveModeFor(user, ctx);
  const mode =
    deptMode === 'monthlyEncash' && !paysOutMonthly(user, month, ctx) ? 'monthlyLapse' : deptMode;
  const { rate, source } = resolveEarnedRate(user, ctx);

  let credit;
  let used;
  let pending;
  if (mode === 'annualEncash') {
    // Year to date: everything credited so far this year, and every earned day
    // taken or booked this year (including later months).
    const months = yearMonths(month.slice(0, 4));
    credit = months
      .filter((m) => m <= month)
      .reduce((sum, m) => sum + creditForMonth(user, m, ctx, 'Paid'), 0);
    used = months.reduce((sum, m) => sum + usageIn(paidByMonth, m).approved, 0);
    pending = months.reduce((sum, m) => sum + usageIn(paidByMonth, m).pending, 0);
  } else {
    credit = creditForMonth(user, month, ctx, 'Paid');
    ({ approved: used, pending } = usageIn(paidByMonth, month));
  }

  const casualEntry = usageIn(casualByMonth, month);
  const casualCredit = creditForMonth(user, month, ctx, 'Casual');

  return {
    month,
    mode,
    earnedPerMonth: rate,
    rateSource: source,
    credit: Math.max(0, credit),
    used,
    pending,
    paid: availableIn(user, month, paidByMonth, ctx, 'Paid'),
    casualPerMonth: casualPerMonthFor(user, ctx),
    casualCredit: Math.max(0, casualCredit),
    casualUsed: casualEntry.approved,
    casualPending: casualEntry.pending,
    casual: availableIn(user, month, casualByMonth, ctx, 'Casual'),
    sick: 0,
    unpaid: 0,
  };
};

const loadBalanceUsage = async (userIds, month) => {
  const months = yearMonths(month.slice(0, 4));
  const [paidUsage, casualUsage] = await Promise.all([
    getUsage(userIds, months, { leaveType: 'Paid' }),
    getUsage(userIds, [month], { leaveType: 'Casual' }),
  ]);
  return { paidUsage, casualUsage };
};

/** This month's leave balance for one user. */
const getLeaveBalance = async (user, ctx = null) => {
  const month = currentMonthKey();
  const policy = await withAdjustments(ctx || (await loadPolicyContext()), [user._id], yearMonths(month.slice(0, 4)));
  const { paidUsage, casualUsage } = await loadBalanceUsage([user._id], month);
  return buildBalance(user, month, paidUsage, casualUsage, policy);
};

/**
 * Returns plain copies of the given users with `leaveBalance` replaced by this
 * month's computed balance. Users need department, joiningDate and _id.
 */
const withLeaveBalances = async (users) => {
  if (!users.length) return [];
  const month = currentMonthKey();
  const ctx = await withAdjustments(
    await loadPolicyContext(),
    users.map((u) => u._id),
    yearMonths(month.slice(0, 4))
  );
  const { paidUsage, casualUsage } = await loadBalanceUsage(users.map((u) => u._id), month);

  return users.map((u) => {
    const obj = typeof u.toJSON === 'function' ? u.toJSON() : { ...u };
    obj.leaveBalance = buildBalance(u, month, paidUsage, casualUsage, ctx);
    return obj;
  });
};

/**
 * Splits an Earned or Casual leave request against the balance month by month.
 * Days the balance doesn't cover are not refused: they become unpaid (loss of
 * pay). Returns { monthlyDays, unpaidDays, note } where each month carries its
 * own unpaidDays and `note` explains the excess (null when fully covered). Pass
 * excludeLeaveId when re-allocating a request that is already counted.
 */
const allocateLeave = async (
  user,
  monthlyDays,
  { leaveType = 'Paid', excludeLeaveId = null, ctx = null } = {}
) => {
  const requested = [...monthlyDays].sort((a, b) => a.month.localeCompare(b.month));
  const months =
    leaveType === 'Paid' ? monthsOfYears(requested.map((m) => m.month)) : requested.map((m) => m.month);
  const policy = await withAdjustments(ctx || (await loadPolicyContext()), [user._id], months);
  const usage = await getUsage([user._id], months, { leaveType, excludeLeaveId });
  const uid = user._id.toString();
  if (!usage.has(uid)) usage.set(uid, new Map());
  const byMonth = usage.get(uid);

  const notes = [];
  const allocated = requested.map(({ month, days }) => {
    const available = availableIn(user, month, byMonth, policy, leaveType);
    const unpaidDays = Math.max(0, days - available);
    if (unpaidDays > 0) {
      notes.push(`${unpaidDays} of ${days} day(s) in ${monthLabel(month)}`);
    }
    // Later months of the same request see what this month just used.
    const entry = usageIn(byMonth, month);
    byMonth.set(month, { ...entry, pending: entry.pending + (days - unpaidDays) });
    return { month, days, unpaidDays };
  });

  const label = leaveType === 'Casual' ? 'Casual/Sick' : 'Earned';
  const unpaidDays = allocated.reduce((sum, m) => sum + m.unpaidDays, 0);
  return {
    monthlyDays: allocated,
    unpaidDays,
    note: notes.length
      ? `${label} leave balance is not enough: ${notes.join(', ')} will be unpaid and deducted from salary.`
      : null,
  };
};

// Kept for callers that only deal with earned leave.
const allocateEarned = (user, monthlyDays, opts = {}) =>
  allocateLeave(user, monthlyDays, { ...opts, leaveType: 'Paid' });

/**
 * Year-end encashment for several employees, as Map(userId -> days). Only
 * employees whose department encashes get an entry.
 */
const getEncashableDays = async (users, year, ctx = null) => {
  const base = ctx || (await loadPolicyContext());
  const eligible = users.filter((u) => leaveModeFor(u, base) === 'annualEncash');
  const result = new Map();
  if (!eligible.length) return result;
  const policy = await withAdjustments(base, eligible.map((u) => u._id), yearMonths(year));

  const usage = await getUsage(eligible.map((u) => u._id), yearMonths(year), { leaveType: 'Paid' });
  eligible.forEach((u) => {
    const uid = u._id.toString();
    result.set(uid, encashableDaysFrom(u, String(year), usage.get(uid), policy));
  });
  return result;
};

/**
 * Earned days to pay out in one month's payroll, as Map(userId -> days): that
 * month's unused days for departments that pay monthly, and in December the
 * year's unused days for departments that pay yearly.
 */
const getPayrollEncashment = async (users, year, month, ctx = null) => {
  const policy = ctx || (await loadPolicyContext());
  const result = month === 12 ? await getEncashableDays(users, year, policy) : new Map();

  const key = `${year}-${String(month).padStart(2, '0')}`;
  const monthly = users.filter((u) => paysOutMonthly(u, key, policy));
  if (!monthly.length) return result;

  const usage = await getUsage(monthly.map((u) => u._id), [key], { leaveType: 'Paid' });
  const monthlyPolicy = await withAdjustments(policy, monthly.map((u) => u._id), [key]);
  monthly.forEach((u) => {
    const uid = u._id.toString();
    result.set(uid, availableIn(u, key, usage.get(uid), monthlyPolicy, 'Paid'));
  });
  return result;
};

/**
 * Validates an admin-entered monthly credit: 0-31 days in half-day steps.
 * With allowNull (departments, employees), an empty value means "fall back to
 * the next level up".
 * Returns { value } or { error }.
 */
const parseEarnedPerMonth = (raw, { allowNull = false, label = 'Earned leave per month' } = {}) => {
  if (raw === null || raw === undefined || raw === '') {
    return allowNull ? { value: null } : { error: `${label} is required.` };
  }
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0 || value > 31 || !Number.isInteger(value * 2)) {
    return { error: `${label} must be between 0 and 31, in steps of 0.5.` };
  }
  return { value };
};

/**
 * Validates a department's full leave policy from a request body. Only fields
 * present are returned, so a partial update leaves the rest alone.
 * Returns { value } or { error }.
 */
const parseDepartmentLeavePolicy = (raw = {}) => {
  const value = {};
  if (raw.earnedPerMonth !== undefined) {
    const earned = parseEarnedPerMonth(raw.earnedPerMonth, { allowNull: true });
    if (earned.error) return { error: earned.error };
    value.earnedPerMonth = earned.value;
  }
  if (raw.casualPerMonth !== undefined) {
    const casual = parseEarnedPerMonth(raw.casualPerMonth, {
      allowNull: true,
      label: 'Casual/Sick leave per month',
    });
    if (casual.error) return { error: casual.error };
    value.casualPerMonth = casual.value;
  }
  if (raw.mode !== undefined) {
    const mode = raw.mode || DEFAULT_MODE;
    if (!LEAVE_MODES.includes(mode)) {
      return { error: `Leave mode must be one of: ${LEAVE_MODES.join(', ')}.` };
    }
    if (mode === 'monthlyEncash' && !raw.encashFrom) {
      return { error: 'Choose the month from which unused leave is paid out.' };
    }
    value.mode = mode;
  }
  if (raw.encashFrom !== undefined) {
    const from = raw.encashFrom || null;
    if (from !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(from)) {
      return { error: 'Payout start month must be in YYYY-MM format.' };
    }
    value.encashFrom = from;
  }
  return { value };
};

module.exports = {
  DEFAULT_EARNED_PER_MONTH,
  LEAVE_MODES,
  ENCASHMENT_DAY_DIVISOR,
  parseEarnedPerMonth,
  parseDepartmentLeavePolicy,
  loadPolicyContext,
  earnedPerMonthFor,
  casualPerMonthFor,
  leaveModeFor,
  splitWorkingDaysByMonth,
  currentMonthKey,
  getLeaveBalance,
  withLeaveBalances,
  allocateLeave,
  allocateEarned,
  getEncashableDays,
  getPayrollEncashment,
};
