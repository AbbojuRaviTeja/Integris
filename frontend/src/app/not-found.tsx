import Link from "next/link";

export default function NotFound() {
  return (
    <main className="public-page not-found-page">
      <span className="hero-eyebrow">404 · Page not found</span>
      <h1>We could not find that page</h1>
      <p className="public-page-intro">The route may have changed, or the requested item may not exist in this workspace.</p>
      <div className="hero-actions">
        <Link className="button button-primary" href="/dashboard">Go to dashboard</Link>
        <Link className="button button-secondary" href="/">Go to home</Link>
      </div>
    </main>
  );
}
