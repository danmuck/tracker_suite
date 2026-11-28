import mongoose, { Schema, Document, Model } from "mongoose";

export interface IAuthThrottle extends Document {
  key: string;
  count: number;
  windowStart: Date;
  blockedUntil?: Date;
  expiresAt: Date;
}

const AuthThrottleSchema = new Schema<IAuthThrottle>(
  {
    key: { type: String, required: true, unique: true },
    count: { type: Number, default: 0 },
    windowStart: { type: Date, required: true },
    blockedUntil: { type: Date },
    expiresAt: { type: Date, required: true, index: { expireAfterSeconds: 0 } },
  }
);



// Delete cached model in development to pick up schema changes on hot reload
if (process.env.NODE_ENV !== "production" && mongoose.models.AuthThrottle) {
  delete mongoose.models.AuthThrottle;
}

const AuthThrottle: Model<IAuthThrottle> =
  mongoose.models.AuthThrottle || mongoose.model<IAuthThrottle>("AuthThrottle", AuthThrottleSchema);

export default AuthThrottle;
