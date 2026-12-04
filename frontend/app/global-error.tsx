"use client";

export default function GlobalError({ error, unstable_retry }: {
  error: Error & { digest?: string };
  unstable_retry: () => void;
}) {
  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f7f7f5", color: "#222" }}>
        <main role="alert" style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, boxSizing: "border-box" }}>
          <div style={{ maxWidth: 420, textAlign: "center" }}>
            <h1 style={{ fontSize: 24 }}>This page is temporarily unavailable</h1>
            <p>Please try again.</p>
            {error.digest && <p style={{ fontSize: 12, color: "#666" }}>Reference: {error.digest}</p>}
            <button type="button" onClick={unstable_retry} style={{ background: "#222", color: "#fff", border: 0, borderRadius: 8, padding: "12px 20px", cursor: "pointer" }}>Try again</button>
          </div>
        </main>
      </body>
    </html>
  );
}
