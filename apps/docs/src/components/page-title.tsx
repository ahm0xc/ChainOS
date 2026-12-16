export function PageTitle({ title, description }: { title: string; description?: string }) {
  return (
    <div className="page-title">
      <h1 id="_top">{title}</h1>
      {description ? <p className="lead">{description}</p> : null}
    </div>
  );
}
