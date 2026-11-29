import mongoose, { Schema, Document, Model } from "mongoose";

export interface IAuthEvent extends Document {
  kind: string;
  userId?: string;
  email?: string;
  address?: string;
  userAgent?: string;
  at: Date;
}

const AuthEventSchema = new Schema<IAuthEvent>(
  {
    kind: { type: String, required: true },
    userId: { type: String, index: true },
    email: { type: String },
    address: { type: String },
    userAgent: { type: String, maxlength: 300 },
    // Events are kept six months, then the database removes them.
    at: { type: Date, required: true, index: { expireAfterSeconds: 15552000 } },
  }
);



// Delete cached model in development to pick up schema changes on hot reload
if (process.env.NODE_ENV !== "production" && mongoose.models.AuthEvent) {
  delete mongoose.models.AuthEvent;
}

const AuthEvent: Model<IAuthEvent> =
  mongoose.models.AuthEvent || mongoose.model<IAuthEvent>("AuthEvent", AuthEventSchema);

export default AuthEvent;
