"use client";

import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useEffect, type ReactNode } from "react";
import type { IntegrationStatus, IncidentStatus } from "@/lib/demo-data";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow ? <div className="eyebrow">{eyebrow}</div> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="page-heading-actions">{actions}</div> : null}
    </div>
  );
}

export function Notice({
  children,
  variant = "info",
  title,
}: {
  children: ReactNode;
  variant?: "info" | "warning" | "success" | "error";
  title?: string;
}) {
  const Icon = variant === "success" ? CheckCircle2 : variant === "error" ? AlertCircle : Info;
  return (
    <div className={`notice notice-${variant}`} role={variant === "error" ? "alert" : "status"}>
      <Icon aria-hidden="true" size={17} />
      <div>
        {title ? <strong>{title}</strong> : null}
        <div>{children}</div>
      </div>
    </div>
  );
}

export function StatusBadge({
  status,
}: {
  status: IntegrationStatus | "Healthy" | "Degraded" | "Failing" | "Disabled";
}) {
  const className =
    status === "Healthy"
      ? "status-healthy"
      : status === "Degraded"
        ? "status-degraded"
        : status === "Failing"
          ? "status-failing"
          : status === "Disabled"
            ? "status-disabled"
            : "status-pending";
  return (
    <span className={`status-badge ${className}`}>
      <span className="status-dot" />
      {status}
    </span>
  );
}

export function IncidentStatusBadge({
  status,
}: {
  status: IncidentStatus | "Open" | "Acknowledged" | "Investigating";
}) {
  const className = `incident-status-${status.toLowerCase()}`;
  return <span className={`incident-status ${className}`}>{status}</span>;
}

export function SeverityBadge({ severity }: { severity: "Critical" | "High" | "Medium" | "Low" }) {
  return <span className={`severity-badge severity-${severity.toLowerCase()}`}>{severity}</span>;
}

export function EmptyState({
  title,
  description,
  action,
  icon,
}: {
  title: string;
  description: string;
  action?: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <div className="empty-state" role="status">
      {icon}
      <strong>{title}</strong>
      <span>{description}</span>
      {action}
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  destructive = false,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  destructive?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel();
      }}
    >
      <section
        aria-labelledby="confirm-title"
        aria-modal="true"
        className="confirm-dialog"
        role="dialog"
      >
        <button aria-label="Close dialog" className="icon-button dialog-close" onClick={onCancel}>
          <X size={18} />
        </button>
        <h2 id="confirm-title">{title}</h2>
        <p>{description}</p>
        <div className="dialog-actions">
          <button className="button button-secondary" onClick={onCancel} type="button">
            Cancel
          </button>
          <button
            className={`button ${destructive ? "button-danger" : "button-primary"}`}
            onClick={onConfirm}
            type="button"
          >
            {confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

export function Pagination({
  page,
  pageCount,
  onPageChange,
}: {
  page: number;
  pageCount: number;
  onPageChange: (page: number) => void;
}) {
  if (pageCount <= 1) return null;

  return (
    <nav aria-label="Pagination" className="pagination">
      <button
        className="button button-secondary"
        disabled={page <= 1}
        onClick={() => onPageChange(page - 1)}
        type="button"
      >
        Previous
      </button>
      <span>
        Page <strong>{page}</strong> of <strong>{pageCount}</strong>
      </span>
      <button
        className="button button-secondary"
        disabled={page >= pageCount}
        onClick={() => onPageChange(page + 1)}
        type="button"
      >
        Next
      </button>
    </nav>
  );
}

export function FieldError({ children }: { children?: ReactNode }) {
  if (!children) return null;
  return (
    <span className="field-error" role="alert">
      {children}
    </span>
  );
}
