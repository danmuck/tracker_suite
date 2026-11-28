import mongoose, { Schema, Document, Model } from "mongoose";

export interface IAuthToken extends Document {
  kind: "invite" | "reset";
  /** SHA-256 hex of the emailed token; the token itself is never stored. */
  tokenHash: string;
  email?: string;
  name?: string;
  userId?: string;
  createdBy: string;
  expiresAt: Date;
  usedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const AuthTokenSchema = new Schema<IAuthToken>(
  {
    kind: { type: String, enum: ["invite", "reset"], required: true },
    tokenHash: { type: String, required: true, unique: true },
    email: { type: String, lowercase: true, trim: true },
    name: { type: String, trim: true },
    userId: { type: String },
    createdBy: { type: String, required: true },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
    usedAt: { type: Date },
  }, { timestamps: true }
);



// Delete cached model in development to pick up schema changes on hot reload
if (process.env.NODE_ENV !== "production" && mongoose.models.AuthToken) {
  delete mongoose.models.AuthToken;
}

const AuthToken: Model<IAuthToken> =
  mongoose.models.AuthToken || mongoose.model<IAuthToken>("AuthToken", AuthTokenSchema);

export default AuthToken;
