import mongoose from 'mongoose';

const operatingHoursSchema = new mongoose.Schema(
  {
    start: { type: String, default: '07:00' },
    end: { type: String, default: '22:00' },
    days: {
      type: [String],
      default: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    },
  },
  { _id: false }
);

const screenSchema = new mongoose.Schema(
  {
    screenName: {
      type: String,
      required: [true, 'Screen name is required'],
      trim: true,
      maxlength: 120,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 500,
    },
    pairingCodeHash: {
      type: String,
      default: null,
      select: false,
    },
    pairingCodeExpiresAt: {
      type: Date,
      default: null,
    },
    pairingCodeUsed: {
      type: Boolean,
      default: false,
    },
    pairingAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    pairingStatus: {
      type: String,
      enum: ['pending', 'verified', 'revoked'],
      default: 'pending',
      index: true,
    },
    deviceTokenHash: {
      type: String,
      default: null,
      select: false,
    },
    previousDeviceTokenHash: {
      type: String,
      default: null,
      select: false,
      index: true,
    },
    pendingRotationKeyHash: {
      type: String,
      default: null,
      select: false,
    },
    previousTokenGraceUntil: {
      type: Date,
      default: null,
    },
    deviceId: {
      type: String,
      default: null,
      trim: true,
      maxlength: 120,
    },
    deviceStatus: {
      type: String,
      enum: ['online', 'offline'],
      default: 'offline',
      index: true,
    },
    lastSeen: {
      type: Date,
      default: null,
    },
    lastAuthenticatedAt: {
      type: Date,
      default: null,
    },
    pairingDate: {
      type: Date,
      default: null,
    },
    orientation: {
      type: String,
      enum: ['landscape', 'portrait'],
      default: 'landscape',
    },
    resolution: {
      type: String,
      default: '1920 x 1080',
    },
    defaultImageDuration: {
      type: Number,
      default: 10,
      min: 1,
      max: 300,
    },
    assignedPlaylist: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Playlist',
      default: null,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
      index: true,
    },
    registrationDate: {
      type: Date,
      default: Date.now,
    },
    operatingHours: {
      type: operatingHoursSchema,
      default: () => ({
        start: '07:00',
        end: '22:00',
        days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
      }),
    },
  },
  {
    timestamps: true,
    strict: true,
  }
);

screenSchema.index({ screenName: 'text', description: 'text' });
screenSchema.index({ lastSeen: -1 });
screenSchema.index({ createdBy: 1, createdAt: -1 });
screenSchema.index({ deviceId: 1 });
screenSchema.index(
  { pairingCodeHash: 1 },
  { unique: true, partialFilterExpression: { pairingCodeHash: { $type: 'string' } } }
);
screenSchema.index(
  { deviceTokenHash: 1 },
  { unique: true, partialFilterExpression: { deviceTokenHash: { $type: 'string' } } }
);

export const Screen = mongoose.model('Screen', screenSchema);
