"use client";

import { useTranslation, type Locale } from "@/lib/i18n";
import { Languages } from "lucide-react";
import { cn } from "@/lib/utils";

export function LanguageSwitcher({ className }: { className?: string }) {
  const { locale, setLocale } = useTranslation();

  const toggle = () => {
    setLocale(locale === 'en' ? 'ru' : 'en');
  };

  return (
    <button
      onClick={toggle}
      className={cn("flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg hover:bg-muted transition text-xs font-medium text-muted-foreground", className)}
      title={locale === 'en' ? 'Переключить на русский' : 'Switch to English'}
    >
      <Languages className="w-3.5 h-3.5" />
      <span>{locale === 'en' ? 'RU' : 'EN'}</span>
    </button>
  );
}
