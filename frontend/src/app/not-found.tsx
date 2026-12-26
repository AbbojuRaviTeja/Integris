import Link from "next/link";

export default function NotFound() {
  return (
    <main className="public-page">
      <h1>We could not find that page</h1>
      <p className="public-page-intro">It may have moved or been deleted.</p>
      <div className="landing-actions">
        <Link className="button button-primary" href="/dashboard">Go to overview</Link>
        <Link className="button button-secondary" href="/">Go to home</Link>
      </div>
    </main>
  );
}
