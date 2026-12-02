const mongoose = require('mongoose');

const departmentSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Department name is required'],
      unique: true,
      trim: true,
    },
    code: {
      type: String,
      trim: true,
      uppercase: true,
      default: '',
    },
    description: {
      type: String,
      trim: true,
      default: '',
    },
    headId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    // Leave credited to everyone in this department at the start of each month
    // (see utils/leavePolicy.js).
    leavePolicy: {
      // Earned leave per month. Null means "use the company default"
      // (OrgSettings.leavePolicy.earnedPerMonth).
      earnedPerMonth: { type: Number, default: null, min: 0, max: 31 },
      // What happens to unused earned leave:
      //   monthlyLapse - it lapses at month end.
      //   annualEncash - it accumulates through the calendar year and what is
      //                  left is paid out in December's payroll.
      //   monthlyEncash - nothing carries forward; what is left each month is
      //                  paid out in that month's payroll, from encashFrom on.
      mode: {
        type: String,
        enum: ['monthlyLapse', 'annualEncash', 'monthlyEncash'],
        default: 'monthlyLapse',
      },
      // First month (YYYY-MM) that monthlyEncash pays out. Earlier months lapse,
      // so running an old month's payroll never pays them.
      encashFrom: { type: String, default: null },
      // Casual/Sick leave per month, always lapsing at month end and never
      // encashed. Null or 0 means the department does not offer it.
      casualPerMonth: { type: Number, default: null, min: 0, max: 31 },
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Department', departmentSchema);
