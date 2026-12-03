const express = require('express');
const router = express.Router();
const {
  getMyPayslips,
  downloadPayslipPdf,
  getAllPayroll,
  exportPayrollExcel,
  createSalaryRecord,
  updateSalaryRecord,
  applyPendingAdvances,
} = require('../controllers/salaryController');
const { protect, authorize } = require('../middleware/auth');

// All salary/payroll endpoints require authentication
router.use(protect);

// Employee read-only endpoint
router.get('/my-payslips', getMyPayslips);

// Any signed-in user may ask; the controller decides whose payslip they may see.
router.get('/:id/payslip', downloadPayslipPdf);

// Admin management endpoints
router.get('/all', authorize('admin'), getAllPayroll);
// authorize('admin') also lets super_admin through; employees and managers get 403.
router.get('/export', authorize('admin'), exportPayrollExcel);
router.post('/', authorize('admin'), createSalaryRecord);
router.put('/:id', authorize('admin'), updateSalaryRecord);
router.post('/:id/apply-advances', authorize('admin'), applyPendingAdvances);

module.exports = router;
