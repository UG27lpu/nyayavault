import type { ReactNode } from 'react';

/** Shared editorial heading for secondary workspaces; behavior stays in each page. */
export function WorkspaceHeading({ section, title, description, actions }: {
  section: string; title: string; description: string; actions?: ReactNode;
}) {
  return (
    <header className="page-heading secondary-heading">
      <div>
        <div className="page-kicker">{section}</div>
        <h1>{title}</h1>
        <p className="page-description">{description}</p>
      </div>
      {actions && <div className="secondary-actions">{actions}</div>}
    </header>
  );
}
