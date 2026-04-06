"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { QRCodeSVG, QRCodeCanvas } from "qrcode.react";
import { X, Download, Copy, Camera, QrCode, Check, AlertCircle } from "lucide-react";
import { cn } from "@/lib/utils";

// ── Types ─────────────────────────────────────────────────────────────────────

interface QRCodeModalProps {
  peerId: string;
  username: string;
  isOpen: boolean;
  onClose: () => void;
}

interface QRCodeDisplayProps {
  peerId: string;
  username: string;
  size?: number;
}

interface QRScannerProps {
  onScan: (data: string) => void;
  onError: (error: string) => void;
  onClose: () => void;
}

// ── QR Code Generator ────────────────────────────────────────────────────────

/**
 * Создаёт URI-строку для Jimmix-контакта.
 * Формат: jimmix://peerId?username=xxx
 */
export function buildJimmixUri(peerId: string, username: string): string {
  const params = new URLSearchParams();
  params.set("username", username.replace(/^@/, ""));
  return `jimmix://${peerId}?${params.toString()}`;
}

/**
 * QRCodeDisplay — компактный QR-код для встраивания в интерфейс.
 * Использует SVG для отображения и Canvas для скачивания.
 */
export function QRCodeDisplay({ peerId, username, size = 200 }: QRCodeDisplayProps) {
  const uri = buildJimmixUri(peerId, username);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  return (
    <div className="flex flex-col items-center gap-3">
      <div className="bg-white p-4 rounded-2xl shadow-lg relative">
        {/* SVG for display */}
        <QRCodeSVG value={uri} size={size} level="H" includeMargin />
        {/* Hidden canvas for download */}
        <QRCodeCanvas
          ref={canvasRef}
          value={uri}
          size={size}
          level="H"
          includeMargin
          className="qr-code-canvas hidden"
        />
      </div>
      <p className="text-xs text-muted-foreground text-center max-w-[240px]">
        Отсканируйте, чтобы добавить контакт Jimmix
      </p>
    </div>
  );
}

// ── QR Scanner (Camera) ──────────────────────────────────────────────────────

/**
 * QRScanner — сканирование QR-кодов через камеру.
 * Использует getUserMedia + BarcodeDetector API (современные браузеры).
 */
function QRScanner({ onScan, onError, onClose }: QRScannerProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animationRef = useRef<number>(0);
  const [hasPermission, setHasPermission] = useState<boolean | null>(null);
  const [facingMode, setFacingMode] = useState<"user" | "environment">("environment");
  const [scanResult, setScanResult] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const isSupported = typeof window !== "undefined" && "BarcodeDetector" in window;

  // Start camera
  const startCamera = useCallback(async () => {
    try {
      // Stop previous stream
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode,
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        setHasPermission(true);
      }
    } catch (err) {
      console.error("QR Scanner: Failed to start camera:", err);
      setHasPermission(false);
      onError("Не удалось получить доступ к камере. Проверьте разрешения.");
    }
  }, [facingMode, onError]);

  // Scan loop
  const scanFrame = useCallback(() => {
    if (!videoRef.current || !isSupported) return;

    const detector = new (
      window as unknown as {
        BarcodeDetector: new (options?: { formats: string[] }) => {
          detect: (
            source: HTMLVideoElement | HTMLCanvasElement,
          ) => Promise<Array<{ rawValue: string }>>;
        };
      }
    ).BarcodeDetector({
      formats: ["qr_code"],
    });

    try {
      detector
        .detect(videoRef.current)
        .then((barcodes) => {
          if (barcodes.length > 0) {
            const data = barcodes[0].rawValue;
            setScanResult(data);

            // Vibrate on success
            if (navigator.vibrate) navigator.vibrate(200);

            // Auto-close and pass result
            setTimeout(() => {
              onScan(data);
            }, 500);
            return;
          }

          // Continue scanning
          animationRef.current = requestAnimationFrame(scanFrame);
        })
        .catch(() => {
          animationRef.current = requestAnimationFrame(scanFrame);
        });
    } catch {
      animationRef.current = requestAnimationFrame(scanFrame);
    }
  }, [onScan, isSupported]);

  // Effect: start camera and scanning
  useEffect(() => {
    if (!hasPermission) {
      startCamera();
    } else {
      animationRef.current = requestAnimationFrame(scanFrame);
    }

    return () => {
      cancelAnimationFrame(animationRef.current);
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, [hasPermission, startCamera, scanFrame, facingMode]);

  // Toggle camera
  const toggleCamera = useCallback(() => {
    setFacingMode((prev) => (prev === "user" ? "environment" : "user"));
    setHasPermission(false);
  }, []);

  if (!isSupported) {
    return (
      <div className="flex flex-col items-center gap-4 p-6 text-center">
        <AlertCircle className="w-12 h-12 text-amber-500" />
        <div>
          <p className="font-medium text-foreground">Сканер QR недоступен</p>
          <p className="text-sm text-muted-foreground mt-1">
            Ваш браузер не поддерживает BarcodeDetector API. Попробуйте Chrome, Edge или Safari.
          </p>
        </div>
        <button
          onClick={onClose}
          className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:opacity-90 transition"
        >
          Закрыть
        </button>
      </div>
    );
  }

  return (
    <div className="relative w-full max-w-sm mx-auto">
      {/* Video */}
      <div className="relative rounded-2xl overflow-hidden bg-black aspect-square">
        <video ref={videoRef} className="w-full h-full object-cover" playsInline muted autoPlay />

        {/* Scanning overlay */}
        <div className="absolute inset-0 flex items-center justify-center">
          {/* Dark overlay with cutout */}
          <div className="absolute inset-0 bg-black/40" />

          {/* Scanning area */}
          <div className="relative w-48 h-48 border-2 border-white/80 rounded-2xl overflow-hidden">
            {/* Corner markers */}
            <div className="absolute top-0 left-0 w-8 h-8 border-t-4 border-l-4 border-emerald-500 rounded-tl-lg" />
            <div className="absolute top-0 right-0 w-8 h-8 border-t-4 border-r-4 border-emerald-500 rounded-tr-lg" />
            <div className="absolute bottom-0 left-0 w-8 h-8 border-b-4 border-l-4 border-emerald-500 rounded-bl-lg" />
            <div className="absolute bottom-0 right-0 w-8 h-8 border-b-4 border-r-4 border-emerald-500 rounded-br-lg" />

            {/* Scanning line animation */}
            <div className="absolute inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-emerald-500/80 to-transparent animate-[scan-line_2s_ease-in-out_infinite]" />
          </div>
        </div>

        {/* Success overlay */}
        {scanResult && (
          <div className="absolute inset-0 bg-emerald-500/20 flex items-center justify-center backdrop-blur-sm">
            <Check className="w-16 h-16 text-white drop-shadow-lg" />
          </div>
        )}
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between mt-3 px-2">
        <button
          onClick={toggleCamera}
          className="p-2 rounded-full hover:bg-muted transition"
          title="Переключить камеру"
          aria-label="Переключить камеру"
        >
          <Camera className="w-5 h-5 text-muted-foreground" />
        </button>

        <span className="text-sm text-muted-foreground">
          {hasPermission === null
            ? "Запрос доступа..."
            : hasPermission
              ? "Наведите на QR-код"
              : "Нет доступа"}
        </span>

        <button
          onClick={onClose}
          className="p-2 rounded-full hover:bg-muted transition"
          title="Закрыть сканер"
          aria-label="Закрыть сканер"
        >
          <X className="w-5 h-5 text-muted-foreground" />
        </button>
      </div>
    </div>
  );
}

// ── QR Code Modal (Full) ─────────────────────────────────────────────────────

/**
 * QRCodeModal — модальное окно с QR-кодом и сканером.
 */
export function QRCodeModal({ peerId, username, isOpen, onClose }: QRCodeModalProps) {
  const [showScanner, setShowScanner] = useState(false);
  const [copied, setCopied] = useState(false);
  const uri = buildJimmixUri(peerId, username);

  // Keyboard: Escape to close
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  // Prevent body scroll
  useEffect(() => {
    if (isOpen) document.body.style.overflow = "hidden";
    else document.body.style.overflow = "";
    return () => {
      document.body.style.overflow = "";
    };
  }, [isOpen]);

  // Copy to clipboard
  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(uri);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      console.error("Failed to copy to clipboard");
    }
  }, [uri]);

  // Download QR as PNG
  const handleDownload = useCallback(() => {
    const canvas = document.querySelector("canvas");
    if (!canvas) return;

    // Create a temporary QR code canvas for download
    const tempCanvas = document.createElement("canvas");
    const ctx = tempCanvas.getContext("2d");
    if (!ctx) return;

    tempCanvas.width = 1024;
    tempCanvas.height = 1100;

    // White background
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);

    // Draw QR code from existing canvas
    const qrCanvas = document.querySelector<HTMLCanvasElement>(".qr-code-canvas");
    if (qrCanvas) {
      ctx.drawImage(qrCanvas, 64, 64, 896, 896);
    }

    // Add text
    ctx.fillStyle = "#000000";
    ctx.font = "bold 36px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Jimmix Messenger", tempCanvas.width / 2, 990);
    ctx.font = "24px -apple-system, BlinkMacSystemFont, sans-serif";
    ctx.fillStyle = "#666666";
    ctx.fillText(username, tempCanvas.width / 2, 1030);

    // Download
    const link = document.createElement("a");
    link.download = `jimmix-qr-${username.replace("@", "")}.png`;
    link.href = tempCanvas.toDataURL("image/png");
    link.click();
  }, [username]);

  // Handle scanned QR result
  const handleScanResult = useCallback(
    (data: string) => {
      // Parse jimmix:// URI
      if (data.startsWith("jimmix://")) {
        try {
          const url = new URL(data);
          const scannedPeerId = url.hostname;
          const scannedUsername = url.searchParams.get("username");

          // TODO: Trigger add peer flow
          console.log("Scanned contact:", { peerId: scannedPeerId, username: scannedUsername });

          // Close modal after scan
          onClose();
          return;
        } catch {
          console.error("Invalid jimmix:// URI:", data);
        }
      }

      // Generic URL or text — could open in browser, etc.
      console.log("Scanned QR data:", data);
      onClose();
    },
    [onClose],
  );

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="QR-код контакта"
    >
      <div
        className="bg-background rounded-2xl shadow-2xl border border-border max-w-sm w-full mx-4 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-primary" />
            <h3 className="font-semibold text-foreground">Мой QR-код</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-muted transition text-muted-foreground hover:text-foreground"
            aria-label="Закрыть"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="px-5 py-5">
          {showScanner ? (
            <QRScanner
              onScan={handleScanResult}
              onError={() => {}}
              onClose={() => setShowScanner(false)}
            />
          ) : (
            <>
              {/* QR Code */}
              <div className="flex justify-center mb-4">
                <QRCodeDisplay peerId={peerId} username={username} size={220} />
              </div>

              {/* URI display */}
              <div className="flex items-center gap-2 px-3 py-2 bg-muted/50 rounded-lg mb-4">
                <code className="text-xs text-muted-foreground truncate flex-1 font-mono">
                  {uri}
                </code>
                <button
                  onClick={handleCopy}
                  className="p-1 rounded hover:bg-muted transition shrink-0"
                  title="Копировать"
                  aria-label="Копировать ссылку"
                >
                  {copied ? (
                    <Check className="w-4 h-4 text-emerald-500" />
                  ) : (
                    <Copy className="w-4 h-4 text-muted-foreground" />
                  )}
                </button>
              </div>

              {/* Action buttons */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowScanner(true)}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-primary/10 text-primary hover:bg-primary/20 transition font-medium text-sm"
                >
                  <Camera className="w-4 h-4" />
                  Сканировать
                </button>
                <button
                  onClick={handleDownload}
                  className="flex-1 flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-muted hover:bg-muted/80 transition font-medium text-sm text-foreground"
                >
                  <Download className="w-4 h-4" />
                  Сохранить
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
