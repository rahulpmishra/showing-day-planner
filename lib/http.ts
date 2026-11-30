// JSON responses for the API routes. Success: { data }. Errors: { error: { code, message, details? } }.
export type FieldProblem = { field: string; message: string };

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export function apiError(status: number, code: string, message: string, details?: FieldProblem[]): Response {
  return json({ error: { code, message, ...(details ? { details } : {}) } }, status);
}

// Runs a handler and turns anything unexpected into a plain 500 (details go to the server log only).
export async function guarded(name: string, handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (err) {
    console.error(`${name} failed`, err);
    return apiError(500, "internal_error", "Something went wrong on our side. Please try again.");
  }
}
