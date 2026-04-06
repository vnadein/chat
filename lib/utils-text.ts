import { format, isToday, isYesterday, isThisWeek } from "date-fns";
import { ru } from "date-fns/locale";

export function parseMarkdown(text: string): string {
  if (!text) return "";
  let result = escapeHtml(text);

  result = result.replace(/```([\s\S]*?)```/g, '<pre class="md-code">$1</pre>');
  result = result.replace(/`([^`]+)`/g, '<code class="md-inline-code">$1</code>');
  result = result.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  result = result.replace(/__(.+?)__/g, '<strong>$1</strong>');
  result = result.replace(/\*(.+?)\*/g, '<em>$1</em>');
  result = result.replace(/_(.+?)_/g, '<em>$1</em>');
  result = result.replace(/~~(.+?)~~/g, '<del>$1</del>');
  result = result.replace(/\n/g, '<br/>');

  // Linkify URLs — convert URLs to clickable links with target="_blank"
  result = result.replace(
    /(https?:\/\/[^\s<]+(?:\([^)]*\))*)/g,
    '<a href="$1" target="_blank" rel="noopener noreferrer nofollow" class="md-link">$1</a>'
  );

  return result;
}

export function escapeHtml(text: string): string {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

export function hasMarkdown(text: string): boolean {
  return /\*\*[^*]+\*\*|__[^_]+__|\*[^*]+\*|_[^_]+_|~~[^~]+~~|`[^`]+`|```[\s\S]*```/.test(text);
}

export function extractUrls(text: string): Array<{ url: string; display: string; index: number }> {
  const urlRegex = /(https?:\/\/[^\s<]+)/g;
  const results: Array<{ url: string; display: string; index: number }> = [];
  let match;
  while ((match = urlRegex.exec(text)) !== null) {
    results.push({ url: match[1], display: match[1], index: match.index });
  }
  return results;
}

export function formatLastSeen(timestamp: number): string {
  if (!timestamp) return "";
  const date = new Date(timestamp);

  if (isToday(date)) {
    return `сегодня в ${format(date, "HH:mm", { locale: ru })}`;
  }
  if (isYesterday(date)) {
    return `вчера в ${format(date, "HH:mm", { locale: ru })}`;
  }
  if (isThisWeek(date)) {
    return `${format(date, "EEEE", { locale: ru })} в ${format(date, "HH:mm", { locale: ru })}`;
  }
  return format(date, "d MMMM yyyy", { locale: ru });
}

export function formatMessageTime(timestamp: number): string {
  const date = new Date(timestamp);
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function truncateText(text: string, maxLength: number): string {
  if (text.length <= maxLength) return text;
  return text.slice(0, maxLength) + "...";
}
