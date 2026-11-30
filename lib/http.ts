// JSON responses for the API routes. Success: { data }. Errors: { error: { code, message, details? } }.
export type FieldProblem = { field: string; message: string };

export function json(body: unknown, status = 200): Response {
  return Response.json(body, { status, headers: { "cache-control": "no-store" } });
}

export function apiError(status: number, code: string, message: string, details?: FieldProblem[]): Response {
  return json({ error: { code, message, ...(details ? { details } : {}) } }, status);
}

// Runs a handler and turns anything unexpected into a plain 500. The server log gets the error's code and
// message only: a database error's "details" can hold the whole row, address and agent name included.
export async function guarded(name: string, handler: () => Promise<Response>): Promise<Response> {
  try {
    return await handler();
  } catch (err) {
    const e = (err ?? {}) as { code?: unknown; message?: unknown };
    console.error(`${name} failed`, String(e.code ?? "no code"), String(e.message ?? err));
    return apiError(500, "internal_error", "Something went wrong on our side. Please try again.");
  }
}
