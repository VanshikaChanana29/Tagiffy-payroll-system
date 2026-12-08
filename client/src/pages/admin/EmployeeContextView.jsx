import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  User,
  Clock,
  CalendarDays,
  DollarSign,
  FileText,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Building,
  Mail,
  Phone,
  MapPin,
  HeartHandshake,
  Calendar,
  Sparkles,
  ArrowRight,
  TrendingUp,
  CreditCard,
  Shield,
  Activity,
  Check,
  Plus,
  Trash2,
  RefreshCw,
  Download,
  Upload,
  Laptop,
  Hash,
  Edit2,
  CalendarOff,
} from 'lucide-react';
import { useEmployeeInspection } from '../../context/EmployeeInspectionContext';
import { useToast } from '../../context/ToastContext';
import demoAvatars from '../../utils/avatars';
import api from '../../api/client';
import { leaveTitle, unusedLeaveNote } from '../../utils/leave';
import {
  uploadDocument,
  downloadDocument,
  readBlobError,
  MAX_DOC_MB,
} from '../../api/files';
import { format } from 'date-fns';
import { TaggifyIcon } from '../../components/common/TaggifyLogo';
import Tooltip from '../../components/common/Tooltip';
import BankDetailsCard from '../../components/profile/BankDetailsCard';
import SalaryCard from '../../components/profile/SalaryCard';
import { localMonthKey, nextMonthKey, monthLabel } from '../../utils/salaryTimeline';
import { formatHours } from '../../utils/formatHours';
import LeaveBalanceAdjustments from '../../components/leave/LeaveBalanceAdjustments';

const inr = (n) => '₹' + Math.round(Number(n) || 0).toLocaleString('en-IN');

// Where an employee's monthly leave rate comes from (see server utils/leavePolicy.js).
const rateSourceLabel = (source, department) => {
  if (source === 'employee') return 'Personal rate for this employee';
  if (source === 'company') return 'Company default';
  return department ? `${department} policy` : 'Department policy';
};

const EmployeeContextView = () => {
  const {
    inspectedEmployee,
    activeTab,
    setActiveTab,
    clearInspectedEmployee,
    updateInspectedEmployee,
  } = useEmployeeInspection();
  const toast = useToast();

  const [loading, setLoading] = useState(true);
  const [profileData, setProfileData] = useState(null);
  const [attendanceData, setAttendanceData] = useState({ stats: null, records: [], weekly: [], today: null });
  const [leaveData, setLeaveData] = useState({ balance: null, stats: null, leaves: [] });
  const [salaryData, setSalaryData] = useState({ latest: null, payslips: [] });
  const [documents, setDocuments] = useState([]);
  const [assets, setAssets] = useState([]);
  const [recentActivities, setRecentActivities] = useState([]);
  const [selectedPayslip, setSelectedPayslip] = useState(null);

  // Profile Edit State
  const [isEditingProfile, setIsEditingProfile] = useState(false);
  const [editFormData, setEditFormData] = useState({});
  const [savingProfile, setSavingProfile] = useState(false);
  // Company-wide shift, shown next to the personal-timing override for context.
  const [orgShift, setOrgShift] = useState(null);
  // Pages from Org Settings, for assigning creators.
  const [allPages, setAllPages] = useState([]);

  // Add Document Modal
  const [showAddDocModal, setShowAddDocModal] = useState(false);
  const [newDoc, setNewDoc] = useState({ name: '', type: 'Government ID' });
  const [selectedFile, setSelectedFile] = useState(null);
  const [uploading, setUploading] = useState(false);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState('');

  // Add/Edit Asset Modal
  const [showAssetModal, setShowAssetModal] = useState(false);
  const [editingAsset, setEditingAsset] = useState(null);
  const [assetForm, setAssetForm] = useState({ title: '', assetNumber: '', assetType: '' });
  const [assetSubmitting, setAssetSubmitting] = useState(false);

  // Set / Revise CTC Modal
  const [showCtcModal, setShowCtcModal] = useState(false);
  const [ctcForm, setCtcForm] = useState({
    annualCtc: '',
    note: '',
    effectiveMonth: '',
    correction: false,
  });
  const [ctcSubmitting, setCtcSubmitting] = useState(false);

  const fetchAllEmployeeData = async () => {
    if (!inspectedEmployee?._id) return;
    const empId = inspectedEmployee._id;

    try {
      setLoading(true);

      const [userRes, attHistRes, attWeekRes, attTodayRes, leaveRes, payRes, docRes, assetRes] =
        await Promise.allSettled([
          api.get(`/users/${empId}`),
          api.get(`/attendance/my-history?userId=${empId}&limit=30`),
          api.get(`/attendance/my-weekly?userId=${empId}`),
          api.get(`/attendance/today?userId=${empId}`),
          api.get(`/leaves/my-leaves?userId=${empId}`),
          api.get(`/salaries/my-payslips?userId=${empId}`),
          api.get(`/users/${empId}/documents`),
          api.get(`/users/${empId}/assets`),
        ]);

      // 1. Profile Data
      if (userRes.status === 'fulfilled' && userRes.value.data.success) {
        const u = userRes.value.data.employee;
        setProfileData(u);
        setEditFormData({
          name: u.name || '',
          email: u.email || '',
          phone: u.phone || '',
          department: u.department || '',
          designation: u.designation || '',
          role: u.role || 'employee',
          status: u.status || 'Active',
          address: {
            street: u.address?.street || '',
            city: u.address?.city || '',
            state: u.address?.state || '',
            zip: u.address?.zip || '',
          },
          emergencyContact: {
            name: u.emergencyContact?.name || '',
            relation: u.emergencyContact?.relation || '',
            phone: u.emergencyContact?.phone || '',
          },
          weeklyOffDays: Array.isArray(u.weeklyOffDays) ? u.weeklyOffDays : [],
          customShift: {
            enabled: !!(u.customShift?.shiftStart && u.customShift?.shiftEnd),
            shiftStart: u.customShift?.shiftStart || '',
            shiftEnd: u.customShift?.shiftEnd || '',
            graceMinutes: u.customShift?.graceMinutes ?? '',
          },
          attendanceExempt: !!u.attendanceExempt,
          earnedPerMonth: u.leavePolicy?.earnedPerMonth ?? '',
          pages: (u.pages || []).map(String),
        });
      }

      // 2. Attendance Data
      const attHist = attHistRes.status === 'fulfilled' ? attHistRes.value.data : {};
      const attWeek = attWeekRes.status === 'fulfilled' ? attWeekRes.value.data : {};
      const attToday = attTodayRes.status === 'fulfilled' ? attTodayRes.value.data : {};

      setAttendanceData({
        stats: attHist.stats || null,
        records: attHist.records || [],
        weekly: attWeek.weeklyDays || attWeek.days || [],
        today: attToday.attendance || null,
      });

      // 3. Leave Data
      const lData = leaveRes.status === 'fulfilled' ? leaveRes.value.data : {};
      setLeaveData({
        balance: lData.leaveBalance || inspectedEmployee.leaveBalance || { paid: 0 },
        stats: lData.stats || null,
        leaves: lData.leaves || [],
      });

      // 4. Salary Data
      const pData = payRes.status === 'fulfilled' ? payRes.value.data : {};
      const payslipsList = pData.payslips || [];
      setSalaryData({
        latest: pData.latest || (payslipsList.length > 0 ? payslipsList[0] : null),
        payslips: payslipsList,
      });
      if (payslipsList.length > 0) {
        setSelectedPayslip(payslipsList[0]);
      }

      // 5. Documents Data
      const dData = docRes.status === 'fulfilled' ? docRes.value.data : {};
      setDocuments(dData.documents || []);

      // 5b. Assets Data
      const aData = assetRes.status === 'fulfilled' ? assetRes.value.data : {};
      setAssets(aData.assets || []);

      // 6. Aggregate Chronological Recent Activity
      const activities = [];

      // Attendance
      (attHist.records || []).slice(0, 4).forEach((att) => {
        if (att.checkIn) {
          const dt = new Date(att.checkIn);
          activities.push({
            id: `att-in-${att._id || att.date}`,
            type: 'attendance',
            title: 'Attendance Punch In',
            description: `Checked in${isNaN(dt.getTime()) ? '' : ` at ${format(dt, 'hh:mm a')}`} (${att.workMode || 'Office'} mode)`,
            timestamp: isNaN(dt.getTime()) ? new Date() : dt,
            status: att.status || 'Present',
          });
        }
      });

      // Leaves
      (lData.leaves || []).slice(0, 3).forEach((lv) => {
        activities.push({
          id: `leave-${lv._id}`,
          type: 'leave',
          title: `Time-Off: ${leaveTitle(lv.leaveType)}`,
          description: `${lv.daysCount || lv.days || 1} day(s) from ${lv.startDate} to ${lv.endDate}`,
          timestamp: new Date(lv.createdAt || lv.startDate),
          status: lv.status,
        });
      });

      // Payslips
      payslipsList.slice(0, 2).forEach((sal) => {
        activities.push({
          id: `pay-${sal._id}`,
          type: 'salary',
          title: `Monthly Payslip Issued (${getMonthName(sal.month)} ${sal.year})`,
          description: `Net Pay ₹${sal.netSalary?.toLocaleString('en-IN')} credited`,
          timestamp: new Date(sal.paymentDate || sal.createdAt || Date.now()),
          status: sal.paymentStatus || 'Paid',
        });
      });

      // Documents
      (dData.documents || []).slice(0, 3).forEach((doc) => {
        activities.push({
          id: `doc-${doc._id}`,
          type: 'document',
          title: `Compliance File: ${doc.name}`,
          description: doc.fileSize ? `${doc.type} (${doc.fileSize})` : doc.type,
          timestamp: new Date(doc.uploadedAt || Date.now()),
          status: doc.status || 'Verified',
        });
      });

      activities.sort((a, b) => b.timestamp - a.timestamp);
      setRecentActivities(activities);
    } catch (err) {
      console.error('Failed to load employee context data:', err);
      toast.error('Failed to load employee context data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAllEmployeeData();
  }, [inspectedEmployee?._id]);

  useEffect(() => {
    api
      .get('/org-settings')
      .then((res) => {
        if (res.data.success) setOrgShift(res.data.settings);
      })
      .catch(() => {});
    api
      .get('/pages')
      .then((res) => {
        if (res.data.success) setAllPages(res.data.pages);
      })
      .catch(() => {});
  }, []);

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    if (!inspectedEmployee?._id) return;

    // The toggle is UI-only: off sends null, which puts them back on the org shift.
    // An empty leave rate sends null, which puts them back on the department rate.
    const { customShift, earnedPerMonth, ...rest } = editFormData;
    const payload = {
      ...rest,
      leavePolicy: { earnedPerMonth: earnedPerMonth === '' ? null : Number(earnedPerMonth) },
      customShift: customShift?.enabled
        ? {
            shiftStart: customShift.shiftStart,
            shiftEnd: customShift.shiftEnd,
            graceMinutes: customShift.graceMinutes === '' ? null : Number(customShift.graceMinutes),
          }
        : null,
    };

    try {
      setSavingProfile(true);
      const res = await api.put(`/users/${inspectedEmployee._id}`, payload);
      if (res.data.success) {
        toast.success(`Updated ${res.data.employee.name}'s profile details`);
        setProfileData(res.data.employee);
        updateInspectedEmployee(res.data.employee);
        if (res.data.employee.leaveBalance) {
          setLeaveData((prev) => ({ ...prev, balance: res.data.employee.leaveBalance }));
        }
        setIsEditingProfile(false);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleVerifyDocument = async (docId, newStatus, rejectionReason = '') => {
    if (!inspectedEmployee?._id) return;
    try {
      const res = await api.put(
        `/users/${inspectedEmployee._id}/documents/${docId}/status`,
        { status: newStatus, rejectionReason }
      );
      if (res.data.success) {
        toast.success(res.data.message || `Document marked as ${newStatus}`);
        setDocuments(res.data.documents || []);
        setRejectTarget(null);
        setRejectReason('');
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to update document status');
    }
  };

  const submitRejection = (e) => {
    e.preventDefault();
    if (!rejectReason.trim()) {
      toast.error('Please tell the employee what needs correcting.');
      return;
    }
    handleVerifyDocument(rejectTarget._id, 'Rejected', rejectReason);
  };

  const handleFilePicked = (file) => {
    if (!file) return;
    if (file.type !== 'application/pdf') {
      toast.error('Only PDF files are accepted.');
      return;
    }
    if (file.size > MAX_DOC_MB * 1024 * 1024) {
      toast.error(`File is too large. Maximum size is ${MAX_DOC_MB} MB.`);
      return;
    }
    setSelectedFile(file);
    setNewDoc((prev) => ({ ...prev, name: prev.name || file.name }));
  };

  const handleDownloadDocument = async (doc) => {
    try {
      await downloadDocument(inspectedEmployee._id, doc);
    } catch (err) {
      toast.error((await readBlobError(err)) || 'Failed to download document');
    }
  };

  const handleAddDocument = async (e) => {
    e.preventDefault();
    if (!selectedFile) {
      toast.error('Please choose a PDF file to upload');
      return;
    }
    try {
      setUploading(true);
      const res = await uploadDocument(inspectedEmployee._id, {
        file: selectedFile,
        name: newDoc.name,
        type: newDoc.type,
      });
      if (res.data.success) {
        toast.success(res.data.message || 'Document uploaded to employee dossier');
        setDocuments(res.data.documents || []);
        setShowAddDocModal(false);
        setSelectedFile(null);
        setNewDoc({ name: '', type: 'Government ID' });
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to upload document');
    } finally {
      setUploading(false);
    }
  };

  const handleDeleteDocument = async (docId) => {
    if (!window.confirm('Delete this document from dossier?')) return;
    try {
      const res = await api.delete(`/users/${inspectedEmployee._id}/documents/${docId}`);
      if (res.data.success) {
        toast.success('Document deleted');
        setDocuments(res.data.documents || []);
      }
    } catch (err) {
      toast.error('Failed to delete document');
    }
  };

  const openAddAsset = () => {
    setEditingAsset(null);
    setAssetForm({ title: '', assetNumber: '', assetType: '' });
    setShowAssetModal(true);
  };

  const openEditAsset = (asset) => {
    setEditingAsset(asset);
    setAssetForm({
      title: asset.title || '',
      assetNumber: asset.assetNumber || '',
      assetType: asset.assetType || '',
    });
    setShowAssetModal(true);
  };

  const handleAssetSubmit = async (e) => {
    e.preventDefault();
    if (!inspectedEmployee?._id) return;
    if (!assetForm.title.trim() || !assetForm.assetNumber.trim() || !assetForm.assetType.trim()) {
      toast.error('Please fill in the asset title, asset number, and asset type.');
      return;
    }

    try {
      setAssetSubmitting(true);
      const res = editingAsset
        ? await api.put(`/users/${inspectedEmployee._id}/assets/${editingAsset._id}`, assetForm)
        : await api.post(`/users/${inspectedEmployee._id}/assets`, assetForm);

      if (res.data.success) {
        toast.success(res.data.message || (editingAsset ? 'Asset updated' : 'Asset assigned'));
        setAssets(res.data.assets || []);
        setShowAssetModal(false);
        setEditingAsset(null);
        setAssetForm({ title: '', assetNumber: '', assetType: '' });
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save asset');
    } finally {
      setAssetSubmitting(false);
    }
  };

  const openCtcModal = () => {
    const current = Number(profileData?.salary?.annualCtc) || 0;
    setCtcForm({
      annualCtc: current > 0 ? String(current) : '',
      note: '',
      // An increment is normally agreed now and paid from next month; a first
      // CTC usually applies to the month being paid now.
      effectiveMonth: current > 0 ? nextMonthKey() : localMonthKey(),
      correction: false,
    });
    setShowCtcModal(true);
  };

  // A revision, not an edit: the server archives the outgoing CTC to salary
  // history so payslips already issued stay explainable.
  const handleCtcSubmit = async (e) => {
    e.preventDefault();
    if (!inspectedEmployee?._id) return;
    const ctc = Number(ctcForm.annualCtc);
    if (!ctc || ctc <= 0) {
      toast.error('Please enter a positive annual CTC.');
      return;
    }

    try {
      setCtcSubmitting(true);
      const res = await api.put(`/users/${inspectedEmployee._id}/salary`, {
        annualCtc: ctc,
        note: ctcForm.note.trim(),
        effectiveFrom: ctcForm.effectiveMonth,
        correction: annualCtc > 0 && ctcForm.correction,
      });
      if (res.data.success) {
        toast.success(res.data.message || 'CTC saved');
        setProfileData((prev) => ({
          ...prev,
          salary: res.data.salary,
          salaryHistory: res.data.salaryHistory,
        }));
        setShowCtcModal(false);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to save CTC');
    } finally {
      setCtcSubmitting(false);
    }
  };

  const handleDeleteAsset = async (assetId) => {
    if (!inspectedEmployee?._id) return;
    if (!window.confirm('Remove this asset from the employee\'s record?')) return;
    try {
      const res = await api.delete(`/users/${inspectedEmployee._id}/assets/${assetId}`);
      if (res.data.success) {
        toast.success('Asset removed');
        setAssets(res.data.assets || []);
      }
    } catch (err) {
      toast.error(err.response?.data?.message || 'Failed to remove asset');
    }
  };

  const getMonthName = (m) => {
    const months = [
      'January', 'February', 'March', 'April', 'May', 'June',
      'July', 'August', 'September', 'October', 'November', 'December',
    ];
    return months[m - 1] || `Month ${m}`;
  };

  if (!inspectedEmployee) {
    return (
      <div className="text-center py-16 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-8 shadow-sm">
        <div className="w-16 h-16 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center mx-auto mb-4">
          <User className="w-8 h-8" />
        </div>
        <h3 className="text-xl font-bold text-slate-900 dark:text-white">No Employee Selected</h3>
        <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
          Please use the Admin Employee Switcher in the top right to select an employee and inspect their full context.
        </p>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="py-20 text-center flex flex-col items-center justify-center gap-3">
        <div className="w-10 h-10 border-3 border-brand-500 border-t-transparent rounded-full animate-spin"></div>
        <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
          Loading {inspectedEmployee.name}'s Employee Context...
        </span>
      </div>
    );
  }

  const emp = profileData || inspectedEmployee;
  const annualCtc = Number(emp?.salary?.annualCtc) || 0;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* 1. EMPLOYEE HEADER SUMMARY CARD */}
      <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-brand-500/5 dark:bg-brand-500/10 rounded-full blur-3xl pointer-events-none"></div>

        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 relative z-10">
          <div className="flex items-center gap-4">
            <img
              src={emp.avatar || demoAvatars.generic(emp.name)}
              alt={emp.name}
              className="w-20 h-20 rounded-xl object-cover border-2 border-brand-400/60 shadow-soft shrink-0"
            />
            <div>
              <div className="flex items-center gap-2.5 flex-wrap">
                <h2 className="text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                  {emp.name}
                </h2>
                <span className="text-xs font-mono font-bold px-2.5 py-0.5 rounded-md bg-brand-500/15 text-brand-700 dark:text-brand-300 border border-brand-500/30">
                  {emp.employeeId}
                </span>
                <span
                  className={`text-xs font-bold px-2.5 py-0.5 rounded-md border ${
                    emp.status === 'Active'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                      : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                  }`}
                >
                  {emp.status || 'Active'}
                </span>
              </div>
              <p className="text-sm font-medium text-slate-600 dark:text-slate-300 mt-1">
                {emp.designation} • {emp.department}
              </p>
              <div className="flex items-center gap-4 mt-2 text-xs text-slate-500 dark:text-slate-400 flex-wrap">
                <span className="flex items-center gap-1">
                  <Mail className="w-3.5 h-3.5 text-brand-500" />
                  {emp.email}
                </span>
                {emp.phone && (
                  <span className="flex items-center gap-1">
                    <Phone className="w-3.5 h-3.5 text-brand-500" />
                    {emp.phone}
                  </span>
                )}
                {emp.joiningDate && (
                  <span className="flex items-center gap-1">
                    <Calendar className="w-3.5 h-3.5 text-brand-500" />
                    Joined {format(new Date(emp.joiningDate), 'MMM yyyy')}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 self-stretch md:self-auto justify-end">
            <Tooltip label="Reload this employee's data" side="bottom">
              <button aria-label="Reload this employee's data"
                type="button"
                onClick={fetchAllEmployeeData}
                className="p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700 transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </Tooltip>
            <button
              type="button"
              onClick={clearInspectedEmployee}
              className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-rose-500/15 hover:text-rose-600 dark:bg-slate-800 dark:hover:bg-rose-950/60 dark:hover:text-rose-300 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-300 transition-all flex items-center gap-2"
            >
              <XCircle className="w-4 h-4" />
              Exit Employee View
            </button>
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: DASHBOARD OVERVIEW */}
      {/* ========================================================================= */}
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          {/* Quick Metrics Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {/* Metric 1: Today Attendance */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Today's Attendance
                </span>
                <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </div>
              </div>
              <div className="text-xl font-black text-slate-900 dark:text-white">
                {attendanceData.today?.status || 'Not Checked In'}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {attendanceData.today?.checkIn
                  ? `In: ${format(new Date(attendanceData.today.checkIn), 'hh:mm a')}`
                  : 'No punch recorded today'}
              </p>
            </div>

            {/* Metric 2: Earned Leave Balance */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Earned Leave · {leaveData.balance?.mode === 'annualEncash' ? 'This Year' : 'This Month'}
                </span>
                <div className="w-8 h-8 rounded-xl bg-brand-500/15 text-brand-600 dark:text-brand-400 flex items-center justify-center">
                  <HeartHandshake className="w-4 h-4" />
                </div>
              </div>
              <div className="text-xl font-black text-slate-900 dark:text-white">
                {leaveData.balance?.paid ?? 0} Days Left
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {leaveData.balance?.credit ?? 0} credited · {unusedLeaveNote(leaveData.balance?.mode)}
              </p>
            </div>

            {/* Metric 4: Documents in Dossier */}
            <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Compliance Dossier
                </span>
                <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <FileText className="w-4 h-4" />
                </div>
              </div>
              <div className="text-xl font-black text-slate-900 dark:text-white">
                {documents.length} Files
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {documents.filter((d) => d.status === 'Verified').length} Verified files
              </p>
            </div>
          </div>

          {/* 7-Day Attendance Rhythm Stream */}
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Past 7 Days Attendance Rhythm
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Weekly presence and work mode stream for {emp.name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('attendance')}
                className="text-xs font-bold text-brand-600 dark:text-brand-400 hover:underline flex items-center gap-1"
              >
                <span>View Full Attendance</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-7 gap-2">
              {attendanceData.weekly.length > 0 ? (
                attendanceData.weekly.map((day, idx) => {
                  const isPresent = day.status === 'Present';
                  const isWeekend = day.status === 'Weekend';
                  const isLeave = day.status === 'Leave';

                  return (
                    <div
                      key={idx}
                      className={`p-3 rounded-xl border text-center transition-all ${
                        isPresent
                          ? 'bg-emerald-500/10 dark:bg-emerald-950/40 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                          : isWeekend
                          ? 'bg-slate-100 dark:bg-slate-850 border-slate-200 dark:border-slate-800 text-slate-500'
                          : isLeave
                          ? 'bg-amber-500/10 dark:bg-amber-950/40 border-amber-500/30 text-amber-800 dark:text-amber-300'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <div className="text-[11px] font-bold uppercase">{day.shortDay || day.dayName?.slice(0, 3)}</div>
                      <div className="text-base font-black my-0.5">{day.dayNumber || day.date?.slice(-2)}</div>
                      <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-white/60 dark:bg-slate-900 inline-block truncate max-w-full">
                        {day.status}
                      </span>
                    </div>
                  );
                })
              ) : (
                <div className="col-span-7 py-6 text-center text-xs text-slate-400">
                  Weekly stream synced with employee check-ins.
                </div>
              )}
            </div>
          </div>

          {/* Recent Activity Feed */}
          <div className="p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Recent Activity & Event Stream
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Chronological record of attendance, leave requests, payslips, and compliance files
                </p>
              </div>
              <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-brand-500/10 text-brand-600 dark:text-brand-300 border border-brand-500/25">
                {recentActivities.length} Events
              </span>
            </div>

            {recentActivities.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No recent activity records found for this employee.
              </div>
            ) : (
              <div className="space-y-2.5">
                {recentActivities.map((act) => (
                  <div
                    key={act.id}
                    className="p-3.5 rounded-xl bg-slate-50/80 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800/80 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0">
                        {act.type === 'attendance' ? (
                          <Clock className="w-4 h-4" />
                        ) : act.type === 'leave' ? (
                          <CalendarDays className="w-4 h-4" />
                        ) : act.type === 'salary' ? (
                          <DollarSign className="w-4 h-4" />
                        ) : (
                          <FileText className="w-4 h-4" />
                        )}
                      </div>
                      <div>
                        <div className="text-xs font-bold text-slate-900 dark:text-white">{act.title}</div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">{act.description}</p>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 uppercase">
                        {act.status}
                      </span>
                      <div className="text-[10px] text-slate-400 mt-1">
                        {format(act.timestamp, 'MMM dd, hh:mm a')}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: EMPLOYEE PROFILE */}
      {/* ========================================================================= */}
      {activeTab === 'profile' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Personal & Organizational Dossier
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Official employee identity and HR record
              </p>
            </div>

            {!isEditingProfile ? (
              <button
                type="button"
                onClick={() => setIsEditingProfile(true)}
                className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5"
              >
                <User className="w-3.5 h-3.5" />
                Edit Information
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIsEditingProfile(false)}
                  className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold hover:bg-slate-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveProfile}
                  disabled={savingProfile}
                  className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold transition-all flex items-center gap-1.5"
                >
                  <Check className="w-3.5 h-3.5" />
                  {savingProfile ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            )}
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-6">
            {/* Primary Details Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  disabled={!isEditingProfile}
                  value={editFormData.name || ''}
                  onChange={(e) => setEditFormData({ ...editFormData, name: e.target.value })}
                  className="theme-input w-full"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Work Email
                </label>
                <input
                  type="email"
                  disabled={!isEditingProfile}
                  value={editFormData.email || ''}
                  onChange={(e) => setEditFormData({ ...editFormData, email: e.target.value })}
                  className="theme-input w-full"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Contact Phone
                </label>
                <input
                  type="text"
                  disabled={!isEditingProfile}
                  value={editFormData.phone || ''}
                  onChange={(e) => setEditFormData({ ...editFormData, phone: e.target.value })}
                  placeholder="+91 98765 43210"
                  className="theme-input w-full"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Department
                </label>
                <input
                  type="text"
                  disabled={!isEditingProfile}
                  value={editFormData.department || ''}
                  onChange={(e) => setEditFormData({ ...editFormData, department: e.target.value })}
                  className="theme-input w-full"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Designation
                </label>
                <input
                  type="text"
                  disabled={!isEditingProfile}
                  value={editFormData.designation || ''}
                  onChange={(e) => setEditFormData({ ...editFormData, designation: e.target.value })}
                  className="theme-input w-full"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Employment Status
                </label>
                <select
                  disabled={!isEditingProfile}
                  value={editFormData.status || 'Active'}
                  onChange={(e) => setEditFormData({ ...editFormData, status: e.target.value })}
                  className="theme-input w-full"
                >
                  <option value="Active">Active</option>
                  <option value="Inactive">Inactive</option>
                  <option value="On Leave">On Leave</option>
                </select>
              </div>
            </div>

            {/* Pages — optional, for creators. One person can work on several pages
                and one page can have several creators. Pages are created in Org Settings. */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
              <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-1">
                <FileText className="w-4 h-4 text-brand-500" />
                Pages
              </h4>
              <p className="text-slate-500 dark:text-slate-400 mb-3">
                Optional. Pick the pages this employee creates for. Add new pages in Org Settings → Pages.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {(editFormData.pages || []).map((pid) => {
                  const page = allPages.find((p) => p._id === pid);
                  return (
                    <span
                      key={pid}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-brand-500/10 text-brand-700 dark:text-brand-300 font-semibold"
                    >
                      {page?.name || 'Deleted page'}
                      {isEditingProfile && (
                        <button
                          type="button"
                          aria-label={`Remove ${page?.name || 'page'}`}
                          onClick={() =>
                            setEditFormData({
                              ...editFormData,
                              pages: editFormData.pages.filter((id) => id !== pid),
                            })
                          }
                          className="hover:text-rose-600"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </span>
                  );
                })}
                {!isEditingProfile && !(editFormData.pages || []).length && (
                  <span className="text-slate-400">No pages assigned</span>
                )}
                {isEditingProfile && (
                  <select
                    value=""
                    onChange={(e) =>
                      e.target.value &&
                      setEditFormData({
                        ...editFormData,
                        pages: [...(editFormData.pages || []), e.target.value],
                      })
                    }
                    className="theme-input w-48"
                  >
                    <option value="">
                      {allPages.length ? '+ Add page' : 'No pages created yet'}
                    </option>
                    {allPages
                      .filter((p) => !(editFormData.pages || []).includes(p._id))
                      .map((p) => (
                        <option key={p._id} value={p._id}>
                          {p.name}
                        </option>
                      ))}
                  </select>
                )}
              </div>
            </div>

            {/* Weekly Off Days — HR sets this per person any time after onboarding, since
                different offices/roles run different week schedules (e.g. only Sunday off
                instead of the usual Saturday+Sunday). Leaving nothing selected falls back
                to the organisation's default weekly off from Org Settings. */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
              <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-1">
                <CalendarDays className="w-4 h-4 text-brand-500" />
                Weekly Off Days
              </h4>
              <p className="text-slate-500 dark:text-slate-400 mb-3">
                Pick this employee's paid weekly off. Leave nothing selected to use the
                organisation's default (set in Org Settings) instead.
              </p>
              <div className="flex flex-wrap gap-2">
                {[
                  { value: 0, label: 'Sun' },
                  { value: 1, label: 'Mon' },
                  { value: 2, label: 'Tue' },
                  { value: 3, label: 'Wed' },
                  { value: 4, label: 'Thu' },
                  { value: 5, label: 'Fri' },
                  { value: 6, label: 'Sat' },
                ].map((day) => {
                  const selected = (editFormData.weeklyOffDays || []).includes(day.value);
                  return (
                    <button
                      key={day.value}
                      type="button"
                      disabled={!isEditingProfile}
                      onClick={() => {
                        const current = editFormData.weeklyOffDays || [];
                        const next = selected
                          ? current.filter((d) => d !== day.value)
                          : [...current, day.value].sort();
                        setEditFormData({ ...editFormData, weeklyOffDays: next });
                      }}
                      className={`px-3 py-1.5 rounded-lg font-semibold border transition-colors disabled:opacity-60 disabled:cursor-not-allowed ${
                        selected
                          ? 'bg-brand-600 border-brand-600 text-white'
                          : 'bg-white dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-brand-400'
                      }`}
                    >
                      {day.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Office Timing — most people follow the org shift from Org Settings; HR can
                give a few people their own start/end time. Late marks and early exits are
                then judged against this timing, from their next punch onwards. */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
              <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-1">
                <Clock className="w-4 h-4 text-brand-500" />
                Office Timing
              </h4>
              <p className="text-slate-500 dark:text-slate-400 mb-3">
                Company default:{' '}
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  {orgShift ? `${orgShift.shiftStart} – ${orgShift.shiftEnd}, ${orgShift.graceMinutes} min grace` : '—'}
                </span>
                . Give this employee their own timing only if their day differs. Changes apply
                from their next check-in; past attendance is not recalculated.
              </p>

              <label className="inline-flex items-center gap-2 mb-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={!isEditingProfile}
                  checked={!editFormData.customShift?.enabled}
                  onChange={(e) =>
                    setEditFormData({
                      ...editFormData,
                      customShift: {
                        ...editFormData.customShift,
                        enabled: !e.target.checked,
                        // Start from the company timing so HR only edits what differs.
                        shiftStart: editFormData.customShift?.shiftStart || orgShift?.shiftStart || '',
                        shiftEnd: editFormData.customShift?.shiftEnd || orgShift?.shiftEnd || '',
                      },
                    })
                  }
                  className="w-4 h-4 accent-brand-600 disabled:cursor-not-allowed"
                />
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Use company default timing
                </span>
              </label>

              {editFormData.customShift?.enabled && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1">Office Start</label>
                    <input
                      type="time"
                      required
                      disabled={!isEditingProfile}
                      value={editFormData.customShift.shiftStart}
                      onChange={(e) =>
                        setEditFormData({
                          ...editFormData,
                          customShift: { ...editFormData.customShift, shiftStart: e.target.value },
                        })
                      }
                      className="theme-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1">Office End</label>
                    <input
                      type="time"
                      required
                      disabled={!isEditingProfile}
                      value={editFormData.customShift.shiftEnd}
                      onChange={(e) =>
                        setEditFormData({
                          ...editFormData,
                          customShift: { ...editFormData.customShift, shiftEnd: e.target.value },
                        })
                      }
                      className="theme-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-600 dark:text-slate-400 mb-1">
                      Grace (min)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="240"
                      disabled={!isEditingProfile}
                      placeholder={orgShift ? `${orgShift.graceMinutes} (company)` : 'Company default'}
                      value={editFormData.customShift.graceMinutes}
                      onChange={(e) =>
                        setEditFormData({
                          ...editFormData,
                          customShift: { ...editFormData.customShift, graceMinutes: e.target.value },
                        })
                      }
                      className="theme-input w-full"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Attendance tracking — for roles where punch in/out doesn't matter. Off
                means no punch buttons, no absences, and HR enters their pay each run. */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
              <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-1">
                <CalendarOff className="w-4 h-4 text-brand-500" />
                Attendance Tracking
              </h4>
              <p className="text-slate-500 dark:text-slate-400 mb-3">
                Turn this on for employees who don't need to punch in/out. They won't see the
                punch option, won't be marked absent, and HR enters their salary in each payroll run.
              </p>
              <label className="inline-flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  disabled={!isEditingProfile}
                  checked={!!editFormData.attendanceExempt}
                  onChange={(e) =>
                    setEditFormData({ ...editFormData, attendanceExempt: e.target.checked })
                  }
                  className="w-4 h-4 accent-brand-600 disabled:cursor-not-allowed"
                />
                <span className="font-semibold text-slate-700 dark:text-slate-300">
                  Punch in/out not required
                </span>
              </label>
            </div>

            {/* Personal earned-leave rate — overrides the department's for this one person. */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
              <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-2 mb-1">
                <CalendarDays className="w-4 h-4 text-brand-500" />
                Monthly Paid Leave
              </h4>
              <p className="text-slate-500 dark:text-slate-400 mb-3">
                Set this only when this employee should get a different number of paid leave days than
                their department. Leave it empty to use the department rate. Applies from this month.
              </p>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="0"
                  max="31"
                  step="0.5"
                  disabled={!isEditingProfile}
                  value={editFormData.earnedPerMonth ?? ''}
                  onChange={(e) => setEditFormData({ ...editFormData, earnedPerMonth: e.target.value })}
                  placeholder="Department rate"
                  className="theme-input w-40"
                />
                <span className="text-slate-500 dark:text-slate-400">days / month</span>
              </div>
              {leaveData.balance?.earnedPerMonth !== undefined && (
                <p className="text-[10px] text-slate-400 mt-1">
                  Currently {leaveData.balance.earnedPerMonth} days / month ·{' '}
                  {rateSourceLabel(leaveData.balance.rateSource, inspectedEmployee?.department)}
                </p>
              )}
            </div>

            {/* Address & Emergency Contact */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
              <div className="space-y-3">
                <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-brand-500" />
                  Residential Address
                </h4>
                <div>
                  <label className="block text-slate-500 mb-1">Street Address</label>
                  <input
                    type="text"
                    disabled={!isEditingProfile}
                    value={editFormData.address?.street || ''}
                    onChange={(e) =>
                      setEditFormData({
                        ...editFormData,
                        address: { ...editFormData.address, street: e.target.value },
                      })
                    }
                    placeholder="e.g. 42 MG Road"
                    className="theme-input w-full"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-500 mb-1">City</label>
                    <input
                      type="text"
                      disabled={!isEditingProfile}
                      value={editFormData.address?.city || ''}
                      onChange={(e) =>
                        setEditFormData({
                          ...editFormData,
                          address: { ...editFormData.address, city: e.target.value },
                        })
                      }
                      placeholder="Bengaluru"
                      className="theme-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">State</label>
                    <input
                      type="text"
                      disabled={!isEditingProfile}
                      value={editFormData.address?.state || ''}
                      onChange={(e) =>
                        setEditFormData({
                          ...editFormData,
                          address: { ...editFormData.address, state: e.target.value },
                        })
                      }
                      placeholder="Karnataka"
                      className="theme-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">PIN Code</label>
                    <input
                      type="text"
                      disabled={!isEditingProfile}
                      value={editFormData.address?.zip || ''}
                      onChange={(e) =>
                        setEditFormData({
                          ...editFormData,
                          address: { ...editFormData.address, zip: e.target.value },
                        })
                      }
                      placeholder="560001"
                      className="theme-input w-full"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <HeartHandshake className="w-4 h-4 text-rose-500" />
                  Emergency Contact
                </h4>
                <div>
                  <label className="block text-slate-500 mb-1">Contact Name</label>
                  <input
                    type="text"
                    disabled={!isEditingProfile}
                    value={editFormData.emergencyContact?.name || ''}
                    onChange={(e) =>
                      setEditFormData({
                        ...editFormData,
                        emergencyContact: { ...editFormData.emergencyContact, name: e.target.value },
                      })
                    }
                    placeholder="e.g. Ramesh Kulkarni"
                    className="theme-input w-full"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-500 mb-1">Relationship</label>
                    <input
                      type="text"
                      disabled={!isEditingProfile}
                      value={editFormData.emergencyContact?.relation || ''}
                      onChange={(e) =>
                        setEditFormData({
                          ...editFormData,
                          emergencyContact: {
                            ...editFormData.emergencyContact,
                            relation: e.target.value,
                          },
                        })
                      }
                      placeholder="Spouse / Parent"
                      className="theme-input w-full"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-500 mb-1">Emergency Phone</label>
                    <input
                      type="text"
                      disabled={!isEditingProfile}
                      value={editFormData.emergencyContact?.phone || ''}
                      onChange={(e) =>
                        setEditFormData({
                          ...editFormData,
                          emergencyContact: {
                            ...editFormData.emergencyContact,
                            phone: e.target.value,
                          },
                        })
                      }
                      placeholder="+91 98765 00000"
                      className="theme-input w-full"
                    />
                  </div>
                </div>
              </div>
            </div>
          </form>

          <SalaryCard
            salary={emp?.salary}
            salaryHistory={emp?.salaryHistory}
            onEditCtc={openCtcModal}
            editDisabled={!profileData}
          />

          {inspectedEmployee?._id && <BankDetailsCard employeeId={inspectedEmployee._id} mode="hr" />}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: ATTENDANCE HISTORY */}
      {/* ========================================================================= */}
      {activeTab === 'attendance' && (
        <div className="space-y-6">
          {/* Summary Stats */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
              <div className="text-2xl font-black text-emerald-600 dark:text-emerald-400">
                {attendanceData.stats?.presentCount ?? 5}
              </div>
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mt-0.5">
                Present Days
              </div>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
              <div className="text-2xl font-black text-amber-600 dark:text-amber-400">
                {attendanceData.stats?.halfDayCount ?? 0}
              </div>
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mt-0.5">
                Half Days
              </div>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
              <div className="text-2xl font-black text-brand-600 dark:text-brand-400">
                {formatHours(attendanceData.stats?.totalHoursWorked)}
              </div>
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mt-0.5">
                Total Logged
              </div>
            </div>
            <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center">
              <div className="text-2xl font-black text-brand-600 dark:text-brand-400">
                {formatHours(attendanceData.stats?.avgDailyHours)}
              </div>
              <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mt-0.5">
                Avg Daily
              </div>
            </div>
          </div>

          {/* Records Table */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              30-Day Punch & Attendance Records
            </h3>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-400 uppercase font-semibold">
                    <th className="pb-3 font-semibold">Date</th>
                    <th className="pb-3 font-semibold">Check In</th>
                    <th className="pb-3 font-semibold">Check Out</th>
                    <th className="pb-3 font-semibold">Total Hours</th>
                    <th className="pb-3 font-semibold">Mode</th>
                    <th className="pb-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-medium">
                  {attendanceData.records.length > 0 ? (
                    attendanceData.records.map((r) => (
                      <tr key={r._id} className="hover:bg-slate-50/50 dark:hover:bg-slate-850/50">
                        <td className="py-3 font-bold text-slate-900 dark:text-white">
                          {format(new Date(r.date), 'EEE, dd MMM yyyy')}
                        </td>
                        <td className="py-3 text-slate-700 dark:text-slate-300 font-mono">
                          {r.checkIn ? format(new Date(r.checkIn), 'hh:mm a') : '—'}
                        </td>
                        <td className="py-3 text-slate-700 dark:text-slate-300 font-mono">
                          {r.checkOut ? format(new Date(r.checkOut), 'hh:mm a') : '—'}
                        </td>
                        <td className="py-3 font-bold text-brand-600 dark:text-brand-400">
                          {r.totalHours ? formatHours(r.totalHours) : '—'}
                        </td>
                        <td className="py-3 text-slate-500">{r.workMode || 'Office'}</td>
                        <td className="py-3">
                          <span
                            className={`px-2.5 py-0.5 rounded-full font-bold text-[11px] border ${
                              r.status === 'Present'
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                : r.status === 'Half-day'
                                ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                                : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                            }`}
                          >
                            {r.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan="6" className="py-6 text-center text-slate-400">
                        No attendance punch logs found for this employee.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: LEAVES & TIME OFF */}
      {/* ========================================================================= */}
      {activeTab === 'leaves' && (
        <div className="space-y-6">
          {/* Balance Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="p-5 rounded-xl bg-emerald-500/10 dark:bg-emerald-950/40 border border-emerald-500/30 space-y-1">
              <span className="text-xs font-bold uppercase text-emerald-800 dark:text-emerald-300">
                Earned Leave · {leaveData.balance?.mode === 'annualEncash' ? 'This Year' : 'This Month'}
              </span>
              <div className="text-2xl font-black text-emerald-700 dark:text-emerald-200">
                {leaveData.balance?.paid ?? 0} Days Remaining
              </div>
              <p className="text-xs text-emerald-600 dark:text-emerald-400">
                {leaveData.balance?.used ?? 0} taken
                {leaveData.balance?.pending ? ` · ${leaveData.balance.pending} pending` : ''} ·{' '}
                {unusedLeaveNote(leaveData.balance?.mode)}
              </p>
            </div>

            <div className="p-5 rounded-xl bg-blue-500/10 dark:bg-blue-950/40 border border-blue-500/30 space-y-1">
              <span className="text-xs font-bold uppercase text-blue-800 dark:text-blue-300">
                Monthly Credit
              </span>
              <div className="text-2xl font-black text-blue-700 dark:text-blue-200">
                {leaveData.balance?.earnedPerMonth ?? 0} Days / Month
              </div>
              <p className="text-xs text-blue-600 dark:text-blue-400">
                {rateSourceLabel(leaveData.balance?.rateSource, inspectedEmployee?.department)}
              </p>
            </div>

            {(leaveData.balance?.casualPerMonth ?? 0) > 0 ? (
              <div className="p-5 rounded-xl bg-violet-500/10 dark:bg-violet-950/40 border border-violet-500/30 space-y-1">
                <span className="text-xs font-bold uppercase text-violet-800 dark:text-violet-300">
                  Casual/Sick · This Month
                </span>
                <div className="text-2xl font-black text-violet-700 dark:text-violet-200">
                  {leaveData.balance?.casual ?? 0} Days Remaining
                </div>
                <p className="text-xs text-violet-600 dark:text-violet-400">
                  {leaveData.balance?.casualUsed ?? 0} taken
                  {leaveData.balance?.casualPending ? ` · ${leaveData.balance.casualPending} pending` : ''} · lapses at month end
                </p>
              </div>
            ) : (
              <div className="p-5 rounded-xl bg-brand-500/10 dark:bg-brand-950/40 border border-brand-500/30 space-y-1">
                <span className="text-xs font-bold uppercase text-brand-800 dark:text-brand-300">
                  Unpaid Leave
                </span>
                <div className="text-2xl font-black text-brand-700 dark:text-brand-200">
                  {leaveData.balance?.unpaid ?? 0} Days Taken
                </div>
                <p className="text-xs text-brand-600 dark:text-brand-400">Deducted from monthly payroll</p>
              </div>
            )}
          </div>

          <LeaveBalanceAdjustments
            employee={emp}
            balance={leaveData.balance}
            onBalanceChange={(updated) => {
              if (!updated) return;
              setLeaveData((prev) => ({ ...prev, balance: updated }));
              updateInspectedEmployee?.({ leaveBalance: updated });
            }}
          />

          {/* Submitted Applications List */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-4">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Submitted Leave Applications
            </h3>

            {leaveData.leaves.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                No leave requests on record for {emp.name}.
              </div>
            ) : (
              <div className="space-y-3">
                {leaveData.leaves.map((l) => (
                  <div
                    key={l._id}
                    className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-bold text-slate-900 dark:text-white">
                          {leaveTitle(l.leaveType)}
                        </span>
                        <span className="text-xs font-mono font-semibold px-2 py-0.5 rounded bg-brand-500/10 text-brand-600 dark:text-brand-300">
                          {l.daysCount || l.days || 1} day(s)
                        </span>
                      </div>
                      <span
                        className={`text-xs font-bold px-3 py-1 rounded-full border ${
                          l.status === 'Approved'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : l.status === 'Pending'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                        }`}
                      >
                        {l.status}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      <strong>Dates:</strong> {l.startDate} to {l.endDate}
                    </p>

                    {l.reason && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 bg-white/60 dark:bg-slate-900 p-2 rounded-xl border border-slate-200/60 dark:border-slate-800">
                        <em>Reason:</em> "{l.reason}"
                      </p>
                    )}

                    {l.hrRemarks && (
                      <div className="text-xs text-brand-600 dark:text-brand-300 font-medium">
                        <strong>HR Remark:</strong> {l.hrRemarks}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 5: PAYROLL & SALARY */}
      {/* ========================================================================= */}
      {activeTab === 'payroll' && (
        <div className="space-y-6">
          {salaryData.payslips.length === 0 ? (
            <div className="p-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
              No salary records found for this employee.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Left Column: Payslip Selector */}
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-sm space-y-3">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                  Select Pay Period
                </h3>
                <div className="space-y-2">
                  {salaryData.payslips.map((sal) => {
                    const isSelected = selectedPayslip?._id === sal._id;
                    return (
                      <button
                        key={sal._id}
                        type="button"
                        onClick={() => setSelectedPayslip(sal)}
                        className={`w-full text-left p-3 rounded-xl border transition-all ${
                          isSelected
                            ? 'bg-brand-500/10 border-brand-500/40 text-brand-600 dark:text-brand-300 shadow-sm'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-850 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-xs">
                            {getMonthName(sal.month)} {sal.year}
                          </span>
                          <span className="font-mono font-bold text-xs text-emerald-600 dark:text-emerald-400">
                            ₹{sal.netSalary?.toLocaleString('en-IN')}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5 flex items-center justify-between">
                          <span>Status: {sal.paymentStatus || 'Paid'}</span>
                          <span>Gross: ₹{sal.grossEarnings?.toLocaleString('en-IN')}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Right Column: Full Itemized Payslip */}
              {selectedPayslip && (
                <div className="lg:col-span-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-6">
                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
                    <div className="flex items-center gap-3">
                      <TaggifyIcon size={40} />
                      <div>
                        <h4 className="text-base font-black text-slate-900 dark:text-white">
                          Taggify Media Pvt. Ltd.
                        </h4>
                        <p className="text-xs text-slate-500">
                          Payslip for {getMonthName(selectedPayslip.month)} {selectedPayslip.year}
                        </p>
                      </div>
                    </div>
                    <span className="text-xs font-mono font-bold px-3 py-1 rounded-xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-brand-600 dark:text-brand-300">
                      WZ-{selectedPayslip.year}{String(selectedPayslip.month).padStart(2, '0')}-{emp.employeeId}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-xs">
                    {/* Earnings — same fields the employee's own payslip reads */}
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                      <h5 className="font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider text-[11px]">
                        Earnings
                      </h5>
                      <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                        <span className="text-slate-500">Basic Salary</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {inr(selectedPayslip.basicSalary)}
                        </span>
                      </div>
                      {(selectedPayslip.hra || 0) > 0 && (
                        <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                          <span className="text-slate-500">House Rent Allowance (HRA)</span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {inr(selectedPayslip.hra)}
                          </span>
                        </div>
                      )}
                      {(selectedPayslip.allowances || 0) > 0 && (
                        <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                          <span className="text-slate-500">Special / Other Allowances</span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {inr(selectedPayslip.allowances)}
                          </span>
                        </div>
                      )}
                      {(selectedPayslip.incentive || 0) > 0 && (
                        <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                          <span className="text-slate-500">Incentive</span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {inr(selectedPayslip.incentive)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between pt-2 text-sm font-black text-slate-900 dark:text-white">
                        <span>Gross Earnings</span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          {inr(selectedPayslip.grossSalary)}
                        </span>
                      </div>
                    </div>

                    {/* Deductions — PF and TDS only appear on older payslips that carry them */}
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                      <h5 className="font-bold text-rose-600 dark:text-rose-400 uppercase tracking-wider text-[11px]">
                        Deductions
                      </h5>
                      {(selectedPayslip.deductions?.pf || 0) > 0 && (
                        <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                          <span className="text-slate-500">Provident Fund (PF)</span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {inr(selectedPayslip.deductions?.pf)}
                          </span>
                        </div>
                      )}
                      {(selectedPayslip.deductions?.tax || 0) > 0 && (
                        <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                          <span className="text-slate-500">Income Tax (TDS)</span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {inr(selectedPayslip.deductions?.tax)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                        <span className="text-slate-500">Unpaid Leave Deductions</span>
                        <span className="font-bold text-slate-900 dark:text-white">
                          {inr(selectedPayslip.deductions?.unpaidLeaveDeduction)}
                        </span>
                      </div>
                      {(selectedPayslip.deductions?.advance || 0) > 0 && (
                        <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                          <span className="text-slate-500">Salary Advance Recovery</span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {inr(selectedPayslip.deductions?.advance)}
                          </span>
                        </div>
                      )}
                      {(selectedPayslip.deductions?.other || 0) > 0 && (
                        <div className="flex justify-between py-1 border-b border-slate-200/60 dark:border-slate-800">
                          <span className="text-slate-500">Other Deductions</span>
                          <span className="font-bold text-slate-900 dark:text-white">
                            {inr(selectedPayslip.deductions?.other)}
                          </span>
                        </div>
                      )}
                      <div className="flex justify-between pt-2 text-sm font-black text-slate-900 dark:text-white">
                        <span>Total Deductions</span>
                        <span className="text-rose-600 dark:text-rose-400">
                          {inr((selectedPayslip.grossSalary || 0) - (selectedPayslip.netSalary || 0))}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Net Pay Callout */}
                  <div className="p-4 rounded-xl bg-brand-500/10 border border-brand-500/30 flex items-center justify-between">
                    <div>
                      <div className="text-xs font-bold uppercase tracking-wider text-brand-700 dark:text-brand-300">
                        Net Salary Transfer
                      </div>
                      <p className="text-xs text-slate-500">Direct Deposit to registered bank account</p>
                    </div>
                    <div className="text-2xl font-black text-brand-600 dark:text-brand-400">
                      ₹{selectedPayslip.netSalary?.toLocaleString('en-IN')}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 6: DOCUMENTS DOSSIER */}
      {/* ========================================================================= */}
      {activeTab === 'documents' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Compliance & Employee Dossier
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Official documents submitted by {emp.name}
              </p>
            </div>

            <button
              type="button"
              onClick={() => setShowAddDocModal(true)}
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Upload Document
            </button>
          </div>

          {documents.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400 space-y-2">
              <FileText className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p>No documents uploaded to this employee's dossier.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {documents.map((doc) => {
                const isVerified = doc.status === 'Verified';
                const isPending = doc.status === 'Pending' || doc.status === 'Pending Verification';
                const isRejected = doc.status === 'Rejected';

                return (
                  <div
                    key={doc._id}
                    className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                        <div>
                          <h4 className="text-xs font-bold text-slate-900 dark:text-white">{doc.name}</h4>
                          <span className="text-[10px] text-slate-500 dark:text-slate-400">
                            {doc.type} • {doc.fileSize || '—'}
                          </span>
                          {isRejected && doc.rejectionReason && (
                            <div className="mt-1.5 text-[10px] text-rose-600 dark:text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg px-2 py-1">
                              <span className="font-bold">Reason:</span> {doc.rejectionReason}
                            </div>
                          )}
                          {doc.reviewedByName && !isPending && (
                            <div className="mt-1 text-[10px] text-slate-400 dark:text-slate-500">
                              {doc.status} by {doc.reviewedByName}
                              {doc.reviewedAt
                                ? ` on ${new Date(doc.reviewedAt).toLocaleDateString('en-IN')}`
                                : ''}
                            </div>
                          )}
                        </div>
                      </div>

                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full border uppercase ${
                          isVerified
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : isPending
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
                            : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                        }`}
                      >
                        {doc.status || 'Verified'}
                      </span>
                    </div>

                    {/* Admin Verification Controls */}
                    <div className="flex items-center justify-between pt-2 border-t border-slate-200/60 dark:border-slate-800/60 text-xs">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleDownloadDocument(doc)}
                          disabled={!doc.storedName}
                          title={doc.storedName ? 'Download PDF' : 'No file attached to this legacy record'}
                          className="px-2 py-1 rounded-lg font-bold text-[10px] bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-brand-100 dark:hover:bg-brand-900/50 disabled:opacity-30 disabled:cursor-not-allowed flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />
                          PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVerifyDocument(doc._id, 'Verified')}
                          className={`px-2 py-1 rounded-lg font-bold text-[10px] transition-colors ${
                            isVerified
                              ? 'bg-emerald-500 text-white'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-emerald-500 hover:text-white'
                          }`}
                        >
                          Verify
                        </button>
                        <button
                          type="button"
                          onClick={() => handleVerifyDocument(doc._id, 'Pending')}
                          className={`px-2 py-1 rounded-lg font-bold text-[10px] transition-colors ${
                            isPending
                              ? 'bg-amber-500 text-white'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-amber-500 hover:text-white'
                          }`}
                        >
                          Mark Pending
                        </button>
                        <button
                          type="button"
                          onClick={() => { setRejectTarget(doc); setRejectReason(''); }}
                          className={`px-2 py-1 rounded-lg font-bold text-[10px] transition-colors ${
                            isRejected
                              ? 'bg-rose-500 text-white'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-rose-500 hover:text-white'
                          }`}
                        >
                          Reject
                        </button>
                      </div>

                      <Tooltip label="Delete document" side="top">
                        <button aria-label="Delete document"
                          type="button"
                          onClick={() => handleDeleteDocument(doc._id)}
                          className="p-1 rounded-lg text-slate-400 hover:text-rose-500 transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </Tooltip>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Upload Document Modal */}
          {/* REJECT DOCUMENT MODAL — a rejection must say what to fix */}
      {rejectTarget && (
        <div className="fixed inset-0 z-[60] bg-slate-950/70 backdrop-blur-md flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl max-w-md w-full p-6 shadow-soft space-y-5">
            <div className="flex items-center gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div className="w-10 h-10 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                <XCircle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-lg font-bold text-slate-900 dark:text-white">Reject Document</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 break-all">
                  {rejectTarget.name}
                </p>
              </div>
            </div>

            <form onSubmit={submitRejection} className="space-y-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                  Reason for rejection *
                </label>
                <textarea
                  required
                  rows={3}
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  placeholder="e.g. The scan is blurry — please upload a clearer copy."
                  className="theme-input w-full"
                />
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1.5">
                  {inspectedEmployee?.name} sees this, so they know exactly what to correct.
                </p>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => { setRejectTarget(null); setRejectReason(''); }}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-6 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold flex items-center gap-2"
                >
                  <XCircle className="w-4 h-4" />
                  Reject Document
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAddDocModal && (
            <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 max-w-md w-full shadow-soft space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-base font-bold text-slate-900 dark:text-white">
                    Add Document to {emp.name}'s Dossier
                  </h4>
                  <Tooltip label="Close" side="left">
                    <button aria-label="Close"
                      type="button"
                      onClick={() => setShowAddDocModal(false)}
                      className="p-1 rounded-lg text-slate-400 hover:text-white"
                    >
                      <XCircle className="w-5 h-5" />
                    </button>
                  </Tooltip>
                </div>

                <form onSubmit={handleAddDocument} className="space-y-3.5 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      PDF File *
                    </label>
                    <label
                      className={`block cursor-pointer p-4 rounded-xl border-2 border-dashed text-center transition-all ${
                        selectedFile
                          ? 'border-emerald-400 bg-emerald-50/50 dark:bg-emerald-950/20'
                          : 'border-brand-300 dark:border-brand-800 hover:border-brand-500'
                      }`}
                    >
                      <input
                        type="file"
                        accept="application/pdf,.pdf"
                        className="hidden"
                        onChange={(e) => {
                          handleFilePicked(e.target.files?.[0]);
                          e.target.value = '';
                        }}
                      />
                      {selectedFile ? (
                        <>
                          <FileText className="w-6 h-6 mx-auto text-emerald-600 mb-1.5" />
                          <div className="font-bold text-slate-800 dark:text-slate-200 break-all">
                            {selectedFile.name}
                          </div>
                          <div className="text-[10px] text-emerald-700 dark:text-emerald-400 mt-1">
                            {(selectedFile.size / 1024).toFixed(1)} KB · click to change
                          </div>
                        </>
                      ) : (
                        <>
                          <Upload className="w-6 h-6 mx-auto text-brand-500 mb-1.5" />
                          <div className="font-bold text-slate-800 dark:text-slate-200">
                            Choose a PDF from your device
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                            PDF only · up to {MAX_DOC_MB} MB
                          </div>
                        </>
                      )}
                    </label>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Document Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={newDoc.name}
                      onChange={(e) => setNewDoc({ ...newDoc, name: e.target.value })}
                      placeholder="e.g. Aadhaar Card, Degree Certificate"
                      className="theme-input w-full"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Category
                    </label>
                    <select
                      value={newDoc.type}
                      onChange={(e) => setNewDoc({ ...newDoc, type: e.target.value })}
                      className="theme-input w-full"
                    >
                      <option value="Government ID">Government ID</option>
                      <option value="Address Proof">Address Proof</option>
                      <option value="Educational Certificate">Educational Certificate</option>
                      <option value="Experience Certificate">Experience Certificate</option>
                      <option value="Offer Letter">Offer Letter</option>
                      <option value="Tax Declaration">Tax Declaration</option>
                    </select>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowAddDocModal(false)}
                      className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-xl bg-brand-600 text-white font-bold hover:bg-brand-500"
                    >
                      Save Document
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 7: ASSETS */}
      {/* ========================================================================= */}
      {activeTab === 'assets' && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-sm space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Assigned Assets
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Company property assigned to {emp.name} — laptop, phone, and other equipment.
              </p>
            </div>

            <button
              type="button"
              onClick={openAddAsset}
              className="px-4 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold transition-all shadow-sm flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              Assign Asset
            </button>
          </div>

          {assets.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400 space-y-2">
              <Laptop className="w-8 h-8 mx-auto text-slate-300 dark:text-slate-600" />
              <p>No assets assigned to this employee yet.</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {assets.map((asset) => (
                <div
                  key={asset._id}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center shrink-0">
                      <Laptop className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {asset.title}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-medium px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {asset.assetType}
                        </span>
                        <span className="flex items-center gap-0.5">
                          <Hash className="w-3 h-3" />
                          {asset.assetNumber}
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <Tooltip label="Edit asset" side="top">
                      <button aria-label="Edit asset"
                        type="button"
                        onClick={() => openEditAsset(asset)}
                        className="p-1 rounded-lg text-slate-400 hover:text-brand-500 transition-colors"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </Tooltip>
                    <Tooltip label="Remove asset" side="top">
                      <button aria-label="Remove asset"
                        type="button"
                        onClick={() => handleDeleteAsset(asset._id)}
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-500 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </Tooltip>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* ADD/EDIT ASSET MODAL */}
          {showAssetModal && (
            <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
              <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 max-w-md w-full shadow-soft space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-base font-bold text-slate-900 dark:text-white">
                    {editingAsset ? `Edit Asset` : `Assign Asset to ${emp.name}`}
                  </h4>
                  <Tooltip label="Close" side="left">
                    <button aria-label="Close"
                      type="button"
                      onClick={() => { setShowAssetModal(false); setEditingAsset(null); }}
                      className="p-1 rounded-lg text-slate-400 hover:text-white"
                    >
                      <XCircle className="w-5 h-5" />
                    </button>
                  </Tooltip>
                </div>

                <form onSubmit={handleAssetSubmit} className="space-y-3.5 text-xs">
                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Asset Title *
                    </label>
                    <input
                      type="text"
                      required
                      value={assetForm.title}
                      onChange={(e) => setAssetForm({ ...assetForm, title: e.target.value })}
                      placeholder="e.g. Dell Latitude 5420 Laptop"
                      className="theme-input w-full"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Asset Number *
                    </label>
                    <input
                      type="text"
                      required
                      value={assetForm.assetNumber}
                      onChange={(e) => setAssetForm({ ...assetForm, assetNumber: e.target.value })}
                      placeholder="e.g. Serial / Asset Tag Number"
                      className="theme-input w-full"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Asset Type *
                    </label>
                    <input
                      type="text"
                      required
                      list="admin-asset-type-suggestions"
                      value={assetForm.assetType}
                      onChange={(e) => setAssetForm({ ...assetForm, assetType: e.target.value })}
                      placeholder="e.g. Laptop, Mobile Phone, Monitor"
                      className="theme-input w-full"
                    />
                    <datalist id="admin-asset-type-suggestions">
                      <option value="Laptop" />
                      <option value="Mobile Phone" />
                      <option value="Monitor" />
                      <option value="Keyboard" />
                      <option value="Mouse" />
                      <option value="Headset" />
                      <option value="SIM Card" />
                    </datalist>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => { setShowAssetModal(false); setEditingAsset(null); }}
                      className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={assetSubmitting}
                      className="px-4 py-2 rounded-xl bg-brand-600 text-white font-bold hover:bg-brand-500 disabled:opacity-50"
                    >
                      {assetSubmitting ? 'Saving...' : editingAsset ? 'Save Changes' : 'Assign Asset'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SET / REVISE CTC MODAL */}
      {showCtcModal && (
        <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6 max-w-md w-full shadow-soft space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-base font-bold text-slate-900 dark:text-white">
                {annualCtc > 0 ? `Revise CTC for ${emp.name}` : `Add CTC for ${emp.name}`}
              </h4>
              <Tooltip label="Close" side="left">
                <button aria-label="Close"
                  type="button"
                  onClick={() => setShowCtcModal(false)}
                  className="p-1 rounded-lg text-slate-400 hover:text-white"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </Tooltip>
            </div>

            <form onSubmit={handleCtcSubmit} className="space-y-3.5 text-xs">
              {annualCtc > 0 && (
                <p className="text-slate-500 dark:text-slate-400">
                  Latest CTC: <span className="font-semibold text-slate-700 dark:text-slate-300">{inr(annualCtc)}</span>{' '}
                  ({inr(annualCtc / 12)}/month), effective {monthLabel(emp?.salary?.effectiveFrom)}.
                  {ctcForm.correction ? ' It will be replaced.' : ' It will be kept in salary history.'}
                </p>
              )}

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Annual CTC (₹) *
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  autoFocus
                  value={ctcForm.annualCtc}
                  onChange={(e) => setCtcForm({ ...ctcForm, annualCtc: e.target.value })}
                  placeholder="e.g. 1200000"
                  className="theme-input w-full"
                />
                {Number(ctcForm.annualCtc) > 0 && (
                  <div className="mt-2 p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/25 flex items-center gap-2.5 flex-wrap">
                    <span className="text-[11px] text-slate-600 dark:text-slate-400">
                      {inr(ctcForm.annualCtc)} ÷ 12 =
                    </span>
                    <span className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                      {inr(Number(ctcForm.annualCtc) / 12)}
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">per month</span>
                  </div>
                )}
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Note
                </label>
                <input
                  type="text"
                  value={ctcForm.note}
                  onChange={(e) => setCtcForm({ ...ctcForm, note: e.target.value })}
                  placeholder="e.g. Annual appraisal 2026"
                  className="theme-input w-full"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Effective from (month) *
                </label>
                <input
                  type="month"
                  required
                  value={ctcForm.effectiveMonth}
                  onChange={(e) => setCtcForm({ ...ctcForm, effectiveMonth: e.target.value })}
                  className="theme-input w-full"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  Payroll uses this CTC from the 1st of this month. Earlier months keep the previous CTC,
                  even if their payroll is run after today.
                </p>
              </div>

              {annualCtc > 0 && (
                <label className="flex items-start gap-2 p-3 rounded-xl bg-amber-500/5 border border-amber-500/25 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ctcForm.correction}
                    onChange={(e) => setCtcForm({ ...ctcForm, correction: e.target.checked })}
                    className="mt-0.5"
                  />
                  <span className="text-[11px] text-slate-600 dark:text-slate-400">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Correct the latest entry instead of adding a revision.
                    </span>{' '}
                    Use this if the latest CTC was entered with the wrong amount or month.
                  </span>
                </label>
              )}

              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Payslips already generated are not changed.
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCtcModal(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={ctcSubmitting}
                  className="px-4 py-2 rounded-xl bg-brand-600 text-white font-bold hover:bg-brand-500 disabled:opacity-50"
                >
                  {ctcSubmitting ? 'Saving...' : 'Save CTC'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default EmployeeContextView;
