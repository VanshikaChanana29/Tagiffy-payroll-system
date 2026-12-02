// Earned leave is stored as 'Paid'; people know it as Earned leave. 'Casual'
// is Casual/Sick leave, offered by some departments. Sick is discontinued but
// still appears on past requests. 'WFH' is a Work From Home request that goes
// through the same approval flow.
const LABELS = { Paid: 'Earned', Casual: 'Casual/Sick', WFH: 'Work From Home' };
export const leaveTypeLabel = (leaveType) => LABELS[leaveType] || leaveType;

// Full display name of a request: "Earned Leave", "Unpaid Leave", "Work From Home".
export const leaveTitle = (leaveType) =>
  leaveType === 'WFH' ? 'Work From Home' : `${leaveTypeLabel(leaveType)} Leave`;

// What happens to unused earned leave, by the balance's mode.
export const unusedLeaveNote = (mode) => {
  if (mode === 'annualEncash') return 'unused days paid out in cash in December';
  if (mode === 'monthlyEncash') return "unused days paid out in that month's salary";
  return 'unused days lapse at month end';
};
