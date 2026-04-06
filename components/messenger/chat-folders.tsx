"use client";

import { cn } from "@/lib/utils";

interface ChatFoldersProps {
  activeFolder: string;
  onFolderChange: (folder: string) => void;
  folders?: Array<{ key: string; label: string; count?: number }>;
  className?: string;
}

const DEFAULT_FOLDERS = [
  { key: "all", label: "Все" },
  { key: "personal", label: "Личные" },
  { key: "groups", label: "Группы" },
];

export function ChatFolders({
  activeFolder,
  onFolderChange,
  folders = DEFAULT_FOLDERS,
  className,
}: ChatFoldersProps) {
  return (
    <div className={cn("flex items-center gap-1 px-3 py-2 border-b border-border", className)}>
      {folders.map((folder) => (
        <button
          key={folder.key}
          onClick={() => onFolderChange(folder.key)}
          className={cn(
            "relative px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-200 min-h-[32px]",
            activeFolder === folder.key
              ? "bg-primary/10 text-primary"
              : "text-muted-foreground hover:text-foreground hover:bg-muted"
          )}
          aria-label={`Показать: ${folder.label}`}
          aria-pressed={activeFolder === folder.key}
        >
          {folder.label}
          {folder.count !== undefined && folder.count > 0 && (
            <span className="ml-1 inline-flex items-center justify-center h-4 min-w-[16px] px-1 text-[10px] font-semibold rounded-full bg-primary/20 text-primary">
              {folder.count > 99 ? "99+" : folder.count}
            </span>
          )}
          {/* Active indicator line */}
          {activeFolder === folder.key && (
            <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-4 h-0.5 bg-primary rounded-full" />
          )}
        </button>
      ))}
    </div>
  );
}
