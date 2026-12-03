import React, { useState } from 'react';
import { PlayCircle, X, AlertTriangle, CheckCircle2, Loader2, ChevronDown, ChevronRight } from 'lucide-react';
import api from '../../api/client';
import { useToast } from '../../context/ToastContext';
import Tooltip from '../common/Tooltip';
import useOfficeLocations from '../../hooks/useOfficeLocations';

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');
// Day rates keep paise so the multiplication shown adds up.
const inrExact = (n) =>
  '₹' + (Number(n) || 0).toLocaleString('en-IN', { maximumFractionDigits: 2 });
const dayLabel = (date) =>
  new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', {
    weekday: 'short',
    day: '2-digit',
    month: 'short',
  });
const plural = (n) => (n === 1 ? 'day' : 'days');

/**
 * Line-by-line explanation of one payslip: which dates were charged as loss of
 * pay and why, which leave the balance covered, and how the net is reached.
 */
const PayslipBreakdown = ({ p, overridden }) => {
  const lop = p.lop || {};
  const details = lop.lopDetails || [];
  const paidLeave = lop.paidLeaveTaken || [];
  const d = p.deductions || {};
  const monthlyGross = lop.monthlyGross ?? p.grossSalary;
  const basisLabel = lop.basis === 'workingDays' ? 'working days' : 'calendar days';
  const divisor = lop.basis === 'workingDays' ? lop.workingDays : lop.calendarDays;
  const red = 'text-rose-600 dark:text-rose-400';
  const row = (label, value, tone = 'text-slate-700 dark:text-slate-200') => (
    <div className="flex justify-between gap-3">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className={`font-semibold ${tone}`}>{value}</span>
    </div>
  );

  return (
    <div className="mx-4 mb-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 text-[11px] space-y-3">
      {overridden && (
        <div className="text-amber-700 dark:text-amber-300">
          HR entered a final amount for this employee, so the figures below are only what the
          system suggested.
        </div>
      )}

      <div className="space-y-1">
        {row('Monthly gross', inr(monthlyGross))}
        {row(
          'Per-day rate',
          `${inr(monthlyGross)} ÷ ${divisor} ${basisLabel} = ${inrExact(lop.dayRate)}`
        )}
        {row('Working days this month', lop.workingDays)}
        {lop.preJoiningDays > 0 &&
          row(
            `Joined ${dayLabel(lop.joiningDate)}`,
            `paid for ${lop.payableDays} of ${divisor} ${basisLabel}`,
            'text-amber-600 dark:text-amber-400'
          )}
      </div>

      <div>
        <div className="font-bold text-slate-700 dark:text-slate-200 mb-1">
          Loss of pay ({lop.lopDays || 0} {plural(lop.lopDays)})
        </div>
        {details.length === 0 ? (
          <div className="text-slate-500 dark:text-slate-400">No days deducted.</div>
        ) : (
          <table className="w-full">
            <tbody>
              {details.map((x) => (
                <tr key={x.date} className="border-t border-slate-200/70 dark:border-slate-800">
                  <td className="py-1 pr-2 text-slate-700 dark:text-slate-200 whitespace-nowrap">
                    {dayLabel(x.date)}
                  </td>
                  <td className="py-1 pr-2 text-slate-500 dark:text-slate-400">{x.reason}</td>
                  <td className={`py-1 text-right whitespace-nowrap ${red}`}>
                    − {inrExact(lop.dayRate)}
                  </td>
                </tr>
              ))}
              <tr className="border-t border-slate-300 dark:border-slate-700 font-bold">
                <td className="py-1 pr-2" colSpan={2}>
                  {lop.lopDays} × {inrExact(lop.dayRate)}
                </td>
                <td className={`py-1 text-right ${red}`}>− {inr(lop.lopAmount)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>

      {paidLeave.length > 0 && (
        <div>
          <div className="font-bold text-slate-700 dark:text-slate-200 mb-1">
            Paid leave used, no deduction ({paidLeave.length} {plural(paidLeave.length)})
          </div>
          <div className="text-slate-500 dark:text-slate-400">
            {paidLeave.map((x) => `${dayLabel(x.date)} (${x.type})`).join(', ')}
          </div>
        </div>
      )}

      <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-slate-800">
        {row('Gross', inr(p.grossSalary - (p.incentive || 0) - (p.leaveEncashment?.amount || 0)))}
        {lop.lopAmount > 0 && row('Loss of pay', `− ${inr(lop.lopAmount)}`, red)}
        {d.pf > 0 && row('PF', `− ${inr(d.pf)}`, red)}
        {d.tax > 0 && row('Professional tax', `− ${inr(d.tax)}`, red)}
        {d.other > 0 && row('Other deductions', `− ${inr(d.other)}`, red)}
        {p.incentive > 0 &&
          row('Incentive', `+ ${inr(p.incentive)}`, 'text-violet-600 dark:text-violet-400')}
        {p.leaveEncashment?.amount > 0 &&
          row(
            'Leave encashment',
            `${p.leaveEncashment.days} ${plural(p.leaveEncashment.days)} × ${inrExact(p.leaveEncashment.perDayRate)} = + ${inr(p.leaveEncashment.amount)}`,
            'text-emerald-600 dark:text-emerald-400'
          )}
        {d.advance > 0 &&
          row('Advance recovered', `− ${inr(d.advance)}`, 'text-amber-600 dark:text-amber-400')}
        {row('Net pay', inr(p.netSalary), 'text-emerald-600 dark:text-emerald-400')}
      </div>
    </div>
  );
};

/**
 * Runs payroll for a whole month in one action.
 *
 * Always previews first: HR sees every payslip, every loss-of-pay deduction and
 * everyone being skipped, before a single record is written.
 */
const PayrollRunModal = ({ month, year, onClose, onComplete }) => {
  const toast = useToast();
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [committing, setCommitting] = useState(false);
  // HR-entered pay for attendance-exempt employees, keyed by userId.
  const [amounts, setAmounts] = useState({});
  // userIds whose breakdown is open.
  const [expanded, setExpanded] = useState(() => new Set());
  const toggleExpanded = (id) =>
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  // Each office (Noida, Panipat, ...) can be previewed and generated separately.
  const officeLocations = useOfficeLocations();
  const [office, setOffice] = useState('all');
  const officeName =
    office === 'all'
      ? 'All offices'
      : office === 'none'
        ? 'No office assigned'
        : officeLocations.find((o) => o._id === office)?.name || 'Office';

  const loadPreview = async () => {
    try {
      setLoading(true);
      const res = await api.post('/payroll/run', {
        month,
        year,
        dryRun: true,
        officeLocationId: office,
      });
      if (res.data.success) {
        setPreview(res.data);
        // Pre-fill with their fixed salary (less unpaid leave) when they have one.
        // This is the pay before any advance comes off; the server deducts that.
        const prefill = {};
        res.data.payslips
          .filter((p) => p.manualPay)
          .forEach((p) => {
            const suggested = p.netBeforeAdvance ?? p.netSalary;
            prefill[p.userId] = suggested > 0 ? String(suggested) : '';
          });
        setAmounts(prefill);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to build payroll preview');
    } finally {
      setLoading(false);
    }
  };

  React.useEffect(() => {
    loadPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, year, office]);

  const handleCommit = async () => {
    try {
      setCommitting(true);
      const res = await api.post('/payroll/run', {
        month,
        year,
        dryRun: false,
        amounts,
        officeLocationId: office,
      });
      if (res.data.success) {
        toast.success(res.data.message);
        onComplete?.();
        onClose();
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Payroll run failed');
    } finally {
      setCommitting(false);
    }
  };

  const ready = preview?.payslips || [];
  const skipped = preview?.skipped || [];

  const enteredAmount = (p) => {
    const n = Number(amounts[p.userId]);
    return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
  };
  // Advance salary still owed; the server takes back as much as the pay allows.
  const advanceOwed = (p) =>
    p.advanceRecovery ? p.advanceRecovery.total + p.advanceRecovery.carryForward : 0;
  const suggestedNet = (p) => p.netBeforeAdvance ?? p.netSalary;
  // Uploaded incentive; the server adds it on top of HR's typed figure too.
  const incentive = (p) => p.incentive || 0;
  // December's cash for unused earned leave; also added on top of HR's figure.
  const encashment = (p) => p.leaveEncashment?.amount || 0;
  const onTop = (p) => incentive(p) + encashment(p);
  // What each row will actually pay: HR's figure replaces the whole payslip,
  // unless it matches the suggestion, in which case the breakdown is kept.
  const finalAdvance = (p) =>
    p.manualPay
      ? Math.min(advanceOwed(p), enteredAmount(p) + onTop(p))
      : p.deductions?.advance || 0;
  const finalNet = (p) =>
    p.manualPay ? enteredAmount(p) + onTop(p) - finalAdvance(p) : p.netSalary;
  const finalGross = (p) =>
    p.manualPay
      ? enteredAmount(p) === suggestedNet(p)
        ? p.grossSalary
        : enteredAmount(p) + onTop(p)
      : p.grossSalary;
  const finalLop = (p) =>
    p.manualPay && enteredAmount(p) !== suggestedNet(p) ? 0 : p.lop.lopAmount;

  const missingAmounts = ready.filter((p) => p.manualPay && !enteredAmount(p));
  const toGenerate = ready.length - missingAmounts.length;
  const totals = ready
    .filter((p) => !p.manualPay || enteredAmount(p))
    .reduce(
      (acc, p) => ({
        gross: acc.gross + finalGross(p),
        net: acc.net + finalNet(p),
        lop: acc.lop + finalLop(p),
        advance: acc.advance + finalAdvance(p),
        incentive: acc.incentive + incentive(p),
        encashment: acc.encashment + encashment(p),
      }),
      { gross: 0, net: 0, lop: 0, advance: 0, incentive: 0, encashment: 0 }
    );
  const statCount =
    4 +
    (totals.advance > 0 ? 1 : 0) +
    (totals.incentive > 0 ? 1 : 0) +
    (totals.encashment > 0 ? 1 : 0);

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-3xl w-full p-6 shadow-soft space-y-5 my-8">
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <PlayCircle className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Run Payroll — {MONTHS[month - 1]} {year}
                {office !== 'all' && (
                  <span className="text-emerald-600 dark:text-emerald-400"> · {officeName}</span>
                )}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Preview first. Nothing is saved until you confirm.
              </p>
            </div>
          </div>
          <Tooltip label="Close" side="left">
            <button
              type="button"
              aria-label="Close"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg"
            >
              <X className="w-5 h-5" />
            </button>
          </Tooltip>
        </div>

        {officeLocations.length > 0 && (
          <div className="flex items-center gap-3">
            <label
              htmlFor="payroll-office"
              className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400"
            >
              Office
            </label>
            <select
              id="payroll-office"
              value={office}
              onChange={(e) => setOffice(e.target.value)}
              disabled={loading || committing}
              className="theme-input w-56"
            >
              <option value="all">All offices</option>
              {officeLocations.map((o) => (
                <option key={o._id} value={o._id}>
                  {o.name}
                </option>
              ))}
              <option value="none">No office assigned</option>
            </select>
            <span className="text-[10px] text-slate-400">
              Run each office separately; employees already paid this month are skipped.
            </span>
          </div>
        )}

        {loading ? (
          <div className="p-10 text-center text-slate-400 text-xs flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin" />
            Building preview from salary structures, attendance and leave...
          </div>
        ) : (
          <>
            {/* Totals */}
            <div
              className={`grid grid-cols-2 gap-3 ${
                { 4: 'sm:grid-cols-4', 5: 'sm:grid-cols-5', 6: 'sm:grid-cols-6', 7: 'sm:grid-cols-4' }[statCount]
              }`}
            >
              {[
                ['Payslips ready', toGenerate, 'text-slate-900 dark:text-white'],
                ['Total gross', inr(totals.gross), 'text-slate-900 dark:text-white'],
                totals.incentive > 0 && ['Incentives', `+ ${inr(totals.incentive)}`, 'text-violet-600 dark:text-violet-400'],
                totals.encashment > 0 && ['Leave encashment', `+ ${inr(totals.encashment)}`, 'text-emerald-600 dark:text-emerald-400'],
                ['Loss of pay', `− ${inr(totals.lop)}`, 'text-rose-600 dark:text-rose-400'],
                totals.advance > 0 && ['Advance recovery', `− ${inr(totals.advance)}`, 'text-amber-600 dark:text-amber-400'],
                ['Total net', inr(totals.net), 'text-emerald-600 dark:text-emerald-400'],
              ].filter(Boolean).map(([label, value, tone]) => (
                <div
                  key={label}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800"
                >
                  <div className="text-[10px] uppercase font-bold text-slate-400 tracking-wide">
                    {label}
                  </div>
                  <div className={`text-sm font-black mt-0.5 ${tone}`}>{value}</div>
                </div>
              ))}
            </div>

            {/* Ready list */}
            {ready.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-4 py-2 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-bold text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  Will be generated ({ready.length})
                </div>
                <div className="max-h-[28rem] overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                  {ready.map((p) => (
                    <div key={p.userId}>
                    <div className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white truncate">
                          {p.employeeName}
                          <span className="ml-2 text-[10px] font-medium text-slate-400">
                            {p.employeeId}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleExpanded(p.userId)}
                          aria-expanded={expanded.has(p.userId)}
                          className="mt-0.5 text-[10px] font-semibold text-sky-600 dark:text-sky-400 hover:underline flex items-center gap-0.5"
                        >
                          {expanded.has(p.userId) ? (
                            <ChevronDown className="w-3 h-3" />
                          ) : (
                            <ChevronRight className="w-3 h-3" />
                          )}
                          {expanded.has(p.userId) ? 'Hide breakdown' : 'View breakdown'}
                        </button>
                        {p.manualPay && (
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                            Attendance not tracked · enter this month's pay
                            {p.lop.unpaidLeaveDays > 0 &&
                              ` · ${p.lop.unpaidLeaveDays} unpaid leave day(s) already taken off the suggestion`}
                          </div>
                        )}
                        {p.lop.preJoiningDays > 0 && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">
                            Joined {dayLabel(p.lop.joiningDate)} · {p.lop.preJoiningDays} day(s) before
                            joining not paid
                          </div>
                        )}
                        {!p.manualPay && p.lop.lopDays > 0 && (
                          <div className="text-[10px] text-rose-600 dark:text-rose-400 mt-0.5">
                            {p.lop.lopDays} LOP day(s) — {p.lop.unpaidLeaveDays} unpaid leave
                            {p.lop.absentDays > 0 ? `, ${p.lop.absentDays} absent` : ''} · day rate{' '}
                            {inr(p.lop.dayRate)}
                          </div>
                        )}
                        {incentive(p) > 0 && (
                          <div className="text-[10px] text-violet-600 dark:text-violet-400 mt-0.5">
                            Incentive: + {inr(incentive(p))}
                            {p.manualPay && ' (added on top of the amount you enter)'}
                          </div>
                        )}
                        {encashment(p) > 0 && (
                          <div className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                            Leave encashment: {p.leaveEncashment.days} unused earned day(s) × {inr(p.leaveEncashment.perDayRate)} = + {inr(encashment(p))}
                            {p.manualPay && ' (added on top of the amount you enter)'}
                          </div>
                        )}
                        {advanceOwed(p) > 0 && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400 mt-0.5">
                            Advance salary: {inr(finalAdvance(p))} recovered this month
                            {advanceOwed(p) > finalAdvance(p) &&
                              ` · ${inr(advanceOwed(p) - finalAdvance(p))} carried to next month`}
                          </div>
                        )}
                      </div>
                      {p.manualPay ? (
                        <div className="shrink-0 flex items-center gap-1">
                          <span className="text-slate-400">₹</span>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            aria-label={`Pay for ${p.employeeName}`}
                            placeholder="Amount"
                            value={amounts[p.userId] ?? ''}
                            onChange={(e) => setAmounts({ ...amounts, [p.userId]: e.target.value })}
                            className={`theme-input w-28 text-right ${
                              enteredAmount(p) ? '' : 'border-amber-500/60'
                            }`}
                          />
                          {(finalAdvance(p) > 0 || onTop(p) > 0) && (
                            <span className="text-[10px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {onTop(p) > 0 && (
                                <span className="text-violet-600 dark:text-violet-400">+ {inr(onTop(p))} </span>
                              )}
                              {finalAdvance(p) > 0 && (
                                <span className="text-amber-600 dark:text-amber-400">− {inr(finalAdvance(p))}</span>
                              )}
                              {' = '}
                              <span className="font-bold text-emerald-600 dark:text-emerald-400">{inr(finalNet(p))}</span>
                            </span>
                          )}
                        </div>
                      ) : (
                      <div className="text-right shrink-0">
                        <div className="text-slate-500 dark:text-slate-400 text-[11px]">
                          gross {inr(p.grossSalary)}
                          {p.lop.lopAmount > 0 && (
                            <span className="text-rose-500"> − {inr(p.lop.lopAmount)}</span>
                          )}
                          {(p.deductions?.advance || 0) > 0 && (
                            <span className="text-amber-600 dark:text-amber-400"> − {inr(p.deductions.advance)} adv.</span>
                          )}
                        </div>
                        <div className="font-bold text-emerald-600 dark:text-emerald-400">
                          {inr(p.netSalary)}
                        </div>
                      </div>
                      )}
                    </div>
                    {expanded.has(p.userId) && (
                      <PayslipBreakdown
                        p={p}
                        overridden={p.manualPay && enteredAmount(p) !== suggestedNet(p)}
                      />
                    )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Skipped list */}
            {skipped.length > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 overflow-hidden">
                <div className="px-4 py-2 text-[11px] font-bold text-amber-700 dark:text-amber-300 border-b border-amber-500/25 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Skipped ({skipped.length})
                </div>
                <div className="max-h-40 overflow-y-auto divide-y divide-amber-500/10">
                  {skipped.map((sk, i) => (
                    <div key={i} className="px-4 py-2 flex items-center justify-between gap-3 text-xs">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {sk.employeeName}
                      </span>
                      <span className="text-[11px] text-amber-700 dark:text-amber-400">
                        {sk.reason}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {missingAmounts.length > 0 && (
              <div className="px-4 py-2.5 rounded-xl border border-amber-500/30 bg-amber-500/5 text-[11px] text-amber-700 dark:text-amber-300 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                {missingAmounts.length} employee(s) without an amount will be skipped this run. You
                can run payroll again for them once the amount is known.
              </div>
            )}

            {ready.length === 0 && (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                Nothing to generate for {MONTHS[month - 1]} {year}
                {office !== 'all' ? ` in ${officeName}` : ''}.
              </div>
            )}

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCommit}
                disabled={committing || toGenerate === 0}
                className="px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <CheckCircle2 className="w-4 h-4" />
                {committing
                  ? 'Generating...'
                  : `Generate ${toGenerate} payslip(s)${office !== 'all' ? ` · ${officeName}` : ''}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default PayrollRunModal;
