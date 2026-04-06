"use client";

import { Bold, Italic, Strikethrough, Code } from "lucide-react";
import { cn } from "@/lib/utils";
import { useRef, useState, useEffect, useCallback } from "react";

interface MarkdownToolbarProps {
  textareaRef: React.RefObject<HTMLTextAreaElement | null>;
  className?: string;
  onFormat?: (type: string) => void;
}

interface MarkdownSyntax {
  prefix: string;
  suffix: string;
  placeholder: string;
}

const SYNTAX: Record<string, MarkdownSyntax> = {
  bold: { prefix: "**", suffix: "**", placeholder: "bold text" },
  italic: { prefix: "*", suffix: "*", placeholder: "italic text" },
  strikethrough: { prefix: "~~", suffix: "~~", placeholder: "strikethrough text" },
  code: { prefix: "`", suffix: "`", placeholder: "code" },
};

function insertMarkdown(
  textarea: HTMLTextAreaElement,
  syntax: MarkdownSyntax
): string {
  const { value, selectionStart, selectionEnd } = textarea;
  const selectedText = value.substring(selectionStart, selectionEnd);

  let insertion: string;
  let newCursorStart: number;
  let newCursorEnd: number;

  if (selectedText) {
    // Wrap selected text
    insertion = syntax.prefix + selectedText + syntax.suffix;
    newCursorStart = selectionStart + syntax.prefix.length;
    newCursorEnd = newCursorStart + selectedText.length;
  } else {
    // Insert with placeholder
    insertion = syntax.prefix + syntax.placeholder + syntax.suffix;
    newCursorStart = selectionStart + syntax.prefix.length;
    newCursorEnd = newCursorStart + syntax.placeholder.length;
  }

  const newValue =
    value.substring(0, selectionStart) +
    insertion +
    value.substring(selectionEnd);

  textarea.value = newValue;

  // Dispatch input event so React state updates
  textarea.dispatchEvent(new Event("input", { bubbles: true }));

  // Set cursor position to select the text (or placeholder)
  textarea.setSelectionRange(newCursorStart, newCursorEnd);
  textarea.focus();

  return newValue;
}

export function MarkdownToolbar({ textareaRef, className, onFormat }: MarkdownToolbarProps) {
  const [activeButton, setActiveButton] = useState<string | null>(null);

  const handleFormat = useCallback((type: string) => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const syntax = SYNTAX[type];
    if (!syntax) return;

    insertMarkdown(textarea, syntax);
    setActiveButton(type);
    setTimeout(() => setActiveButton(null), 200);
    onFormat?.(type);
  }, [textareaRef, onFormat]);

  // Keyboard shortcuts: Ctrl/Cmd+B, Ctrl/Cmd+I
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!e.metaKey && !e.ctrlKey) return;

      const key = e.key.toLowerCase();
      if (key === "b") {
        e.preventDefault();
        handleFormat("bold");
      } else if (key === "i") {
        e.preventDefault();
        handleFormat("italic");
      } else if (key === "d") {
        e.preventDefault();
        handleFormat("strikethrough");
      } else if (key === "e") {
        e.preventDefault();
        handleFormat("code");
      }
    };

    textarea.addEventListener("keydown", handleKeyDown);
    return () => textarea.removeEventListener("keydown", handleKeyDown);
  }, [textareaRef, handleFormat]);

  const buttons = [
    {
      type: "bold",
      icon: <Bold className="w-3.5 h-3.5" />,
      title: "Bold (Ctrl+B)",
    },
    {
      type: "italic",
      icon: <Italic className="w-3.5 h-3.5" />,
      title: "Italic (Ctrl+I)",
    },
    {
      type: "strikethrough",
      icon: <Strikethrough className="w-3.5 h-3.5" />,
      title: "Strikethrough (Ctrl+D)",
    },
    {
      type: "code",
      icon: <Code className="w-3.5 h-3.5" />,
      title: "Inline Code (Ctrl+E)",
    },
  ];

  return (
    <div
      className={cn(
        "flex items-center gap-0.5 px-1 py-1 rounded-t-xl border-b border-border bg-muted/50",
        className
      )}
      role="toolbar"
      aria-label="Markdown formatting"
    >
      {buttons.map((btn) => (
        <button
          key={btn.type}
          type="button"
          onClick={() => handleFormat(btn.type)}
          className={cn(
            "min-h-[28px] min-w-[28px] p-1 rounded-md transition flex items-center justify-center",
            "text-muted-foreground hover:text-foreground hover:bg-muted/80 active:scale-95",
            activeButton === btn.type && "bg-muted text-foreground"
          )}
          title={btn.title}
          aria-label={btn.title}
          tabIndex={-1}
        >
          {btn.icon}
        </button>
      ))}
    </div>
  );
}
