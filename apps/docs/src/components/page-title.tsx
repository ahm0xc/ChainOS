import { PageActions } from "./page-actions.tsx";

export function PageTitle({
  title,
  description,
  group,
  path,
}: {
  title: string;
  description?: string;
  group?: string;
  path: string;
}) {
  return (
    <div className="page-title">
      {group ? <p className="page-group">{group}</p> : null}
      <div className="page-heading">
        <h1 id="_top">{title}</h1>
        <PageActions path={path} />
      </div>
      {description ? <p className="lead">{description}</p> : null}
    </div>
  );
}
