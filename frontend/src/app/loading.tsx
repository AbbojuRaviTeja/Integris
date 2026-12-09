export default function Loading() {
  return (
    <div aria-label="Loading page" className="page-stack" role="status">
      <div className="skeleton skeleton-heading" />
      <div className="skeleton skeleton-description" />
      <div className="skeleton-grid">
        {Array.from({ length: 4 }, (_, index) => (
          <div className="skeleton skeleton-card" key={index} />
        ))}
      </div>
      <div className="skeleton skeleton-table" />
    </div>
  );
}
