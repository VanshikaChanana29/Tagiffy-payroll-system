const { format, startOfMonth, endOfMonth, eachDayOfInterval } = require('date-fns');
const User = require('../models/User');
const Salary = require('../models/Salary');
const Leave = require('../models/Leave');
const Attendance = require('../models/Attendance');
const OrgSettings = require('../models/OrgSettings');
const { isWorkingDay } = require('../utils/attendanceRules');
const { getHolidayMap } = require('./holidayController');
const { perDaySalary, round, salaryForMonth } = require('../utils/salaryStructure');
const {
  planAdvanceRecovery,
  getPendingAdvancesByUser,
  recordAdvanceRecovery,
} = require('./salaryAdvanceController');
const { getIncentivesByUser } = require('./incentiveController');
const { resolveOfficeLocationId, officeNameById } = require('../utils/officeLocations');
const {
  loadPolicyContext,
  getPayrollEncashment,
  ENCASHMENT_DAY_DIVISOR,
} = require('../utils/leavePolicy');

const LEAVE_LABELS = { Paid: 'Earned leave', Casual: 'Casual/Sick leave', Sick: 'Sick leave' };

/**
 * Loss-of-pay days for one employee in one month.
 *
 * Unpaid leave is counted only on working days, and only once — a day that is
 * both marked absent and covered by unpaid leave must not be charged twice.
 * `skipAbsences` is for attendance-exempt employees, who never punch, so a
 * missing record says nothing about whether they worked.
 */
const calculateLopDays = async (
  employee,
  monthStart,
  monthEnd,
  settings,
  holidayMap = {},
  { skipAbsences = false } = {}
) => {
  const fromStr = format(monthStart, 'yyyy-MM-dd');
  const toStr = format(monthEnd, 'yyyy-MM-dd');

  const lopDates = new Set();
  // Why each loss-of-pay date was charged, so HR can see it in the preview.
  const lopReasons = new Map();
  const chargeLop = (dateStr, reason) => {
    if (lopDates.has(dateStr)) return;
    lopDates.add(dateStr);
    lopReasons.set(dateStr, reason);
  };
  // Approved earned/casual/sick leave working days the balance covered (no deduction).
  const paidLeaveTaken = [];

  // 1. Approved unpaid leave.
  const unpaidLeaves = await Leave.find({
    userId: employee._id,
    status: 'Approved',
    leaveType: 'Unpaid',
    startDate: { $lte: toStr },
    endDate: { $gte: fromStr },
  });

  unpaidLeaves.forEach((leave) => {
    const cursor = new Date(`${leave.startDate}T00:00:00`);
    const end = new Date(`${leave.endDate}T00:00:00`);
    while (cursor <= end) {
      const dateStr = format(cursor, 'yyyy-MM-dd');
      if (
        dateStr >= fromStr &&
        dateStr <= toStr &&
        isWorkingDay(cursor, settings, holidayMap, employee.weeklyOffDays)
      ) {
        chargeLop(dateStr, 'Unpaid leave');
      }
      cursor.setDate(cursor.getDate() + 1);
    }
  });

  // 2. Earned or casual leave taken beyond the balance. The leave is approved,
  // but its excess days (stored per month) are loss of pay; the last working
  // days of the leave within this month are the ones charged.
  const monthKey = fromStr.slice(0, 7);
  const paidLeaveDates = new Set();
  const paidLeaves = await Leave.find({
    userId: employee._id,
    status: 'Approved',
    leaveType: { $in: ['Paid', 'Casual', 'Sick'] },
    startDate: { $lte: toStr },
    endDate: { $gte: fromStr },
  });
  paidLeaves.forEach((leave) => {
    const workingDates = [];
    const cursor = new Date(`${leave.startDate}T00:00:00`);
    const end = new Date(`${leave.endDate}T00:00:00`);
    while (cursor <= end) {
      const dateStr = format(cursor, 'yyyy-MM-dd');
      paidLeaveDates.add(dateStr);
      if (
        dateStr >= fromStr &&
        dateStr <= toStr &&
        isWorkingDay(cursor, settings, holidayMap, employee.weeklyOffDays)
      ) {
        workingDates.push(dateStr);
      }
      cursor.setDate(cursor.getDate() + 1);
    }

    const excess = (leave.monthlyDays || []).find((m) => m.month === monthKey)?.unpaidDays || 0;
    const cut = Math.max(0, workingDates.length - Math.ceil(excess));
    const label = LEAVE_LABELS[leave.leaveType] || 'Earned leave';
    workingDates.slice(0, cut).forEach((d) => {
      paidLeaveTaken.push({ date: d, type: label });
    });
    workingDates.slice(cut).forEach((d) => {
      chargeLop(d, `${label} beyond balance`);
    });
  });

  const unpaidLeaveDays = lopDates.size;
  let absentDays = 0;

  // 3. Absent working days, if the organisation charges for them.
  if (settings.salaryStructure?.countAbsentAsLop && !skipAbsences) {

    const records = await Attendance.find({
      userId: employee._id,
      date: { $gte: fromStr, $lte: toStr },
    });
    const recordMap = {};
    records.forEach((r) => {
      recordMap[r.date] = r;
    });

    const joiningDate = employee.joiningDate ? new Date(employee.joiningDate) : null;
    if (joiningDate) joiningDate.setHours(0, 0, 0, 0);
    const today = new Date();

    eachDayOfInterval({ start: monthStart, end: monthEnd }).forEach((day) => {
      const dateStr = format(day, 'yyyy-MM-dd');

      // Skip non-working days, the future, days before joining, approved paid
      // leave, and days that already have an attendance record.
      if (!isWorkingDay(day, settings, holidayMap, employee.weeklyOffDays)) return;
      if (day > today) return;
      if (joiningDate && day < joiningDate) return;
      if (paidLeaveDates.has(dateStr)) return;
      if (lopDates.has(dateStr)) return;
      if (recordMap[dateStr]) return;

      chargeLop(dateStr, 'Absent (no attendance)');
      absentDays += 1;
    });
  }

  const lopDetails = [...lopDates]
    .sort()
    .map((date) => ({ date, reason: lopReasons.get(date) }));
  paidLeaveTaken.sort((a, b) => a.date.localeCompare(b.date));

  return { lopDays: lopDates.size, unpaidLeaveDays, absentDays, lopDetails, paidLeaveTaken };
};

/** The employee's first day at local midnight, or null when not recorded. */
const joiningDayOf = (employee) => {
  if (!employee.joiningDate) return null;
  const day = new Date(employee.joiningDate);
  day.setHours(0, 0, 0, 0);
  return day;
};

const joinedAfterMonth = (employee, month, year) => {
  const joiningDay = joiningDayOf(employee);
  return !!joiningDay && joiningDay > endOfMonth(new Date(year, month - 1, 1));
};

/**
 * Builds the payslip figures for one employee for one month.
 */
const buildPayslipForEmployee = async (employee, month, year, settings) => {
  const monthStart = startOfMonth(new Date(year, month - 1, 1));
  const monthEnd = endOfMonth(monthStart);

  const holidayMap = await getHolidayMap(
    format(monthStart, 'yyyy-MM-dd'),
    format(monthEnd, 'yyyy-MM-dd'),
    employee.department,
    employee.officeLocationId
  );

  const days = eachDayOfInterval({ start: monthStart, end: monthEnd });
  const calendarDays = days.length;
  const workingDays = days.filter((d) =>
    isWorkingDay(d, settings, holidayMap, employee.weeklyOffDays)
  ).length;

  // The structure in effect for this month, not simply the latest one: an
  // increment entered today but effective from next month must not touch
  // this month's pay.
  const salary = salaryForMonth(employee, month, year) || {};
  const monthlyGross = Number(salary.monthlyGross) || 0;

  const { lopDays, unpaidLeaveDays, absentDays, lopDetails, paidLeaveTaken } = await calculateLopDays(
    employee,
    monthStart,
    monthEnd,
    settings,
    holidayMap,
    { skipAbsences: !!employee.attendanceExempt }
  );

  const dayRate = perDaySalary(monthlyGross, { calendarDays, workingDays }, settings);
  // Payslips are shown in whole rupees; per-day division otherwise leaves paise.
  const lopAmount = Math.min(monthlyGross, Math.round(dayRate * lopDays));

  // Someone who joined mid-month earns only from their first day. Days are
  // counted on the same basis (calendar or working) as the per-day rate.
  const joiningDay = joiningDayOf(employee);
  const usesWorkingDays = settings.salaryStructure?.lopBasis === 'workingDays';
  const basisDays = usesWorkingDays ? workingDays : calendarDays;
  const preJoiningDays = joiningDay
    ? days.filter(
        (d) =>
          d < joiningDay &&
          (!usesWorkingDays || isWorkingDay(d, settings, holidayMap, employee.weeklyOffDays))
      ).length
    : 0;
  const prorate = (amount) =>
    preJoiningDays > 0 ? Math.round((amount * (basisDays - preJoiningDays)) / basisDays) : amount;

  // Monthly pay is CTC / 12 and sits on a single line; only a mid-month joining
  // and loss of pay reduce it.
  const basicSalary = prorate(Number(salary.basic) || monthlyGross);
  const hra = prorate(Number(salary.hra) || 0);
  const allowances = prorate(Number(salary.specialAllowance) || 0);
  const pf = Number(salary.pf) || 0;
  const professionalTax = Number(salary.professionalTax) || 0;
  const other = Number(salary.otherDeductions) || 0;

  const grossSalary = round(basicSalary + hra + allowances);
  const totalDeductions = round(pf + professionalTax + other + lopAmount);

  return {
    userId: employee._id,
    employeeName: employee.name,
    employeeId: employee.employeeId,
    department: employee.department,
    month,
    year,
    basicSalary,
    hra,
    allowances,
    deductions: {
      tax: professionalTax,
      pf,
      unpaidLeaveDeduction: lopAmount,
      other,
      advance: 0,
    },
    grossSalary,
    netSalary: round(Math.max(0, grossSalary - totalDeductions)),
    // Attendance-exempt: HR types the final amount in the payroll run. The
    // figures above (fixed salary less unpaid leave) are only the suggestion.
    manualPay: !!employee.attendanceExempt,
    lop: {
      lopDays,
      unpaidLeaveDays,
      absentDays,
      dayRate,
      lopAmount,
      lopDetails,
      paidLeaveTaken,
      monthlyGross,
      preJoiningDays,
      payableDays: basisDays - preJoiningDays,
      joiningDate: preJoiningDays > 0 ? format(joiningDay, 'yyyy-MM-dd') : null,
      basis: settings.salaryStructure?.lopBasis || 'calendarDays',
      calendarDays,
      workingDays,
    },
  };
};

// @desc    Preview or run payroll for a month across the organisation
// @route   POST /api/payroll/run
// @access  Private (Admin only)
const runPayroll = async (req, res) => {
  try {
    const {
      month,
      year,
      dryRun = true,
      paymentStatus = 'Pending',
      amounts = {},
      // '' or 'all' = every office; 'none' = employees with no office; else an office id.
      officeLocationId = 'all',
    } = req.body;

    const targetMonth = parseInt(month, 10);
    const targetYear = parseInt(year, 10);

    if (!targetMonth || !targetYear || targetMonth < 1 || targetMonth > 12) {
      return res.status(400).json({
        success: false,
        message: 'Please provide a valid month (1-12) and year.',
      });
    }

    const settings = await OrgSettings.getSettings();

    // Each office (e.g. Noida, Panipat) can be run as its own batch.
    const employeeQuery = { status: 'Active' };
    const officeFilter = String(officeLocationId ?? '').trim();
    let officeLabel = 'All offices';
    if (officeFilter === 'none') {
      employeeQuery.officeLocationId = null;
      officeLabel = 'No office assigned';
    } else if (officeFilter && officeFilter !== 'all') {
      const { value, error } = resolveOfficeLocationId(officeFilter, settings);
      if (error) return res.status(400).json({ success: false, message: error });
      employeeQuery.officeLocationId = value;
      officeLabel = officeNameById(settings).get(value.toString()) || 'Office';
    }

    const employees = await User.find(employeeQuery).sort({ name: 1 });

    const existing = await Salary.find({ month: targetMonth, year: targetYear });
    const alreadyPaid = new Set(existing.map((s) => s.userId.toString()));

    const pendingAdvances = await getPendingAdvancesByUser(employees.map((e) => e._id));
    const incentives = await getIncentivesByUser(targetMonth, targetYear);

    // Unused earned leave is paid out every month or in December, depending on
    // the department's policy.
    // A payslip is generated once per employee per month, so it is paid once.
    const encashableDays = await getPayrollEncashment(
      employees,
      targetYear,
      targetMonth,
      await loadPolicyContext(settings)
    );

    const toProcess = [];
    const skipped = [];

    // Each payslip needs several database round-trips (holidays, leave,
    // attendance). Done one employee at a time the preview took minutes, so
    // build them in parallel batches up front; the loop below only reads them.
    const PARALLEL_BATCH = 10;
    const toBuild = employees.filter(
      (e) =>
        !alreadyPaid.has(e._id.toString()) &&
        !joinedAfterMonth(e, targetMonth, targetYear) &&
        (e.attendanceExempt || salaryForMonth(e, targetMonth, targetYear))
    );
    const builtPayslips = new Map();
    for (let i = 0; i < toBuild.length; i += PARALLEL_BATCH) {
      const batch = toBuild.slice(i, i + PARALLEL_BATCH);
      const results = await Promise.all(
        batch.map((e) => buildPayslipForEmployee(e, targetMonth, targetYear, settings))
      );
      batch.forEach((e, j) => builtPayslips.set(e._id.toString(), results[j]));
    }

    for (const employee of employees) {
      if (alreadyPaid.has(employee._id.toString())) {
        skipped.push({
          employeeName: employee.name,
          employeeId: employee.employeeId,
          reason: 'Payslip already exists for this month',
        });
        continue;
      }

      if (joinedAfterMonth(employee, targetMonth, targetYear)) {
        skipped.push({
          employeeName: employee.name,
          employeeId: employee.employeeId,
          reason: `Joined after this month (${format(joiningDayOf(employee), 'dd MMM yyyy')})`,
        });
        continue;
      }

      // Without a salary structure there is nothing to pay from, and guessing
      // a number is worse than reporting the gap. Exempt employees are the
      // exception: HR types their amount, so a structure is only a suggestion.
      if (!employee.attendanceExempt && !salaryForMonth(employee, targetMonth, targetYear)) {
        const hasAnyCtc = Number(employee.salary?.monthlyGross) > 0;
        skipped.push({
          employeeName: employee.name,
          employeeId: employee.employeeId,
          reason: hasAnyCtc
            ? 'Their CTC takes effect from a later month — none applies to this month'
            : 'No salary structure set — add their CTC first',
        });
        continue;
      }

      const payslip = builtPayslips.get(employee._id.toString());

      if (payslip.manualPay) {
        const entered = Number(amounts?.[employee._id.toString()]);
        const hasAmount = Number.isFinite(entered) && entered > 0;

        // The preview lists them with the suggested figure so HR can fill it
        // in; only the real run needs an amount, and one left blank waits for
        // a later run instead of holding up everyone else's pay.
        if (!hasAmount) {
          if (!dryRun) {
            skipped.push({
              employeeName: employee.name,
              employeeId: employee.employeeId,
              reason: 'Attendance not tracked — no amount entered by HR',
            });
            continue;
          }
        } else if (round(entered) !== payslip.netSalary) {
          // HR's figure is final, so it replaces the structure on a single line.
          Object.assign(payslip, {
            basicSalary: round(entered),
            hra: 0,
            allowances: 0,
            deductions: { tax: 0, pf: 0, unpaidLeaveDeduction: 0, other: 0, advance: 0 },
            grossSalary: round(entered),
            netSalary: round(entered),
            lop: { ...payslip.lop, lopAmount: 0 },
          });
        }
      }

      // Salary already paid in advance comes off this payslip, so it is not
      // paid a second time. Anything larger than this month's pay carries over.
      const advances = pendingAdvances[employee._id.toString()] || [];
      // HR types manual pay before the advance comes off, so the preview hands
      // back that figure for the amount box.
      payslip.netBeforeAdvance = payslip.netSalary;

      // Uploaded incentive goes on top of the pay, including HR's manual
      // figure, and before any advance is taken back.
      payslip.incentive = incentives[employee._id.toString()] || 0;
      if (payslip.incentive > 0) {
        payslip.grossSalary = round(payslip.grossSalary + payslip.incentive);
        payslip.netSalary = round(payslip.netSalary + payslip.incentive);
      }

      // Leave encashment: unused earned days x (monthly pay / 30),
      // paid on top like the incentive, including on HR's manual figure.
      const encashDays = encashableDays.get(employee._id.toString()) || 0;
      if (encashDays > 0) {
        const monthlyPay = Number(
          (salaryForMonth(employee, targetMonth, targetYear) || employee.salary || {}).monthlyGross
        ) || 0;
        const perDayRate = round(monthlyPay / ENCASHMENT_DAY_DIVISOR);
        const amount = Math.round(perDayRate * encashDays);
        payslip.leaveEncashment = { days: encashDays, perDayRate, amount };
        payslip.grossSalary = round(payslip.grossSalary + amount);
        payslip.netSalary = round(payslip.netSalary + amount);
      }

      if (advances.length > 0) {
        const recovery = planAdvanceRecovery(advances, payslip.netSalary);
        payslip.deductions.advance = recovery.total;
        payslip.netSalary = round(Math.max(0, payslip.netSalary - recovery.total));
        payslip.advanceRecovery = recovery;
      }

      toProcess.push(payslip);
    }

    const totals = toProcess.reduce(
      (acc, p) => ({
        gross: round(acc.gross + p.grossSalary),
        net: round(acc.net + p.netSalary),
        lop: round(acc.lop + p.lop.lopAmount),
        advance: round(acc.advance + (p.deductions.advance || 0)),
        incentive: round(acc.incentive + (p.incentive || 0)),
        leaveEncashment: round(acc.leaveEncashment + (p.leaveEncashment?.amount || 0)),
      }),
      { gross: 0, net: 0, lop: 0, advance: 0, incentive: 0, leaveEncashment: 0 }
    );

    if (dryRun) {
      return res.status(200).json({
        success: true,
        dryRun: true,
        message: `Preview (${officeLabel}): ${toProcess.length} payslip(s) ready, ${skipped.length} skipped.`,
        office: officeLabel,
        payslips: toProcess,
        skipped,
        totals,
      });
    }

    // Commit: create the payslips.
    const created = [];
    for (const payslip of toProcess) {
      const record = new Salary({
        userId: payslip.userId,
        month: payslip.month,
        year: payslip.year,
        basicSalary: payslip.basicSalary,
        hra: payslip.hra,
        allowances: payslip.allowances,
        incentive: payslip.incentive,
        leaveEncashment: payslip.leaveEncashment?.amount || 0,
        leaveEncashmentDays: payslip.leaveEncashment?.days || 0,
        deductions: payslip.deductions,
        grossSalary: payslip.grossSalary,
        netSalary: payslip.netSalary,
        paymentStatus,
        paymentDate: new Date(),
        remarks: [
          payslip.manualPay
            ? 'Salary entered by HR (attendance not tracked)'
            : payslip.lop.lopDays > 0
              ? `Monthly payroll · ${payslip.lop.lopDays} LOP day(s) deducted`
              : 'Monthly payroll run',
          !payslip.manualPay && payslip.lop.preJoiningDays > 0
            ? `Joined ${format(new Date(`${payslip.lop.joiningDate}T00:00:00`), 'dd MMM yyyy')}: paid for ${payslip.lop.payableDays} of ${payslip.lop.payableDays + payslip.lop.preJoiningDays} ${payslip.lop.basis === 'workingDays' ? 'working' : 'calendar'} days`
            : '',
          officeLabel !== 'All offices' ? `Office: ${officeLabel}` : '',
          payslip.incentive > 0
            ? `Incentive: ₹${payslip.incentive.toLocaleString('en-IN')}`
            : '',
          payslip.leaveEncashment?.amount > 0
            ? `Leave encashment: ${payslip.leaveEncashment.days} day(s) × ₹${payslip.leaveEncashment.perDayRate.toLocaleString('en-IN')} = ₹${payslip.leaveEncashment.amount.toLocaleString('en-IN')}`
            : '',
          payslip.deductions.advance > 0
            ? `Advance salary recovered: ₹${payslip.deductions.advance.toLocaleString('en-IN')} (${payslip.advanceRecovery.allocations.map((a) => a.reason).join('; ')})`
            : '',
        ]
          .filter(Boolean)
          .join(' · '),
      });
      await record.save();
      if (payslip.advanceRecovery?.allocations.length) {
        await recordAdvanceRecovery(payslip.advanceRecovery.allocations, record);
      }
      created.push(record);
      // No employee notification: payslips are shared with employees on request.
    }

    res.status(201).json({
      success: true,
      dryRun: false,
      message: `Payroll run complete (${officeLabel}): ${created.length} payslip(s) generated, ${skipped.length} skipped.`,
      office: officeLabel,
      created: created.length,
      skipped,
      totals,
    });
  } catch (error) {
    console.error('Payroll Run Error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to run payroll',
      error: error.message,
    });
  }
};

module.exports = { runPayroll, buildPayslipForEmployee, calculateLopDays };
