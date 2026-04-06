"use client";

import {
  File,
  FileText,
  FileSpreadsheet,
  FileArchive,
  Package,
  FileCode,
  FileImage,
  FileVideo,
  FileAudio,
  FileBadge,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useMemo } from "react";

// ── Type definitions ─────────────────────────────────────────────────────────

export type FileCategory =
  | "pdf"
  | "doc"
  | "spreadsheet"
  | "archive"
  | "apk"
  | "code"
  | "image"
  | "video"
  | "audio"
  | "presentation"
  | "unknown";

export interface FileIconProps {
  /** File name (used to detect extension) */
  fileName?: string;
  /** MIME type (used to detect category) */
  mimeType?: string;
  /** Icon size in pixels */
  size?: number;
  /** Icon color class */
  color?: string;
  /** Background color class */
  bgColor?: string;
  /** Additional className for the container */
  className?: string;
  /** Show file extension label below icon */
  showLabel?: boolean;
  /** Size variant: sm | md | lg */
  variant?: "sm" | "md" | "lg";
}

// ── Extension → Category mapping ─────────────────────────────────────────────

const EXTENSION_MAP: Record<string, FileCategory> = {
  // PDF
  pdf: "pdf",
  // Documents
  doc: "doc",
  docx: "doc",
  odt: "doc",
  rtf: "doc",
  txt: "doc",
  // Spreadsheets
  xls: "spreadsheet",
  xlsx: "spreadsheet",
  csv: "spreadsheet",
  ods: "spreadsheet",
  // Archives
  zip: "archive",
  rar: "archive",
  "7z": "archive",
  tar: "archive",
  gz: "archive",
  bz2: "archive",
  xz: "archive",
  // Android
  apk: "apk",
  xapk: "apk",
  apkm: "apk",
  aab: "apk",
  // Code / data
  js: "code",
  ts: "code",
  jsx: "code",
  tsx: "code",
  py: "code",
  java: "code",
  kt: "code",
  swift: "code",
  go: "code",
  rs: "code",
  rb: "code",
  php: "code",
  html: "code",
  css: "code",
  json: "code",
  xml: "code",
  yaml: "code",
  yml: "code",
  md: "code",
  sql: "code",
  sh: "code",
  // Presentations
  ppt: "presentation",
  pptx: "presentation",
  odp: "presentation",
  key: "presentation",
};

// ── MIME → Category mapping ──────────────────────────────────────────────────

const MIME_MAP: Record<string, FileCategory> = {
  // PDF
  "application/pdf": "pdf",
  // Documents
  "application/msword": "doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "doc",
  "application/vnd.oasis.opendocument.text": "doc",
  "text/plain": "doc",
  // Spreadsheets
  "application/vnd.ms-excel": "spreadsheet",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "spreadsheet",
  "text/csv": "spreadsheet",
  "application/vnd.oasis.opendocument.spreadsheet": "spreadsheet",
  // Archives
  "application/zip": "archive",
  "application/x-rar-compressed": "archive",
  "application/x-7z-compressed": "archive",
  "application/gzip": "archive",
  "application/x-tar": "archive",
  // Android
  "application/vnd.android.package-archive": "apk",
  // Code / data
  "application/json": "code",
  "application/xml": "code",
  "text/html": "code",
  "text/css": "code",
  "application/javascript": "code",
  "text/x-python": "code",
  // Presentations
  "application/vnd.ms-powerpoint": "presentation",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": "presentation",
};

// ── Category → Lucide icon mapping ───────────────────────────────────────────

const CATEGORY_ICONS: Record<FileCategory, typeof File> = {
  pdf: FileText,
  doc: FileText,
  spreadsheet: FileSpreadsheet,
  archive: FileArchive,
  apk: Package,
  code: FileCode,
  image: FileImage,
  video: FileVideo,
  audio: FileAudio,
  presentation: FileBadge,
  unknown: File,
};

// ── Category → Color scheme ──────────────────────────────────────────────────

const CATEGORY_COLORS: Record<FileCategory, string> = {
  pdf: "text-red-500",
  doc: "text-blue-500",
  spreadsheet: "text-emerald-500",
  archive: "text-amber-500",
  apk: "text-green-500",
  code: "text-violet-500",
  image: "text-pink-500",
  video: "text-purple-500",
  audio: "text-orange-500",
  presentation: "text-orange-400",
  unknown: "text-muted-foreground",
};

const CATEGORY_BG_COLORS: Record<FileCategory, string> = {
  pdf: "bg-red-500/10",
  doc: "bg-blue-500/10",
  spreadsheet: "bg-emerald-500/10",
  archive: "bg-amber-500/10",
  apk: "bg-green-500/10",
  code: "bg-violet-500/10",
  image: "bg-pink-500/10",
  video: "bg-purple-500/10",
  audio: "bg-orange-500/10",
  presentation: "bg-orange-400/10",
  unknown: "bg-muted/50",
};

// ── Helpers ──────────────────────────────────────────────────────────────────

function getCategory(fileName?: string, mimeType?: string): FileCategory {
  // Try MIME type first
  if (mimeType) {
    const mimeLower = mimeType.toLowerCase().split(";")[0].trim();
    if (MIME_MAP[mimeLower]) return MIME_MAP[mimeLower];

    // Fallback: check by prefix
    if (mimeLower.startsWith("image/")) return "image";
    if (mimeLower.startsWith("video/")) return "video";
    if (mimeLower.startsWith("audio/")) return "audio";
  }

  // Try file extension
  if (fileName) {
    const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
    if (EXTENSION_MAP[ext]) return EXTENSION_MAP[ext];
  }

  return "unknown";
}

function getFileExtension(fileName?: string): string {
  if (!fileName) return "";
  const parts = fileName.split(".");
  return parts.length > 1 ? (parts.pop()?.toUpperCase() ?? "") : "";
}

// ── Variant sizes ────────────────────────────────────────────────────────────

const VARIANT_SIZES: Record<"sm" | "md" | "lg", { container: string; icon: string }> = {
  sm: { container: "w-8 h-8", icon: "w-4 h-4" },
  md: { container: "w-10 h-10", icon: "w-5 h-5" },
  lg: { container: "w-12 h-12", icon: "w-6 h-6" },
};

// ── Main Component ───────────────────────────────────────────────────────────

/**
 * FileIcon — отображает иконку файла в зависимости от типа.
 *
 * Поддерживаемые типы: PDF, DOC/DOCX, XLS/XLSX, ZIP/RAR/7z,
 * APK/XAPK, код-файлы, изображения, видео, аудио, презентации.
 *
 * Fallback: стандартная иконка File.
 */
export function FileIcon({
  fileName,
  mimeType,
  size,
  color,
  bgColor,
  className,
  showLabel = false,
  variant = "md",
}: FileIconProps) {
  const category = useMemo(() => getCategory(fileName, mimeType), [fileName, mimeType]);
  const IconComponent = CATEGORY_ICONS[category];
  const ext = useMemo(() => getFileExtension(fileName), [fileName]);

  const resolvedColor = color ?? CATEGORY_COLORS[category];
  const resolvedBg = bgColor ?? CATEGORY_BG_COLORS[category];
  const sizes = size
    ? {
        container: `w-${Math.round(size / 4) * 4} h-${Math.round(size / 4) * 4}`,
        icon: `w-${Math.round(size / 5) * 5} h-${Math.round(size / 5) * 5}`,
      }
    : VARIANT_SIZES[variant];

  return (
    <div className="flex flex-col items-center gap-1">
      <div
        className={cn(
          "rounded-full flex items-center justify-center shrink-0",
          resolvedBg,
          sizes.container,
          className,
        )}
        role="img"
        aria-label={`Файл: ${category === "unknown" ? "неизвестный тип" : category}${ext ? `, .${ext}` : ""}`}
      >
        <IconComponent className={cn(resolvedColor, sizes.icon)} />
      </div>
      {showLabel && ext && (
        <span className="text-[10px] font-medium uppercase text-muted-foreground tracking-wider">
          .{ext}
        </span>
      )}
    </div>
  );
}

// ── Compact variant for inline use (e.g., file list in sidebar) ──────────────

export function FileIconInline({
  fileName,
  mimeType,
  variant = "sm",
  className,
}: Omit<FileIconProps, "showLabel"> & { variant?: "sm" | "md" }) {
  const category = useMemo(() => getCategory(fileName, mimeType), [fileName, mimeType]);
  const IconComponent = CATEGORY_ICONS[category];
  const resolvedColor = CATEGORY_COLORS[category];
  const resolvedBg = CATEGORY_BG_COLORS[category];
  const sizes = VARIANT_SIZES[variant];

  return (
    <div
      className={cn(
        "rounded-full flex items-center justify-center shrink-0",
        resolvedBg,
        sizes.container,
        className,
      )}
      aria-hidden="true"
    >
      <IconComponent className={cn(resolvedColor, sizes.icon)} />
    </div>
  );
}

export { CATEGORY_ICONS, CATEGORY_COLORS, CATEGORY_BG_COLORS, EXTENSION_MAP, MIME_MAP };
export type { FileCategory as FileCategoryType };
