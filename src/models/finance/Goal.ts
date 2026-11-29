import mongoose, { Schema, Document, Model } from "mongoose";

export interface IGoal extends Document {
  ownerId?: string;
  name: string;
  accountId: string;
  kind: "save" | "payoff";
  /** Cents. save: the balance to reach; payoff: 0 */
  targetCents: number;
  /** The account balance when the goal was created */
  startCents: number;
  /** yyyy-MM-dd */
  startDate: string;
  /** yyyy-MM-dd or null */
  targetDate: string | null;
  createdAt: Date;
  updatedAt: Date;
}

const GoalSchema = new Schema<IGoal>(
  {
    ownerId: { type: String, required: true },
    name: { type: String, required: true, trim: true },
    accountId: { type: String, required: true },
    kind: { type: String, required: true, enum: ["save", "payoff"] },
    targetCents: { type: Number, required: true },
    startCents: { type: Number, required: true },
    startDate: { type: String, required: true },
    targetDate: { type: String, default: null },
  },
  { timestamps: true }
);

GoalSchema.index({ ownerId: 1, accountId: 1 }, { unique: true });

const Goal: Model<IGoal> = mongoose.models.Goal || mongoose.model<IGoal>("Goal", GoalSchema);

export default Goal;
