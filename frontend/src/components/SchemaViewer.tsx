"use client";

import { useEffect, useState } from "react";
import { SchemaTable } from "@/lib/types";

interface Props {
  tables: SchemaTable[];
}

export default function SchemaViewer({ tables }: Props) {
  const [expanded, setExpanded] = useState<Set<string>>(() =>
    tables.length <= 5 ? new Set(tables.map((t) => t.name)) : new Set()
  );

  useEffect(() => {
    if (tables.length <= 5) {
      setExpanded(new Set(tables.map((t) => t.name)));
    }
  }, [tables]);

  if (!tables.length) return null;

  const toggle = (name: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  };

  return (
    <div className="space-y-1">
      <p className="text-xs text-muted font-medium mb-2">
        Tables ({tables.length})
      </p>
      {tables.map((table) => {
        const isOpen = expanded.has(table.name);
        return (
          <div key={table.name} className="rounded-lg border border-transparent hover:border-border/60 transition-colors">
            <button
              type="button"
              onClick={() => toggle(table.name)}
              aria-expanded={isOpen}
              className="w-full flex items-center gap-2 px-2 py-1.5 rounded-md text-sm text-left hover:bg-[#efe9df]/70 transition-colors duration-150"
            >
              <svg
                className={`w-3 h-3 text-muted shrink-0 transition-transform duration-150 ${
                  isOpen ? "rotate-90" : ""
                }`}
                fill="currentColor"
                viewBox="0 0 20 20"
                aria-hidden="true"
              >
                <path
                  fillRule="evenodd"
                  d="M7.21 14.77a.75.75 0 01.02-1.06L11.168 10 7.23 6.29a.75.75 0 111.04-1.08l4.5 4.25a.75.75 0 010 1.08l-4.5 4.25a.75.75 0 01-1.06-.02z"
                  clipRule="evenodd"
                />
              </svg>
              <span className="font-mono text-xs text-foreground truncate">{table.name}</span>
              <span className="ml-auto font-mono text-[11px] tabular-nums text-muted">
                {table.columns.length}
              </span>
            </button>
            {isOpen && (
              <div className="ml-5 pl-2 border-l border-border mb-1.5 space-y-0.5">
                {table.columns.map((col) => (
                  <div
                    key={col.name}
                    className="flex items-center justify-between px-2 py-0.5 text-xs"
                  >
                    <span className="font-mono text-foreground truncate">{col.name}</span>
                    <span className="font-mono text-[11px] text-muted shrink-0 ml-2">
                      {col.data_type}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
