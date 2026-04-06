"use client";

import { useState, useEffect, useCallback } from "react";
import { X, Image as ImageIcon, Grid } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Separator } from "@/components/ui/separator";
import {
  getChatBg,
  setChatBg,
  removeChatBg,
  BG_PATTERNS,
  getPatternClass,
  fileToDataUrl,
  type ChatBgPattern,
} from "@/lib/chat-bg";
import { toast } from "sonner";

interface ChatBgSettingsModalProps {
  chatId: string;
  chatName: string;
  isOpen: boolean;
  onClose: () => void;
  onBgChange?: () => void;
}

/**
 * Per-chat background settings modal.
 * Allows selecting a pattern or uploading a custom image.
 */
export function ChatBgSettingsModal({
  chatId,
  chatName,
  isOpen,
  onClose,
  onBgChange,
}: ChatBgSettingsModalProps) {
  const [pattern, setPattern] = useState<ChatBgPattern>("none");
  const [customImage, setCustomImage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  // Load current bg config when modal opens
  useEffect(() => {
    if (isOpen && chatId) {
      setLoading(true);
      getChatBg(chatId).then((config) => {
        setPattern(config.pattern);
        setCustomImage(config.customImage);
        setLoading(false);
      }).catch(() => setLoading(false));
    }
  }, [isOpen, chatId]);

  const handlePatternSelect = useCallback(async (newPattern: ChatBgPattern) => {
    if (!chatId) return;
    setPattern(newPattern);
    await setChatBg({ chatId, pattern: newPattern, customImage: newPattern === "none" ? null : customImage, updatedAt: Date.now() });
    onBgChange?.();
  }, [chatId, customImage, onBgChange]);

  const handleImageUpload = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast("Ошибка", { description: "Выберите изображение" });
      return;
    }
    const dataUrl = await fileToDataUrl(file);
    if (!dataUrl) {
      toast("Ошибка", { description: "Файл слишком большой (макс. 2 МБ)" });
      return;
    }
    setCustomImage(dataUrl);
    await setChatBg({ chatId, pattern, customImage: dataUrl, updatedAt: Date.now() });
    onBgChange?.();
    toast("Фон обновлён", { description: "Изображение установлено" });
    e.target.value = "";
  }, [chatId, pattern, onBgChange]);

  const handleRemoveCustom = useCallback(async () => {
    setCustomImage(null);
    await setChatBg({ chatId, pattern, customImage: null, updatedAt: Date.now() });
    onBgChange?.();
  }, [chatId, pattern, onBgChange]);

  const handleReset = useCallback(async () => {
    setPattern("none");
    setCustomImage(null);
    await removeChatBg(chatId);
    onBgChange?.();
    toast("Фон сброшен", { description: "Настройки фона сброшены" });
  }, [chatId, onBgChange]);

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-md p-0 gap-0">
        <DialogHeader className="px-6 pt-6 pb-4">
          <div className="flex items-center justify-between">
            <DialogTitle className="text-lg font-semibold">
              Фон чата — {chatName}
            </DialogTitle>
            <Button variant="ghost" size="icon" className="h-8 w-8" onClick={onClose}>
              <X className="h-4 w-4" />
            </Button>
          </div>
        </DialogHeader>

        <Separator />

        <div className="px-6 py-4 space-y-4 max-h-[60vh] overflow-y-auto">
          {loading ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground text-sm">
              Загрузка...
            </div>
          ) : (
            <>
              {/* Custom image preview */}
              {customImage && (
                <div className="space-y-2">
                  <label className="text-sm font-medium flex items-center gap-2">
                    <ImageIcon className="w-4 h-4" />
                    Пользовательское изображение
                  </label>
                  <div
                    className="h-32 rounded-xl bg-cover bg-center border border-border"
                    style={{ backgroundImage: `url(${customImage})` }}
                  />
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleRemoveCustom}
                    className="w-full"
                  >
                    <X className="w-4 h-4 mr-2" />
                    Убрать изображение
                  </Button>
                </div>
              )}

              {/* Upload button */}
              {!customImage && (
                <div>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleImageUpload}
                    className="hidden"
                    id="chat-bg-upload"
                  />
                  <label htmlFor="chat-bg-upload" className="cursor-pointer">
                    <Button variant="outline" className="w-full" asChild>
                      <span>
                        <ImageIcon className="w-4 h-4 mr-2" />
                        Загрузить изображение
                      </span>
                    </Button>
                  </label>
                  <p className="text-xs text-muted-foreground mt-2">
                    PNG, JPG до 2 МБ
                  </p>
                </div>
              )}

              <Separator />

              {/* Pattern selection */}
              <div className="space-y-2">
                <label className="text-sm font-medium flex items-center gap-2">
                  <Grid className="w-4 h-4" />
                  Паттерн
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {BG_PATTERNS.map((p) => {
                    const isActive = pattern === p.value;
                    return (
                      <button
                        key={p.value}
                        onClick={() => handlePatternSelect(p.value)}
                        className={cn(
                          "relative flex flex-col items-center justify-center p-3 rounded-xl border-2 transition h-20",
                          p.value !== "none" && p.cssClass
                            ? cn(p.cssClass, "rounded-lg overflow-hidden")
                            : "",
                          isActive
                            ? "border-primary bg-primary/5"
                            : "border-border hover:border-muted-foreground/30"
                        )}
                      >
                        {isActive && (
                          <div className="absolute top-1 right-1 w-4 h-4 rounded-full bg-primary flex items-center justify-center">
                            <svg className="w-2.5 h-2.5 text-primary-foreground" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                            </svg>
                          </div>
                        )}
                        <span className="text-xs font-medium">{p.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Reset button */}
              <Separator />
              <Button
                variant="outline"
                onClick={handleReset}
                className="w-full text-destructive hover:text-destructive hover:bg-destructive/10"
              >
                Сбросить фон
              </Button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
