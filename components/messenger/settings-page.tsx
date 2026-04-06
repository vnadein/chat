"use client";

import { useState, useCallback, useEffect } from "react";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import {
  X, User, Palette, Bell, Shield, Info, Download, Lock,
  Trash2, Github, Moon, Sun, Monitor, Volume2, VolumeX,
  MessageSquare, Eye, EyeOff, Type, Image as ImageIcon,
  RotateCcw, Copy, Check, Key, LogOut, AlertTriangle,
  FileText, HardDrive, Users, Ban, Grid,
} from "lucide-react";

import { useMessenger } from "@/lib/messenger-store";
import {
  useNotificationSettings,
  getNotificationPrefs,
  updateNotificationPrefs,
  playNotificationSound,
  requestNotificationPermission,
} from "@/lib/notifications";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Slider } from "@/components/ui/slider";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogClose,
} from "@/components/ui/dialog";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import {
  getChatBg,
  setChatBg,
  removeChatBg,
  BG_PATTERNS,
  getPatternClass,
  fileToDataUrl,
  type ChatBgPattern,
} from "@/lib/chat-bg";

// ── Types ──────────────────────────────────────────────────────────────────────

interface SettingsPageProps {
  isOpen: boolean;
  onClose: () => void;
}

// ── Settings Page Component ────────────────────────────────────────────────────

const PACKAGE_VERSION = "1.0.0";

export function SettingsPage({ isOpen, onClose }: SettingsPageProps) {
  const {
    myIdentity,
    myAlias,
    getExportBundle,
    logout,
    updateProfile,
    getBlockedPeers,
    unblockPeer,
  } = useMessenger();

  const { theme, setTheme } = useTheme();
  const { prefs, update, requestPermission } = useNotificationSettings();

  const [activeTab, setActiveTab] = useState("account");
  const [copied, setCopied] = useState(false);
  const [blockedPeers, setBlockedPeers] = useState<
    Array<{ peerId: string; alias: string; blockedAt: number }>
  >([]);
  const [showClearDataDialog, setShowClearDataDialog] = useState(false);
  const [fontSize, setFontSize] = useState(() => {
    if (typeof window === "undefined") return 16;
    return Number(localStorage.getItem("jimmix:fontSize")) || 16;
  });
  const [wallpaper, setWallpaper] = useState(() => {
    if (typeof window === "undefined") return "";
    return localStorage.getItem("jimmix:wallpaper") || "";
  });

  // Load blocked peers on mount
  useEffect(() => {
    if (isOpen && activeTab === "privacy") {
      getBlockedPeers().then(setBlockedPeers).catch(() => {});
    }
  }, [isOpen, activeTab, getBlockedPeers]);

  // Apply font size
  useEffect(() => {
    document.documentElement.style.fontSize = `${fontSize}px`;
    localStorage.setItem("jimmix:fontSize", String(fontSize));
  }, [fontSize]);

  // Apply wallpaper
  useEffect(() => {
    if (wallpaper) {
      document.documentElement.style.setProperty("--chat-wallpaper", `url(${wallpaper})`);
      localStorage.setItem("jimmix:wallpaper", wallpaper);
    } else {
      document.documentElement.style.removeProperty("--chat-wallpaper");
      localStorage.removeItem("jimmix:wallpaper");
    }
  }, [wallpaper]);

  const handleCopyPeerId = useCallback(async () => {
    if (!myIdentity) return;
    await navigator.clipboard.writeText(myIdentity.peerId);
    setCopied(true);
    toast("ID скопирован", { description: "Peer ID скопирован в буфер обмена" });
    setTimeout(() => setCopied(false), 2000);
  }, [myIdentity]);

  const handleExportIdentity = useCallback(async () => {
    const bundle = await getExportBundle();
    if (!bundle) {
      toast("Ошибка", { description: "Не удалось экспортировать идентификатор" });
      return;
    }
    await navigator.clipboard.writeText(bundle);
    toast("Экспорт завершён", { description: "Идентификатор скопирован в буфер обмена" });
  }, [getExportBundle]);

  const handleUnblockPeer = useCallback(
    async (peerId: string) => {
      await unblockPeer(peerId);
      setBlockedPeers((prev) => prev.filter((p) => p.peerId !== peerId));
      toast("Пользователь разблокирован", { description: "" });
    },
    [unblockPeer]
  );

  const handleClearAllData = useCallback(async () => {
    try {
      const dbs = await indexedDB.databases();
      for (const db of dbs) {
        if (db.name) indexedDB.deleteDatabase(db.name);
      }
      localStorage.clear();
      sessionStorage.clear();
      toast("Данные очищены", { description: "Все локальные данные удалены" });
      logout();
    } catch {
      toast("Ошибка", { description: "Не удалось очистить данные" });
    }
  }, [logout]);

  const handleWallpaperChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (!file) return;
      if (!file.type.startsWith("image/")) {
        toast("Ошибка", { description: "Выберите изображение" });
        return;
      }
      if (file.size > 2 * 1024 * 1024) {
        toast("Ошибка", { description: "Файл должен быть меньше 2 МБ" });
        return;
      }
      const reader = new FileReader();
      reader.onload = (ev) => {
        const result = ev.target?.result as string;
        setWallpaper(result);
      };
      reader.readAsDataURL(file);
    },
    []
  );

  const handleRemoveWallpaper = useCallback(() => {
    setWallpaper("");
  }, []);

  if (!isOpen) return null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[85vh] p-0 gap-0 sm:max-w-3xl">
        <DialogHeader className="px-6 pt-6 pb-4">
          <div className="flex items-center justify-between">
            <DialogTitle className="text-xl font-semibold">Настройки</DialogTitle>
            <DialogClose asChild>
              <Button variant="ghost" size="icon" className="h-8 w-8">
                <X className="h-4 w-4" />
              </Button>
            </DialogClose>
          </div>
        </DialogHeader>

        <Separator />

        <Tabs
          value={activeTab}
          onValueChange={setActiveTab}
          className="flex-1 flex flex-col overflow-hidden"
        >
          <div className="px-6 pt-4">
            <TabsList className="w-full grid grid-cols-5 h-10">
              <TabsTrigger value="account" className="text-xs sm:text-sm">
                <User className="w-3.5 h-3.5 sm:mr-1.5" />
                <span className="hidden sm:inline">Аккаунт</span>
              </TabsTrigger>
              <TabsTrigger value="appearance" className="text-xs sm:text-sm">
                <Palette className="w-3.5 h-3.5 sm:mr-1.5" />
                <span className="hidden sm:inline">Внешний вид</span>
              </TabsTrigger>
              <TabsTrigger value="notifications" className="text-xs sm:text-sm">
                <Bell className="w-3.5 h-3.5 sm:mr-1.5" />
                <span className="hidden sm:inline">Уведомления</span>
              </TabsTrigger>
              <TabsTrigger value="privacy" className="text-xs sm:text-sm">
                <Shield className="w-3.5 h-3.5 sm:mr-1.5" />
                <span className="hidden sm:inline">Конфиденциальность</span>
              </TabsTrigger>
              <TabsTrigger value="about" className="text-xs sm:text-sm">
                <Info className="w-3.5 h-3.5 sm:mr-1.5" />
                <span className="hidden sm:inline">О приложении</span>
              </TabsTrigger>
            </TabsList>
          </div>

          <ScrollArea className="flex-1 max-h-[50vh] px-6 py-4">
            {/* ── Account Tab ─────────────────────────────────────────────── */}
            <TabsContent value="account" className="space-y-6 mt-4">
              <div className="space-y-6">
                {/* Profile Card */}
                <div className="flex items-center gap-4 p-4 rounded-xl bg-muted/50">
                  <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xl shrink-0">
                    {myIdentity?.displayName?.[0]?.toUpperCase() || myAlias?.[0]?.toUpperCase() || "?"}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-base font-semibold truncate">
                      {myIdentity?.displayName || myAlias}
                    </div>
                    <div className="text-sm text-muted-foreground truncate font-mono">
                      {myIdentity?.peerId ? `${myIdentity.peerId.slice(0, 16)}…` : "—"}
                    </div>
                  </div>
                </div>

                {/* Peer ID */}
                <div className="space-y-2">
                  <label className="text-sm font-medium">Peer ID</label>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 text-xs bg-muted px-3 py-2 rounded-lg truncate font-mono">
                      {myIdentity?.peerId || "—"}
                    </code>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleCopyPeerId}
                      className="shrink-0"
                    >
                      {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                    </Button>
                  </div>
                </div>

                <Separator />

                {/* Export Identity */}
                <div className="space-y-2">
                  <label className="text-sm font-medium">Экспорт идентификатора</label>
                  <p className="text-xs text-muted-foreground">
                    Скопируйте ваш идентификатор для переноса на другое устройство
                  </p>
                  <Button variant="outline" onClick={handleExportIdentity} className="w-full">
                    <Download className="w-4 h-4 mr-2" />
                    Экспортировать идентификатор
                  </Button>
                </div>

                <Separator />

                {/* Change PIN */}
                <div className="space-y-2">
                  <label className="text-sm font-medium">Ключ восстановления</label>
                  <p className="text-xs text-muted-foreground">
                    Ваш секретный ключ хранится локально. Для его просмотра обратитесь к secure storage.
                  </p>
                  <Button variant="outline" className="w-full">
                    <Key className="w-4 h-4 mr-2" />
                    Управление ключом
                  </Button>
                </div>
              </div>
            </TabsContent>

            {/* ── Appearance Tab ──────────────────────────────────────────── */}
            <TabsContent value="appearance" className="space-y-6 mt-4">
              <div className="space-y-6">
                {/* Theme */}
                <div className="space-y-3">
                  <label className="text-sm font-medium">Тема оформления</label>
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      onClick={() => setTheme("light")}
                      className={cn(
                        "flex flex-col items-center gap-2 p-3 rounded-xl border-2 transition",
                        theme === "light"
                          ? "border-primary bg-primary/5"
                          : "border-border hover:border-muted-foreground/30"
                      )}
                    >
                      <Sun className="w-5 h-5" />
                      <span className="text-xs font-medium">Светлая</span>
                    </button>
                    <button
                      onClick={() => setTheme("dark")}
                      className={cn(
                        "flex flex-col items-center gap-2 p-3 rounded-xl border-2 transition",
                        theme === "dark"
                          ? "border-primary bg-primary/5"
                          : "border-border hover:border-muted-foreground/30"
                      )}
                    >
                      <Moon className="w-5 h-5" />
                      <span className="text-xs font-medium">Тёмная</span>
                    </button>
                    <button
                      onClick={() => setTheme("system")}
                      className={cn(
                        "flex flex-col items-center gap-2 p-3 rounded-xl border-2 transition",
                        theme === "system"
                          ? "border-primary bg-primary/5"
                          : "border-border hover:border-muted-foreground/30"
                      )}
                    >
                      <Monitor className="w-5 h-5" />
                      <span className="text-xs font-medium">Системная</span>
                    </button>
                  </div>
                </div>

                <Separator />

                {/* Font Size */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-sm font-medium flex items-center gap-2">
                      <Type className="w-4 h-4" />
                      Размер шрифта
                    </label>
                    <span className="text-xs text-muted-foreground">{fontSize}px</span>
                  </div>
                  <Slider
                    value={[fontSize]}
                    onValueChange={([v]) => setFontSize(v)}
                    min={12}
                    max={22}
                    step={1}
                  />
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Маленький</span>
                    <span>Обычный</span>
                    <span>Большой</span>
                  </div>
                </div>

                <Separator />

                {/* Chat Background — Per-chat */}
                <div className="space-y-3">
                  <label className="text-sm font-medium flex items-center gap-2">
                    <Grid className="w-4 h-4" />
                    Фон чата
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Настройте фон для каждого чата индивидуально через настройки чата
                  </p>

                  {/* Pattern preview grid */}
                  <div className="grid grid-cols-3 gap-2">
                    {BG_PATTERNS.map((pattern) => (
                      <button
                        key={pattern.value}
                        onClick={() => {
                          // Apply to current global wallpaper for preview
                          if (pattern.value === "none") {
                            handleRemoveWallpaper();
                          } else {
                            setWallpaper("");
                            localStorage.setItem("jimmix:bgPattern", pattern.value);
                            document.documentElement.style.setProperty("--chat-bg-pattern", pattern.value);
                          }
                        }}
                        className={cn(
                          "flex flex-col items-center gap-1.5 p-2 rounded-xl border-2 transition",
                          "h-20",
                          pattern.value !== "none" && pattern.cssClass
                            ? cn(pattern.cssClass, "rounded-lg overflow-hidden")
                            : "",
                          (() => {
                            const currentPattern = localStorage.getItem("jimmix:bgPattern") || "none";
                            return currentPattern === pattern.value
                              ? "border-primary bg-primary/5"
                              : "border-border hover:border-muted-foreground/30";
                          })()
                        )}
                      >
                        <span className="text-xs font-medium">{pattern.label}</span>
                      </button>
                    ))}
                  </div>

                  <Separator />

                  {/* Custom image upload */}
                  {wallpaper ? (
                    <div className="space-y-2">
                      <div
                        className="h-24 rounded-xl bg-cover bg-center border border-border"
                        style={{ backgroundImage: `url(${wallpaper})` }}
                      />
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={handleRemoveWallpaper}
                        className="w-full"
                      >
                        <X className="w-4 h-4 mr-2" />
                        Убрать фон
                      </Button>
                    </div>
                  ) : (
                    <div>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleWallpaperChange}
                        className="hidden"
                        id="wallpaper-upload"
                      />
                      <label htmlFor="wallpaper-upload" className="cursor-pointer">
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
                </div>
              </div>
            </TabsContent>

            {/* ── Notifications Tab ───────────────────────────────────────── */}
            <TabsContent value="notifications" className="space-y-6 mt-4">
              <div className="space-y-6">
                {/* Browser Notifications */}
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <label className="text-sm font-medium flex items-center gap-2">
                      <MessageSquare className="w-4 h-4" />
                      Браузерные уведомления
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Показывать уведомления вне браузера
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {prefs.browserPermission !== "granted" && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={async () => {
                          const granted = await requestPermission();
                          if (granted) {
                            toast("Разрешение получено", { description: "Уведомления включены" });
                          } else {
                            toast("Разрешение отклонено", { description: "Включите уведомления в настройках браузера" });
                          }
                        }}
                      >
                        Включить
                      </Button>
                    )}
                    <Badge
                      variant={prefs.browserPermission === "granted" ? "default" : "secondary"}
                    >
                      {prefs.browserPermission === "granted"
                        ? "Включены"
                        : prefs.browserPermission === "denied"
                          ? "Отклонены"
                          : "Не запрошены"}
                    </Badge>
                  </div>
                </div>

                <Separator />

                {/* Sound */}
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <label className="text-sm font-medium flex items-center gap-2">
                      {prefs.soundEnabled ? (
                        <Volume2 className="w-4 h-4" />
                      ) : (
                        <VolumeX className="w-4 h-4" />
                      )}
                      Звук уведомлений
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Воспроизводить звук при новом сообщении
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={playNotificationSound}
                      title="Проверить звук"
                    >
                      <Volume2 className="w-4 h-4" />
                    </Button>
                    <Switch
                      checked={prefs.soundEnabled}
                      onCheckedChange={(checked) => update({ soundEnabled: checked })}
                    />
                  </div>
                </div>

                <Separator />

                {/* Badge */}
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <label className="text-sm font-medium flex items-center gap-2">
                      Счётчик непрочитанных
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Показывать бейдж с количеством непрочитанных
                    </p>
                  </div>
                  <Switch
                    checked={prefs.badgeEnabled}
                    onCheckedChange={(checked) => update({ badgeEnabled: checked })}
                  />
                </div>

                <Separator />

                {/* Message Preview */}
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5">
                    <label className="text-sm font-medium flex items-center gap-2">
                      {prefs.messagePreview ? (
                        <Eye className="w-4 h-4" />
                      ) : (
                        <EyeOff className="w-4 h-4" />
                      )}
                      Предпросмотр сообщения
                    </label>
                    <p className="text-xs text-muted-foreground">
                      Показывать текст сообщения в уведомлении
                    </p>
                  </div>
                  <Switch
                    checked={prefs.messagePreview}
                    onCheckedChange={(checked) => update({ messagePreview: checked })}
                  />
                </div>
              </div>
            </TabsContent>

            {/* ── Privacy Tab ─────────────────────────────────────────────── */}
            <TabsContent value="privacy" className="space-y-6 mt-4">
              <div className="space-y-6">
                {/* Blocked Users */}
                <div className="space-y-3">
                  <label className="text-sm font-medium flex items-center gap-2">
                    <Ban className="w-4 h-4" />
                    Заблокированные пользователи
                  </label>
                  {blockedPeers.length === 0 ? (
                    <p className="text-sm text-muted-foreground py-4 text-center">
                      Нет заблокированных пользователей
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {blockedPeers.map((peer) => (
                        <div
                          key={peer.peerId}
                          className="flex items-center justify-between p-3 rounded-lg bg-muted/50"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-sm font-medium truncate">
                              {peer.alias}
                            </div>
                            <div className="text-xs text-muted-foreground font-mono truncate">
                              {peer.peerId.slice(0, 20)}…
                            </div>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => handleUnblockPeer(peer.peerId)}
                            className="shrink-0 text-xs"
                          >
                            Разблокировать
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <Separator />

                {/* Data & Storage */}
                <div className="space-y-3">
                  <label className="text-sm font-medium flex items-center gap-2">
                    <HardDrive className="w-4 h-4" />
                    Данные и хранилище
                  </label>
                  <div className="space-y-2">
                    <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                      <div className="flex items-center gap-2">
                        <Users className="w-4 h-4 text-muted-foreground" />
                        <span className="text-sm">Контакты</span>
                      </div>
                      <Badge variant="secondary">В IndexedDB</Badge>
                    </div>
                    <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                      <div className="flex items-center gap-2">
                        <MessageSquare className="w-4 h-4 text-muted-foreground" />
                        <span className="text-sm">Сообщения</span>
                      </div>
                      <Badge variant="secondary">Зашифрованы</Badge>
                    </div>
                    <div className="flex items-center justify-between p-3 rounded-lg bg-muted/50">
                      <div className="flex items-center gap-2">
                        <Lock className="w-4 h-4 text-muted-foreground" />
                        <span className="text-sm">Ключи</span>
                      </div>
                      <Badge variant="secondary">E2EE</Badge>
                    </div>
                  </div>
                </div>

                <Separator />

                {/* Clear Data */}
                <div className="space-y-2">
                  <label className="text-sm font-medium text-destructive flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4" />
                    Опасная зона
                  </label>
                  <p className="text-xs text-muted-foreground">
                    Очистка всех локальных данных приведёт к выходу из аккаунта
                  </p>
                  <Button
                    variant="destructive"
                    onClick={() => setShowClearDataDialog(true)}
                    className="w-full"
                  >
                    <Trash2 className="w-4 h-4 mr-2" />
                    Очистить все данные
                  </Button>
                </div>
              </div>
            </TabsContent>

            {/* ── About Tab ───────────────────────────────────────────────── */}
            <TabsContent value="about" className="space-y-6 mt-4">
              <div className="space-y-6">
                {/* App Info */}
                <div className="text-center py-6">
                  <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
                    <Lock className="w-10 h-10 text-primary" />
                  </div>
                  <h3 className="text-xl font-bold">Jimmix Messenger</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    Версия {PACKAGE_VERSION}
                  </p>
                  <p className="text-xs text-muted-foreground mt-2 max-w-xs mx-auto">
                    Децентрализованный P2P мессенджер с end-to-end шифрованием
                  </p>
                </div>

                <Separator />

                {/* Links */}
                <div className="space-y-2">
                  <label className="text-sm font-medium">Ссылки</label>
                  <div className="space-y-1">
                    <a
                      href="https://github.com/diablo/jimmix"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-3 p-3 rounded-lg hover:bg-muted transition"
                    >
                      <Github className="w-5 h-5" />
                      <div>
                        <div className="text-sm font-medium">GitHub</div>
                        <div className="text-xs text-muted-foreground">
                          Исходный код и Issues
                        </div>
                      </div>
                    </a>
                    <button
                      className="flex items-center gap-3 p-3 rounded-lg hover:bg-muted transition w-full text-left"
                      onClick={() => {
                        toast("Политика конфиденциальности", {
                          description:
                            "Jimmix не собирает и не хранит персональные данные. Все сообщения шифруются E2E.",
                        });
                      }}
                    >
                      <FileText className="w-5 h-5" />
                      <div>
                        <div className="text-sm font-medium">Политика конфиденциальности</div>
                        <div className="text-xs text-muted-foreground">
                          Мы не собираем ваши данные
                        </div>
                      </div>
                    </button>
                  </div>
                </div>

                <Separator />

                {/* Tech Stack */}
                <div className="space-y-3">
                  <label className="text-sm font-medium">Технологии</label>
                  <div className="flex flex-wrap gap-1.5">
                    {["Next.js", "React", "TypeScript", "WebRTC", "IndexedDB", "Signal Protocol"].map(
                      (tech) => (
                        <Badge key={tech} variant="secondary" className="text-xs">
                          {tech}
                        </Badge>
                      )
                    )}
                  </div>
                </div>

                <Separator />

                {/* License */}
                <div className="text-center text-xs text-muted-foreground">
                  <p>© 2026 Jimmix. Все права защищены.</p>
                  <p className="mt-1">Сделано с ❤️ для приватного общения</p>
                </div>
              </div>
            </TabsContent>
          </ScrollArea>
        </Tabs>
      </DialogContent>

      {/* ── Clear Data Confirmation Dialog ──────────────────────────────── */}
      <AlertDialog open={showClearDataDialog} onOpenChange={setShowClearDataDialog}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Очистить все данные?</AlertDialogTitle>
            <AlertDialogDescription>
              Это действие удалит все локальные данные: контакты, сообщения, ключи и настройки.
              Вы будете вышли из аккаунта. Это действие нельзя отменить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleClearAllData}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Очистить всё
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Dialog>
  );
}
