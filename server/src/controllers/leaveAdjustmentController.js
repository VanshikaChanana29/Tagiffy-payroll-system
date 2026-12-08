const User = require('../models/User');
const LeaveAdjustment = require('../models/LeaveAdjustment');
const { notify } = require('../utils/notificationService');
const {
  loadPolicyContext,
  casualPerMonthFor,
  getLeaveBalance,
  currentMonthKey,
} = require('../utils/leavePolicy');

const TYPE_LABEL = { Paid: 'Earned', Casual: 'Casual/Sick' };
const MAX_BALANCE = 366;

// The figure HR sees and sets: earned or Casual/Sick days available right now.
const balanceOf = (balance, leaveType) => (leaveType === 'Casual' ? balance.casual : balance.paid);

// @desc    An employee's leave corrections, newest first
// @route   GET /api/users/:id/leave-adjustments
// @access  Admin
const getLeaveAdjustments = async (req, res) => {
  try {
    const adjustments = await LeaveAdjustment.find({ userId: req.params.id })
      .sort({ createdAt: -1 })
      .populate('createdBy', 'name');
    res.status(200).json({ success: true, adjustments, currentMonth: currentMonthKey() });
  } catch (error) {
    console.error('Get leave adjustments error:', error);
    res.status(500).json({ success: false, message: 'Could not load leave corrections.' });
  }
};

// @desc    Set an employee's current earned or Casual/Sick balance. Stores the
//          difference from what the portal computes as a correction for this
//          month.
// @route   POST /api/users/:id/leave-adjustments
// @access  Admin
const createLeaveAdjustment = async (req, res) => {
  try {
    const { leaveType, balance, reason } = req.body;

    if (!['Paid', 'Casual'].includes(leaveType)) {
      return res.status(400).json({ success: false, message: 'Choose Earned or Casual/Sick leave.' });
    }
    const target = Number(balance);
    if (
      balance === '' ||
      balance === null ||
      balance === undefined ||
      !Number.isFinite(target) ||
      target < 0 ||
      target > MAX_BALANCE ||
      !Number.isInteger(target * 2)
    ) {
      return res.status(400).json({
        success: false,
        message: `Balance must be between 0 and ${MAX_BALANCE} days, in steps of 0.5.`,
      });
    }
    const why = (reason || '').trim();
    if (!why) {
      return res.status(400).json({ success: false, message: 'Please give a reason for the correction.' });
    }

    const employee = await User.findById(req.params.id).select('name department joiningDate leavePolicy');
    if (!employee) {
      return res.status(404).json({ success: false, message: 'Employee not found.' });
    }

    const ctx = await loadPolicyContext();
    if (leaveType === 'Casual' && !casualPerMonthFor(employee, ctx)) {
      return res.status(400).json({
        success: false,
        message: `${employee.department || 'This department'} does not offer Casual/Sick leave. Set it in Org Settings first.`,
      });
    }

    const before = balanceOf(await getLeaveBalance(employee, ctx), leaveType);
    const days = target - before;
    if (days === 0) {
      return res.status(400).json({
        success: false,
        message: `${TYPE_LABEL[leaveType]} balance is already ${target} day(s).`,
      });
    }

    const adjustment = await LeaveAdjustment.create({
      userId: employee._id,
      leaveType,
      month: currentMonthKey(),
      days,
      balanceBefore: before,
      balanceAfter: target,
      reason: why,
      createdBy: req.user._id,
    });

    const updatedBalance = await getLeaveBalance(employee, ctx);

    notify({
      recipients: [employee._id],
      type: 'leave_balance_adjusted',
      title: 'Leave balance updated',
      message: `HR updated your ${TYPE_LABEL[leaveType]} leave balance from ${before} to ${target} day(s). Reason: ${why}`,
      email: false,
    });

    res.status(201).json({ success: true, adjustment, updatedBalance });
  } catch (error) {
    console.error('Create leave adjustment error:', error);
    res.status(500).json({ success: false, message: 'Could not update the leave balance.' });
  }
};

// @desc    Undo a correction made this month (e.g. a typo). Older ones stay,
//          since later balances and payouts were built on them.
// @route   DELETE /api/users/:id/leave-adjustments/:adjustmentId
// @access  Admin
const deleteLeaveAdjustment = async (req, res) => {
  try {
    const adjustment = await LeaveAdjustment.findOne({
      _id: req.params.adjustmentId,
      userId: req.params.id,
    });
    if (!adjustment) {
      return res.status(404).json({ success: false, message: 'Correction not found.' });
    }
    if (adjustment.month !== currentMonthKey()) {
      return res.status(400).json({
        success: false,
        message: 'Only this month’s corrections can be undone. Set the balance again instead.',
      });
    }
    await adjustment.deleteOne();

    const employee = await User.findById(req.params.id).select('name department joiningDate leavePolicy');
    res.status(200).json({
      success: true,
      updatedBalance: employee ? await getLeaveBalance(employee) : null,
    });
  } catch (error) {
    console.error('Delete leave adjustment error:', error);
    res.status(500).json({ success: false, message: 'Could not undo the correction.' });
  }
};

module.exports = { getLeaveAdjustments, createLeaveAdjustment, deleteLeaveAdjustment };
