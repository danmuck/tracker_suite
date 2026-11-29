import mongoose, { Schema, Document, Model } from "mongoose";

export interface IAuthSession extends Document {
  /** SHA-256 hex of the session token; the token itself is never stored. */
  tokenHash: string;
  userId: string;
  lastUsedAt: Date;
  /** When the user last proved their password; gates sensitive actions. */
  reauthAt?: Date;
  expiresAt: Date;
  userAgent?: string;
  address?: string;
  createdAt: Date;
  updatedAt: Date;
}

const AuthSessionSchema = new Schema<IAuthSession>(
  {
    tokenHash: { type: String, required: true, unique: true },
    userId: { type: String, required: true, index: true },
    lastUsedAt: { type: Date, required: true },
    reauthAt: { type: Date },
    // The database removes a session once its hard limit has passed.
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
    userAgent: { type: String, maxlength: 300 },
    address: { type: String },
  }, { timestamps: true }
);



// Delete cached model in development to pick up schema changes on hot reload
if (process.env.NODE_ENV !== "production" && mongoose.models.AuthSession) {
  delete mongoose.models.AuthSession;
}

const AuthSession: Model<IAuthSession> =
  mongoose.models.AuthSession || mongoose.model<IAuthSession>("AuthSession", AuthSessionSchema);

export default AuthSession;
