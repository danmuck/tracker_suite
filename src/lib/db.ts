import mongoose from "mongoose";

interface MongooseCache {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
}

declare global {
  var mongoose: MongooseCache | undefined;
}

const cached: MongooseCache = global.mongoose ?? { conn: null, promise: null };

if (!global.mongoose) {
  global.mongoose = cached;
}

// Nothing is seeded here: each owner's Cash account is created by ensureCashAccount (withCash in
// src/lib/finance/api/) on that owner's first Finance request.
export async function connectDB() {
  if (process.env.NEXT_PUBLIC_DEMO === "1") {
    throw new Error("The demo does not use a server database");
  }
  if (cached.conn) return cached.conn;

  const MONGODB_URI = process.env.MONGODB_URI;
  if (!MONGODB_URI) {
    throw new Error("Please define the MONGODB_URI environment variable in .env.local");
  }

  if (!cached.promise) {
    cached.promise = mongoose
      .connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 })
      .then((m) => m);
  }

  try {
    cached.conn = await cached.promise;
  } catch (error) {
    // Drop the failed attempt so the next request connects again instead of replaying this error
    cached.promise = null;
    throw error;
  }

  return cached.conn;
}
