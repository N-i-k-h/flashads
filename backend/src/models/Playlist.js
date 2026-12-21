import mongoose from 'mongoose';

const playlistItemSchema = new mongoose.Schema(
  {
    contentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Content',
      required: true,
    },
    order: {
      type: Number,
      required: true,
      min: 1,
    },
    duration: {
      type: Number,
      default: null,
      min: 1,
      max: 3600,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: true }
);

const playlistSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Playlist name is required'],
      trim: true,
      maxlength: 140,
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: 500,
    },
    items: {
      type: [playlistItemSchema],
      default: [],
    },
    assignedScreens: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'Screen',
      },
    ],
    isDefault: {
      type: Boolean,
      default: false,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Admin',
      default: null,
      index: true,
    },
  },
  {
    timestamps: true,
    strict: true,
    optimisticConcurrency: true,
  }
);

playlistSchema.index({ assignedScreens: 1 });
playlistSchema.index({ 'items.contentId': 1 });
playlistSchema.index({ createdBy: 1, updatedAt: -1 });

export const Playlist = mongoose.model('Playlist', playlistSchema);
