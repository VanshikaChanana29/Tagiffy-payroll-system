const mongoose = require('mongoose');

// A manual correction HR makes to one employee's leave balance, e.g. leave
// taken before the portal existed. `days` (positive or negative) is added to
// the credit of `month`, so it follows that leave type's rules from there on:
// yearly earned leave carries it to December, monthly leave and Casual/Sick
// only for that month. See utils/leavePolicy.js.
const leaveAdjustmentSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    // 'Paid' is earned leave; 'Casual' is Casual/Sick.
    leaveType: {
      type: String,
      enum: ['Paid', 'Casual'],
      required: true,
    },
    // YYYY-MM
    month: {
      type: String,
      required: true,
      match: /^\d{4}-(0[1-9]|1[0-2])$/,
    },
    days: {
      type: Number,
      required: true,
    },
    // The balance before and after, as HR saw it, for the history.
    balanceBefore: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    reason: {
      type: String,
      trim: true,
      required: [true, 'A reason is required'],
      maxlength: 300,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
  },
  { timestamps: true }
);

leaveAdjustmentSchema.index({ userId: 1, leaveType: 1, month: 1 });

module.exports = mongoose.model('LeaveAdjustment', leaveAdjustmentSchema);
