import mongoose from 'mongoose';

/**
 * Returns true strictly when MongoDB rejects multi-document transactions because
 * the server is a standalone instance (error code 20 / IllegalOperation).
 */
export function isUnsupportedTransactionError(err) {
  return (
    err?.code === 20 ||
    err?.codeName === 'IllegalOperation' ||
    /Transaction numbers are only allowed on a replica set member or mongos/i.test(
      err?.message || ''
    )
  );
}

/**
 * Executes `work(session)` inside a MongoDB transaction when supported,
 * falling back cleanly to `work(null)` only on standalone instances.
 */
export async function runWithTransactionFallback(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (txErr) {
    if (isUnsupportedTransactionError(txErr)) {
      return await work(null);
    }
    throw txErr;
  } finally {
    await session.endSession();
  }
}
