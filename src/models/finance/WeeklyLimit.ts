import mongoose, { Schema, Document, Model } from "mongoose";

export interface IWeeklyLimitStep {
  /** yyyy-MM-dd, a Sunday: the first week this applies to */
  from: string;
  /** Cents per week; null when the step is a percent or ends the limit */
  cents: number | null;
  /** Share of weekly take-home pay; null when the step is an amount or ends the limit */
  percent: number | null;
}

export interface IWeeklyLimit extends Document {
  ownerId?: string;
  /** "_overall", or a category name in lowercase */
  scope: string;
  steps: IWeeklyLimitStep[];
  createdAt: Date;
  updatedAt: Date;
}

const WeeklyLimitSchema = new Schema<IWeeklyLimit>(
  {
    ownerId: { type: String, required: true },
    scope: { type: String, required: true, trim: true, lowercase: true },
    steps: [
      {
        _id: false,
        from: { type: String, required: true },
        cents: { type: Number, default: null },
        percent: { type: Number, default: null },
      },
    ],
  },
  { timestamps: true }
);

WeeklyLimitSchema.index({ ownerId: 1, scope: 1 }, { unique: true });

const WeeklyLimit: Model<IWeeklyLimit> =
  mongoose.models.WeeklyLimit || mongoose.model<IWeeklyLimit>("WeeklyLimit", WeeklyLimitSchema);

export default WeeklyLimit;
