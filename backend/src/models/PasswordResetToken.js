import mongoose from 'mongoose';

const passwordResetTokenSchema = new mongoose.Schema(
  {
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      required: true,
      index: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      expires: 0,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    requestedByIp: {
      type: String,
      default: '',
      maxlength: 64,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    strict: true,
  }
);

passwordResetTokenSchema.index({ adminId: 1, usedAt: 1 });

export const PasswordResetToken = mongoose.model('PasswordResetToken', passwordResetTokenSchema);
