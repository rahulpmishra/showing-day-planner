// Loading, error and stale-data states. Plain words, and always a way forward.
import { ago } from "@/lib/format";

export function LoadingWeek() {
  return (
    <div className="loading" aria-busy="true" aria-live="polite">
      <p>Loading this week&rsquo;s weather&hellip;</p>
      <div className="skeleton sign-skeleton" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="skeleton row-skeleton" />
      ))}
    </div>
  );
}

export function ErrorState({ title = "No forecast to show", message, onRetry }: { title?: string; message: string; onRetry: () => void }) {
  return (
    <div className="problem" role="alert">
      <h2>{title}</h2>
      <p>{message}</p>
      <button type="button" className="button" onClick={onRetry}>
        Try again
      </button>
    </div>
  );
}

// Shown when the forecast is an older saved copy because the weather service didn't answer.
export function StaleNotice({ fetchedAt }: { fetchedAt: string }) {
  return (
    <p className="notice" role="status">
      The weather service isn&rsquo;t answering right now, so this is the forecast saved {ago(fetchedAt)}. Ratings may
      change when it&rsquo;s back.
    </p>
  );
}
