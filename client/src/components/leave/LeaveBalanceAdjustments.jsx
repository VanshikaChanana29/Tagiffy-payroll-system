import React, { useEffect, useState } from 'react';
import { PencilLine, Undo2, X, History } from 'lucide-react';
import api from '../../api/client';
import { useToast } from '../../context/ToastContext';
import { monthLabel } from '../../utils/salaryTimeline';

const TYPE_LABEL = { Paid: 'Earned', Casual: 'Casual/Sick' };

const signed = (n) => (n > 0 ? `+${n}` : `${n}`);

/**
 * HR sets an employee's current Earned or Casual/Sick balance by hand, e.g. for
 * leave taken before the portal existed. The server stores the difference as a
 * correction for this month, and the history below shows every change.
 */
const LeaveBalanceAdjustments = ({ employee, balance, onBalanceChange }) => {
  const toast = useToast();
  const [adjustments, setAdjustments] = useState([]);
  const [currentMonth, setCurrentMonth] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({ leaveType: 'Paid', balance: '', reason: '' });
  const [saving, setSaving] = useState(false);

  const offersCasual = (balance?.casualPerMonth ?? 0) > 0;
  const currentOf = (type) => (type === 'Casual' ? balance?.casual ?? 0 : balance?.paid ?? 0);

  const load = async () => {
    if (!employee?._id) return;
    try {
      const res = await api.get(`/users/${employee._id}/leave-adjustments`);
      setAdjustments(res.data.adjustments || []);
      setCurrentMonth(res.data.currentMonth || '');
    } catch {
      setAdjustments([]);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [employee?._id]);

  const openModal = (leaveType = 'Paid') => {
    setForm({ leaveType, balance: String(currentOf(leaveType)), reason: '' });
    setShowModal(true);
  };

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.post(`/users/${employee._id}/leave-adjustments`, {
        leaveType: form.leaveType,
        balance: form.balance === '' ? '' : Number(form.balance),
        reason: form.reason,
      });
      onBalanceChange?.(res.data.updatedBalance);
      toast.success(`${TYPE_LABEL[form.leaveType]} balance set to ${form.balance} day(s).`);
      setShowModal(false);
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not update the leave balance.');
    } finally {
      setSaving(false);
    }
  };

  const undo = async (adj) => {
    if (!window.confirm(`Undo this correction (${signed(adj.days)} ${TYPE_LABEL[adj.leaveType]} day(s))?`)) return;
    try {
      const res = await api.delete(`/users/${employee._id}/leave-adjustments/${adj._id}`);
      onBalanceChange?.(res.data.updatedBalance);
      toast.success('Correction undone.');
      load();
    } catch (err) {
      toast.error(err.response?.data?.message || 'Could not undo the correction.');
    }
  };

  const target = Number(form.balance);
  const diff = form.balance === '' || !Number.isFinite(target) ? null : target - currentOf(form.leaveType);

  return (
    <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Correct Leave Balance</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            For leave taken before the portal, or any balance that needs fixing. Enter the correct balance; the
            portal keeps the difference and its reason.
          </p>
        </div>
        <div className="flex gap-2">
          <button type="button" onClick={() => openModal('Paid')} className="btn-secondary text-xs flex items-center gap-1.5">
            <PencilLine className="w-3.5 h-3.5" /> Earned: {balance?.paid ?? 0}
          </button>
          {offersCasual && (
            <button type="button" onClick={() => openModal('Casual')} className="btn-secondary text-xs flex items-center gap-1.5">
              <PencilLine className="w-3.5 h-3.5" /> CL/SL: {balance?.casual ?? 0}
            </button>
          )}
        </div>
      </div>

      {adjustments.length > 0 && (
        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase text-slate-400">
            <History className="w-3.5 h-3.5" /> History
          </div>
          {adjustments.map((a) => (
            <div
              key={a._id}
              className="flex items-start justify-between gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
            >
              <div className="space-y-0.5">
                <div className="text-slate-800 dark:text-slate-200">
                  <strong>{TYPE_LABEL[a.leaveType]}</strong>: {a.balanceBefore} → {a.balanceAfter} day(s){' '}
                  <span className={a.days > 0 ? 'text-emerald-600' : 'text-rose-600'}>({signed(a.days)})</span>
                </div>
                <div className="text-slate-500 dark:text-slate-400">“{a.reason}”</div>
                <div className="text-[10px] text-slate-400">
                  {a.createdBy?.name || 'HR'} · {new Date(a.createdAt).toLocaleDateString('en-IN')} ·{' '}
                  {monthLabel(a.month)}
                </div>
              </div>
              {a.month === currentMonth && (
                <button
                  type="button"
                  onClick={() => undo(a)}
                  className="text-slate-400 hover:text-rose-600 flex items-center gap-1 shrink-0"
                  title="Undo this correction"
                >
                  <Undo2 className="w-3.5 h-3.5" /> Undo
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form
            onSubmit={submit}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 text-sm"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold text-slate-900 dark:text-white">
                Set leave balance · {employee?.name}
              </h4>
              <button type="button" onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            {offersCasual && (
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Leave type</label>
                <select
                  value={form.leaveType}
                  onChange={(e) =>
                    setForm({ ...form, leaveType: e.target.value, balance: String(currentOf(e.target.value)) })
                  }
                  className="theme-input w-full"
                >
                  <option value="Paid">Earned (paid)</option>
                  <option value="Casual">Casual/Sick</option>
                </select>
              </div>
            )}

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Correct balance right now (days)
              </label>
              <input
                type="number"
                min="0"
                step="0.5"
                required
                value={form.balance}
                onChange={(e) => setForm({ ...form, balance: e.target.value })}
                className="theme-input w-full"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Portal shows {currentOf(form.leaveType)} day(s)
                {diff !== null && diff !== 0 && (
                  <span className={diff > 0 ? 'text-emerald-600' : 'text-rose-600'}> · change {signed(diff)}</span>
                )}
                .{' '}
                {form.leaveType === 'Casual'
                  ? 'Casual/Sick leave still lapses at month end.'
                  : balance?.mode === 'annualEncash'
                    ? 'Carries forward; whatever is left on 31 Dec is paid out in December.'
                    : balance?.mode === 'monthlyEncash'
                      ? "Applies to this month; unused days are paid in this month's payroll."
                      : 'Applies to this month only; unused days lapse at month end.'}
              </p>
            </div>

            <div>
              <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">Reason</label>
              <textarea
                required
                maxLength={300}
                rows={2}
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="e.g. 2 leaves taken in Oct before the portal"
                className="theme-input w-full"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowModal(false)} className="btn-secondary text-xs">
                Cancel
              </button>
              <button type="submit" disabled={saving || diff === 0} className="btn-primary text-xs">
                {saving ? 'Saving…' : 'Save balance'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default LeaveBalanceAdjustments;
