export type BackendReadResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: { statusCode: number; message: string } };

/** Errors are reconstructed on the caller side, not serialized as RSC failures. */
export function unwrapBackendRead<T>(result: BackendReadResult<T>): T {
  if (result.ok) return result.data;
  const error = new Error(result.error.message);
  error.name = "BackendReadError";
  throw Object.assign(error, { statusCode: result.error.statusCode });
}
