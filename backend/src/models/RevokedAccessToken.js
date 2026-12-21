import mongoose from 'mongoose';

const revokedAccessTokenSchema = new mongoose.Schema(
  {
    jtiHash: {
      type: String,
      required: true,
      unique: true,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expires: 0 },
    },
  },
  {
    timestamps: true,
    strict: true,
  }
);

export const RevokedAccessToken = mongoose.model('RevokedAccessToken', revokedAccessTokenSchema);
