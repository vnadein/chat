"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import {
  Reply,
  Pencil,
  Trash2,
  Pin,
  PinOff,
  Copy,
  Check,
  Forward,
  SmilePlus,
  UserX,
  Bookmark,
  Link,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useIsMobile, MOBILE_BREAKPOINT } from "@/hooks/use-mobile";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerFooter,
} from "@/components/ui/drawer";

export interface MessageActions {
  onReply?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onPin?: () => void;
  onCopy?: () => void;
  onCopyLink?: () => void;
  onForward?: () => void;
  onReaction?: () => void;
  onDeleteContact?: () => void;
  onSave?: () => void;
}

interface MessageContextMenuProps {
  message: {
    id: string;
    fromMe: boolean;
    type: "text" | "file" | "sticker" | "poll" | "location";
    content: string;
    isPinned?: boolean;
    isDeleted?: boolean;
  };
  actions: MessageActions;
  position: { x: number; y: number } | null;
  onClose: () => void;
}

type MenuItem = {
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  destructive?: boolean;
  hidden?: boolean;
};

function MenuItemsList({ items }: { items: MenuItem[] }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(() => {
    const copyItem = items.find((i) => i.label === "Copy");
    if (copyItem) {
      copyItem.onClick();
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [items]);

  return (
    <div className="flex flex-col gap-0.5" role="menu" aria-label="Message actions">
      {items.map((item, index) => {
        if (item.hidden) return null;
        const isCopy = item.label === "Copy";
        return (
          <button
            key={index}
            onClick={() => {
              if (isCopy) {
                handleCopy();
              } else {
                item.onClick();
              }
            }}
            className={cn(
              "w-full flex items-center gap-3 rounded-lg px-3 py-3 text-sm transition text-left min-h-[44px]",
              item.destructive
                ? "text-destructive hover:bg-destructive/10 dark:hover:bg-destructive/20"
                : "text-popover-foreground hover:bg-accent hover:text-accent-foreground"
            )}
            role="menuitem"
          >
            <span className={cn("shrink-0", item.destructive ? "text-destructive" : "text-muted-foreground")}>
              {item.icon}
            </span>
            <span className="flex-1">
              {isCopy && copied ? "Copied" : item.label}
            </span>
            {isCopy && copied && (
              <Check className="size-4 text-primary shrink-0" aria-hidden="true" />
            )}
          </button>
        );
      })}
    </div>
  );
}

export function MessageContextMenu({
  message,
  actions,
  position,
  onClose,
}: MessageContextMenuProps) {
  const isMobile = useIsMobile();
  const [localCopied, setLocalCopied] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Desktop: click outside to close
  useEffect(() => {
    if (!isMobile && position) {
      const handleClickOutside = (e: MouseEvent) => {
        if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
          onClose();
        }
      };
      document.addEventListener("mousedown", handleClickOutside);
      return () => document.removeEventListener("mousedown", handleClickOutside);
    }
  }, [isMobile, position, onClose]);

  // Desktop: keyboard navigation
  useEffect(() => {
    if (isMobile || !position) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      switch (e.key) {
        case "Escape":
          e.preventDefault();
          onClose();
          break;
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isMobile, position, onClose]);

  const handleCopy = useCallback(() => {
    if (message.content) {
      navigator.clipboard.writeText(message.content);
      setLocalCopied(true);
      setTimeout(() => setLocalCopied(false), 2000);
    }
    actions.onCopy?.();
    onClose();
  }, [message.content, actions.onCopy, onClose]);

  // Build menu items
  const menuItems: MenuItem[] = [
    {
      label: "Reply",
      icon: <Reply className="size-4" aria-hidden="true" />,
      onClick: () => { actions.onReply?.(); onClose(); },
    },
    {
      label: "Edit",
      icon: <Pencil className="size-4" aria-hidden="true" />,
      onClick: () => { actions.onEdit?.(); onClose(); },
      hidden: !message.fromMe || message.type !== "text",
    },
    {
      label: message.isPinned ? "Unpin" : "Pin",
      icon: message.isPinned ? <PinOff className="size-4" aria-hidden="true" /> : <Pin className="size-4" aria-hidden="true" />,
      onClick: () => { actions.onPin?.(); onClose(); },
    },
    {
      label: "Forward",
      icon: <Forward className="size-4" aria-hidden="true" />,
      onClick: () => { actions.onForward?.(); onClose(); },
    },
    {
      label: "React",
      icon: <SmilePlus className="size-4" aria-hidden="true" />,
      onClick: () => { actions.onReaction?.(); onClose(); },
    },
    {
      label: "Save",
      icon: <Bookmark className="size-4" aria-hidden="true" />,
      onClick: () => { actions.onSave?.(); onClose(); },
    },
    {
      label: "Copy",
      icon: localCopied ? <Check className="size-4 text-primary" aria-hidden="true" /> : <Copy className="size-4" aria-hidden="true" />,
      onClick: handleCopy,
      hidden: message.type !== "text",
    },
    {
      label: "Copy Link",
      icon: <Link className="size-4" aria-hidden="true" />,
      onClick: () => { actions.onCopyLink?.(); onClose(); },
    },
    {
      label: message.isDeleted ? "Remove" : "Delete",
      icon: <Trash2 className="size-4" aria-hidden="true" />,
      onClick: () => { actions.onDelete?.(); onClose(); },
      hidden: !message.fromMe && !message.isDeleted,
      destructive: true,
    },
    {
      label: "Delete Contact",
      icon: <UserX className="size-4" aria-hidden="true" />,
      onClick: () => { actions.onDeleteContact?.(); onClose(); },
      hidden: message.fromMe || !actions.onDeleteContact,
      destructive: true,
    },
  ];

  // ── Mobile: Drawer ──
  if (isMobile) {
    return (
      <Drawer open={!!position} onOpenChange={(open) => { if (!open) onClose(); }}>
        <DrawerContent className="max-h-[75vh] safe-bottom">
          <DrawerHeader className="pb-2">
            <DrawerTitle className="text-sm font-medium text-center truncate px-4">
              {message.content.slice(0, 60)}{message.content.length > 60 ? "…" : ""}
            </DrawerTitle>
          </DrawerHeader>
          <div className="overflow-y-auto px-2 pb-2">
            <MenuItemsList items={menuItems} />
          </div>
          <DrawerFooter className="pt-2 pb-safe">
            <button
              onClick={onClose}
              className="w-full py-3 rounded-xl bg-muted text-sm font-medium min-h-[44px]"
            >
              Cancel
            </button>
          </DrawerFooter>
        </DrawerContent>
      </Drawer>
    );
  }

  // ── Desktop: Absolute positioned menu ──
  if (!position) return null;

  const menuWidth = 224;
  const padding = 10;

  let x = position.x;
  let y = position.y;

  if (x + menuWidth > window.innerWidth - padding) {
    x = window.innerWidth - menuWidth - padding;
  }
  if (x < padding) {
    x = padding;
  }

  const menuHeight = 320;
  if (y + menuHeight > window.innerHeight - padding) {
    y = window.innerHeight - menuHeight - padding;
  }
  if (y < padding) {
    y = padding;
  }

  return (
    <div
      ref={menuRef}
      className="fixed z-50 bg-popover border border-border rounded-xl shadow-lg overflow-y-auto p-1.5 animate-in fade-in zoom-in-95 duration-100"
      style={{
        left: `${x}px`,
        top: `${y}px`,
        minWidth: `${menuWidth}px`,
      }}
      role="menu"
      aria-label="Message actions"
    >
      <MenuItemsList items={menuItems} />
    </div>
  );
}
