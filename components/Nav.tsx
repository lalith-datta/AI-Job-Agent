"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "motion/react";
import { Sparkles } from "lucide-react";
import { NavSearch } from "./NavSearch";

export function Nav() {
  const pathname = usePathname();
  const isActive = (href: string) =>
    pathname === href || pathname?.startsWith(href + "/");

  const link = (href: string, label: string) => (
    <Link
      href={href}
      className={`relative pb-3 -mb-px text-sm ${
        isActive(href)
          ? "text-slate-900 font-medium"
          : "text-slate-500 hover:text-slate-900"
      }`}
    >
      {label}
      {isActive(href) && (
        <motion.span
          layoutId="nav-tab-underline"
          className="absolute left-0 right-0 -bottom-px h-0.5 bg-violet-600 rounded"
          transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        />
      )}
    </Link>
  );

  return (
    <nav
      role="navigation"
      aria-label="Primary"
      className="sticky top-0 z-30 border-b border-slate-200 bg-white"
    >
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center gap-4 sm:gap-6">
        <Link href="/jobs" className="flex items-center gap-2 shrink-0">
          <span
            className="inline-flex w-8 h-8 rounded-lg bg-violet-600 text-white items-center justify-center"
            aria-hidden
          >
            <Sparkles className="w-4 h-4" />
          </span>
          <span className="hidden sm:inline font-semibold tracking-tight text-slate-900">
            AI Job Agent
          </span>
        </Link>

        <div className="flex items-center gap-4 sm:gap-6 pt-3">
          {link("/jobs", "Jobs")}
          {link("/candidates", "Candidates")}
        </div>

        <div className="flex-1 hidden md:flex items-center justify-center max-w-xl mx-auto">
          <NavSearch />
        </div>

        <div className="ml-auto flex items-center gap-2">
          <Link
            href="/jobs/new"
            className="hidden sm:inline-flex items-center gap-1.5 rounded-md bg-violet-600 hover:bg-violet-700 px-3 py-2 text-sm font-medium text-white cursor-pointer transition-colors shadow-sm"
          >
            + New Job
          </Link>
        </div>
      </div>
    </nav>
  );
}
