import mongoose, { Schema, Document, Model } from "mongoose";

/** Every active account's balance on one day the app was used */
export interface ISnapshot extends Document {
  ownerId?: string;
  /** yyyy-MM-dd, the local day */
  date: string;
  /** accountId -> cents */
  balances: Record<string, number>;
  createdAt: Date;
  updatedAt: Date;
}

const SnapshotSchema = new Schema<ISnapshot>(
  {
    ownerId: { type: String, required: true },
    date: { type: String, required: true },
    // Keys are account ids, so the shape is not fixed; always written whole
    balances: { type: Schema.Types.Mixed, required: true, default: {} },
  },
  { timestamps: true, minimize: false }
);

SnapshotSchema.index({ ownerId: 1, date: 1 }, { unique: true });

const Snapshot: Model<ISnapshot> = mongoose.models.Snapshot || mongoose.model<ISnapshot>("Snapshot", SnapshotSchema);

export default Snapshot;
