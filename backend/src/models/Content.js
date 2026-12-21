import mongoose from 'mongoose';

const contentSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    originalFileName: {
      type: String,
      required: true,
      trim: true,
    },
    fileName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 200,
    },
    fileType: {
      type: String,
      enum: ['image', 'video'],
      required: true,
      index: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    fileSize: {
      type: Number,
      required: true,
      min: 1,
    },
    storageKey: {
      type: String,
      required: true,
      unique: true,
    },
    fileUrl: {
      type: String,
      default: '',
    },
    thumbnailUrl: {
      type: String,
      default: '',
    },
    duration: {
      type: Number,
      default: null,
      min: 1,
      max: 3600,
    },
    durationExact: {
      type: Number,
      default: null,
      min: 0.01,
      max: 3600,
    },
    durationDetected: {
      type: Boolean,
      default: false,
    },
    orientation: {
      type: String,
      enum: ['landscape', 'portrait'],
      default: 'landscape',
    },
    resolution: {
      type: String,
      default: '',
      maxlength: 64,
    },
    deletionStatus: {
      type: String,
      enum: ['active', 'pending_storage_delete'],
      default: 'active',
      index: true,
    },
    storageDeleteAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    storageDeleteError: {
      type: String,
      default: '',
      maxlength: 200,
    },
    storageDeletePendingAt: {
      type: Date,
      default: null,
    },
    uploadedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      required: true,
      index: true,
    },
  },
  {
    timestamps: true,
    strict: true,
  }
);

contentSchema.index({ fileName: 'text', title: 'text' });
contentSchema.index({ createdAt: -1 });
contentSchema.index({ uploadedBy: 1, deletionStatus: 1, createdAt: -1 });
contentSchema.index({ uploadedBy: 1, fileType: 1, deletionStatus: 1, createdAt: -1 });
contentSchema.index({ deletionStatus: 1, storageDeletePendingAt: 1 });

export const Content = mongoose.model('Content', contentSchema);
