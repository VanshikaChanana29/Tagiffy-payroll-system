const express = require('express');
const router = express.Router();
const {
  getAllEmployees,
  getMyTeam,
  getEligibleManagers,
  getEmployeeById,
  getTodaysBirthdays,
  createEmployee,
  downloadEmployeeTemplate,
  bulkUploadEmployees,
  updateEmployee,
  deleteEmployee,
  resetEmployeePassword,
  getUserDocuments,
  addUserDocument,
  deleteUserDocument,
  downloadUserDocument,
  verifyUserDocument,
  getUserAssets,
  addUserAsset,
  updateUserAsset,
  deleteUserAsset,
  uploadUserAvatar,
  resetUserAvatar,
  previewSalaryBreakup,
  updateEmployeeSalary,
  clearAllData,
} = require('../controllers/userController');
const {
  getBankDetails,
  confirmBankDetails,
  requestBankCorrection,
  cancelBankCorrection,
  reviewBankCorrection,
  updateBankDetailsByHr,
} = require('../controllers/bankDetailsController');
const {
  getLeaveAdjustments,
  createLeaveAdjustment,
  deleteLeaveAdjustment,
} = require('../controllers/leaveAdjustmentController');
const { protect, authorize } = require('../middleware/auth');
const { uploadDocument, uploadAvatar, uploadEmployeeSheet } = require('../middleware/upload');

// All routes require authentication
router.use(protect);

router.delete('/purge-database', authorize('admin'), clearAllData);

router.get('/my-team', authorize('admin', 'manager'), getMyTeam);
router.get('/birthdays/today', getTodaysBirthdays);

router.route('/')
  .get(authorize('admin', 'manager'), getAllEmployees)
  .post(authorize('admin'), createEmployee);

router.get('/managers', authorize('admin'), getEligibleManagers);
router.get('/salary-preview', authorize('admin'), previewSalaryBreakup);

router.get('/bulk-upload/template', authorize('admin'), downloadEmployeeTemplate);
router.post('/bulk-upload', authorize('admin'), uploadEmployeeSheet, bulkUploadEmployees);

// Shortcut for user updating own profile
router.put('/profile', (req, res) => {
  req.params.id = req.user._id.toString();
  return updateEmployee(req, res);
});

// Bank details: the employee confirms or requests a change; HR approves or edits.
router.route('/:id/bank-details')
  .get(getBankDetails)
  .put(authorize('admin'), updateBankDetailsByHr);
router.put('/:id/bank-details/confirm', confirmBankDetails);
router.route('/:id/bank-details/correction')
  .post(requestBankCorrection)
  .delete(cancelBankCorrection)
  .put(authorize('admin'), reviewBankCorrection);

// Employee document routes
router.route('/:id/documents')
  .get(getUserDocuments)
  .post(uploadDocument, addUserDocument);

router.put('/:id/salary', authorize('admin'), updateEmployeeSalary);

// HR corrects an employee's leave balance (e.g. leave taken before the portal)
router.route('/:id/leave-adjustments')
  .get(authorize('admin'), getLeaveAdjustments)
  .post(authorize('admin'), createLeaveAdjustment);
router.delete('/:id/leave-adjustments/:adjustmentId', authorize('admin'), deleteLeaveAdjustment);

// HR sets a new password when an employee forgets theirs
router.put('/:id/password', authorize('admin'), resetEmployeePassword);

router.get('/:id/documents/:docId/download', downloadUserDocument);

// Profile photo: upload a real image, or fall back to generated initials
router.route('/:id/avatar')
  .post(uploadAvatar, uploadUserAvatar)
  .delete(resetUserAvatar);
router.delete('/:id/documents/:docId', deleteUserDocument);
router.put('/:id/documents/:docId/status', authorize('admin'), verifyUserDocument);

// Employee asset routes (laptop, phone, etc — HR can assign to anyone, employee can manage their own)
router.route('/:id/assets')
  .get(getUserAssets)
  .post(addUserAsset);
router.route('/:id/assets/:assetId')
  .put(updateUserAsset)
  .delete(deleteUserAsset);

router.route('/:id')
  .get(getEmployeeById)
  .put(updateEmployee)
  .delete(authorize('admin'), deleteEmployee);

module.exports = router;
