import mongoose, { Schema, Document, Model } from "mongoose";

export interface IBudgetTarget {
  /** yyyy-MM: the first month this applies to */
  from: string;
  /** Cents; null = no target from this month on */
  cents: number | null;
}

export interface IBudget extends Document {
  ownerId?: string;
  category: string;
  targets: IBudgetTarget[];
  createdAt: Date;
  updatedAt: Date;
}

const BudgetSchema = new Schema<IBudget>(
  {
    ownerId: { type: String, required: true },
    category: { type: String, required: true, trim: true, lowercase: true },
    targets: [
      {
        _id: false,
        from: { type: String, required: true },
        cents: { type: Number, default: null },
      },
    ],
  },
  { timestamps: true }
);

BudgetSchema.index({ ownerId: 1, category: 1 }, { unique: true });

const Budget: Model<IBudget> = mongoose.models.Budget || mongoose.model<IBudget>("Budget", BudgetSchema);

export default Budget;
