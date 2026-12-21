import mongoose from 'mongoose';

const activityLogSchema = new mongoose.Schema(
  {
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
      index: true,
    },
    actorName: {
      type: String,
      trim: true,
      default: 'System',
      maxlength: 120,
    },
    action: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
      index: true,
    },
    entityType: {
      type: String,
      enum: ['screen', 'playlist', 'content', 'auth'],
      required: true,
    },
    entityId: {
      type: String,
      default: null,
      maxlength: 64,
    },
    entityName: {
      type: String,
      trim: true,
      default: '',
      maxlength: 200,
    },
    details: {
      type: String,
      trim: true,
      default: '',
      maxlength: 400,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    strict: true,
  }
);

activityLogSchema.index({ createdAt: -1 });
activityLogSchema.index({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 60 * 60 });
activityLogSchema.index({ actorId: 1, createdAt: -1 });
activityLogSchema.index({ entityId: 1, createdAt: -1 });

export const ActivityLog = mongoose.model('ActivityLog', activityLogSchema);
