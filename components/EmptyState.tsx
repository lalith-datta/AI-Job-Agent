import Link from "next/link";
import type { LucideIcon } from "lucide-react";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  description?: string;
  action?: { label: string; onClick?: () => void; href?: string };
}) {
  const ActionEl =
    action &&
    (action.href ? (
      <Link
        href={action.href}
        className="inline-flex items-center gap-1.5 mt-4 rounded-md bg-violet-600 hover:bg-violet-700 px-3 py-2 text-sm font-medium text-white cursor-pointer transition-colors"
      >
        {action.label}
      </Link>
    ) : (
      <button
        onClick={action.onClick}
        className="inline-flex items-center gap-1.5 mt-4 rounded-md bg-violet-600 hover:bg-violet-700 px-3 py-2 text-sm font-medium text-white cursor-pointer transition-colors"
      >
        {action.label}
      </button>
    ));

  return (
    <div className="rounded-xl border border-dashed border-slate-200 py-14 px-6 text-center fade-in">
      {Icon && (
        <div className="w-12 h-12 mx-auto rounded-full bg-slate-100 flex items-center justify-center text-slate-400 mb-3">
          <Icon className="w-5 h-5" />
        </div>
      )}
      <div className="text-slate-900 font-medium">{title}</div>
      {description && (
        <div className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
          {description}
        </div>
      )}
      {ActionEl}
    </div>
  );
}
