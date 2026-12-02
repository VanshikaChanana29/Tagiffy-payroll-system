import React, { useState, useEffect } from 'react';
import {
  CalendarDays,
  AlertCircle,
  X,
  Check,
} from 'lucide-react';
import api from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { format, differenceInCalendarDays, parseISO, isAfter } from 'date-fns';
import Tooltip from '../common/Tooltip';

const ApplyLeaveModal = ({ isOpen, onClose, onSuccess, userBalance }) => {
  const [leaveType, setLeaveType] = useState('Paid');
  const [startDate, setStartDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [endDate, setEndDate] = useState(format(new Date(), 'yyyy-MM-dd'));
  const [reason, setReason] = useState('');
  const [daysCount, setDaysCount] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const toast = useToast();

  // Yearly earned leave builds up and is paid out in December; otherwise it
  // lapses or is paid out monthly. Casual/Sick is only offered where the department has it.
  const isYearly = userBalance?.mode === 'annualEncash';
  const offersCasual = (userBalance?.casualPerMonth ?? 0) > 0;

  // Recalculate days count whenever dates change
  useEffect(() => {
    if (startDate && endDate) {
      const start = parseISO(startDate);
      const end = parseISO(endDate);

      if (isNaN(start.getTime()) || isNaN(end.getTime())) {
        setErrorMsg('Invalid dates');
        setDaysCount(0);
        return;
      }

      if (isAfter(start, end)) {
        setErrorMsg('Start date cannot be after end date');
        setDaysCount(0);
        return;
      }

      // Earned leave is checked on the server, per month and in working days
      // (weekends, holidays and a future month's own credit are only known there).
      setDaysCount(differenceInCalendarDays(end, start) + 1);
      setErrorMsg('');
    }
  }, [startDate, endDate]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!reason.trim()) {
      toast.error(leaveType === 'WFH' ? 'Please specify a reason for working from home' : 'Please specify a reason for your leave');
      return;
    }
    if (errorMsg) {
      toast.error(errorMsg);
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.post('/leaves', {
        leaveType,
        startDate,
        endDate,
        reason,
      });

      if (res.data.success) {
        toast.success(res.data.message);
        onSuccess?.();
        onClose();
      }
    } catch (error) {
      toast.error(error.response?.data?.message || 'Failed to apply for leave');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-lg w-full p-6 sm:p-8 shadow-soft space-y-6 my-8 transition-colors">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center">
              <CalendarDays className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">Apply for Time Off</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Submit a leave or Work From Home request for HR approval
              </p>
            </div>
          </div>
          <Tooltip label="Close" side="left">
            <button aria-label="Close"
              onClick={onClose}
              className="text-slate-400 hover:text-slate-700 dark:hover:text-white p-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </Tooltip>
        </div>

        {/* Leave Type Selector Chips */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 uppercase tracking-wider">
            Select Leave Category
          </label>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {/* Stored as 'Paid'; shown as Earned leave, credited monthly per department. */}
            <button
              type="button"
              onClick={() => setLeaveType('Paid')}
              className={`p-3 rounded-xl border text-left transition-all ${
                leaveType === 'Paid'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-slate-900 dark:text-white shadow-sm ring-1 ring-emerald-500'
                  : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <div className="text-xs font-bold text-emerald-600 dark:text-emerald-400">Earned Leave</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {userBalance?.paid ?? 0} {isYearly ? 'available' : 'left this month'}
              </div>
            </button>

            {offersCasual && (
              <button
                type="button"
                onClick={() => setLeaveType('Casual')}
                className={`p-3 rounded-xl border text-left transition-all ${
                  leaveType === 'Casual'
                    ? 'bg-violet-50 dark:bg-violet-950/50 border-violet-500 text-slate-900 dark:text-white shadow-sm ring-1 ring-violet-500'
                    : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <div className="text-xs font-bold text-violet-600 dark:text-violet-400">Casual / Sick</div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {userBalance?.casual ?? 0} left this month
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => setLeaveType('Unpaid')}
              className={`p-3 rounded-xl border text-left transition-all ${
                leaveType === 'Unpaid'
                  ? 'bg-brand-50 dark:bg-brand-950/50 border-brand-500 text-slate-900 dark:text-white shadow-sm ring-1 ring-brand-500'
                  : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <div className="text-xs font-bold text-brand-600 dark:text-brand-400">Unpaid</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">Salary adjusted</div>
            </button>

            <button
              type="button"
              onClick={() => setLeaveType('WFH')}
              className={`p-3 rounded-xl border text-left transition-all ${
                leaveType === 'WFH'
                  ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500 text-slate-900 dark:text-white shadow-sm ring-1 ring-sky-500'
                  : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <div className="text-xs font-bold text-sky-600 dark:text-sky-400">Work From Home</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">No leave deducted</div>
            </button>
          </div>
        </div>

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Date Range */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Start Date *</label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="theme-input w-full"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">End Date *</label>
              <input
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="theme-input w-full"
              />
            </div>
          </div>

          {/* Dynamic Days Summary */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <span className="text-slate-600 dark:text-slate-400 font-medium">Calculated Duration:</span>
            <span className="font-bold text-emerald-600 dark:text-emerald-400 text-sm">
              {daysCount} {daysCount === 1 ? 'Day' : 'Days'}
            </span>
          </div>
          {leaveType === 'Paid' && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-2">
              Only working days are charged. Earned leave is credited on the 1st of each month
              {userBalance?.earnedPerMonth !== undefined ? ` (${userBalance.earnedPerMonth} days)` : ''}
              {isYearly
                ? '. Unused days build up through the year and are paid out in cash in December. Days beyond your balance are unpaid.'
                : userBalance?.mode === 'monthlyEncash'
                  ? ". Unused days are paid out in that month's salary. Days beyond your balance are unpaid."
                  : ' and unused days lapse at month end.'}
            </p>
          )}
          {leaveType === 'Casual' && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-2">
              Only working days are charged. Casual/Sick leave is credited on the 1st of each month
              ({userBalance?.casualPerMonth} days) and unused days lapse at month end. Days beyond
              your balance are unpaid.
            </p>
          )}
          {leaveType === 'WFH' && (
            <p className="text-[11px] text-slate-500 dark:text-slate-400 -mt-2">
              These are still working days: once approved, punch in with "Work From Home" mode each day.
              No leave balance is used and salary is not affected.
            </p>
          )}

          {/* Reason */}
          <div>
            <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Reason / Remarks *</label>
            <textarea
              required
              rows={3}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Attending hackathon finals, family function, viral fever..."
              className="theme-input w-full resize-none"
            />
          </div>

          {/* Error / Balance Warning Banner */}
          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/25 text-rose-700 dark:text-rose-300 flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Action Buttons */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !!errorMsg || daysCount <= 0}
              className="px-6 py-2.5 rounded-xl bg-brand-500 hover:bg-brand-600 text-white font-semibold flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
              ) : (
                <Check className="w-4 h-4" />
              )}
              Submit Request
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default ApplyLeaveModal;
