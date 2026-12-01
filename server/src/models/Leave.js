const mongoose = require('mongoose');

const leaveSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    // 'Paid' is Earned Leave (shown as "Earned" in the app), credited monthly per
    // department. 'Casual' is Casual/Sick leave, credited monthly in
    // departments that offer it and lapsing at month end. 'Sick' is
    // discontinued and only kept so past records load. 'WFH' is a Work From
    // Home request: same approval flow as leave, but the employee is working,
    // so it uses no balance, isn't "On Leave" in attendance, and payroll
    // ignores it.
    leaveType: {
      type: String,
      enum: ['Paid', 'Casual', 'Sick', 'Unpaid', 'WFH'],
      required: [true, 'Leave type is required'],
    },
    startDate: {
      type: String, // Format: YYYY-MM-DD
      required: [true, 'Start date is required'],
    },
    endDate: {
      type: String, // Format: YYYY-MM-DD
      required: [true, 'End date is required'],
    },
    // Working days actually charged against the balance. Weekends and other
    // non-working days inside the range are not deducted.
    daysCount: {
      type: Number,
      required: true,
      min: [0.5, 'Days count must be at least 0.5'],
    },
    // Total calendar days the request spans, kept so the UI can show
    // "18-21 Sep (4 days, 2 working days charged)".
    calendarDays: {
      type: Number,
      default: 0,
    },
    // daysCount split by month, e.g. [{ month: '2026-10', days: 1 }, { month:
    // '2026-11', days: 2 }]. Earned leave lapses monthly, so a request spanning
    // a month end is charged against each month's own credit. For Earned leave,
    // `unpaidDays` is the part of that month's days beyond the remaining credit:
    // it is still granted, but payroll charges it as loss of pay.
    monthlyDays: {
      type: [
        {
          _id: false,
          month: { type: String, required: true }, // YYYY-MM
          days: { type: Number, required: true },
          unpaidDays: { type: Number, default: 0 },
        },
      ],
      default: [],
    },
    // Total of monthlyDays[].unpaidDays, kept for display.
    unpaidDays: {
      type: Number,
      default: 0,
    },
    reason: {
      type: String,
      required: [true, 'Reason for leave is required'],
      trim: true,
    },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected', 'Cancelled'],
      default: 'Pending',
    },
    cancelledAt: {
      type: Date,
      default: null,
    },
    adminComment: {
      type: String,
      default: '',
      trim: true,
    },
    reviewedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewedAt: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Leave', leaveSchema);
