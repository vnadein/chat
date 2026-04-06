"use client";

import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { X, ChevronRight, Check } from "lucide-react";
import { cn } from "@/lib/utils";

// ── Types ──────────────────────────────────────────────────────────────────────

export type TourStep = {
  id: string;
  title: string;
  description: string;
  targetSelector?: string;
  position?: "top" | "bottom" | "left" | "right";
};

// ── Tour steps configuration ───────────────────────────────────────────────────

const TOUR_STEPS: TourStep[] = [
  {
    id: "chat-intro",
    title: "Добро пожаловать в Jimmix!",
    description: "Это ваш чат. Добавляйте контакты через кнопку + в боковой панели",
    targetSelector: "[data-tour-target=\"add-contact\"]",
    position: "right",
  },
  {
    id: "start-chat",
    title: "Начните общение",
    description: "Нажмите на контакт, чтобы начать чат",
    targetSelector: "[data-tour-target=\"contact-list\"]",
    position: "right",
  },
  {
    id: "e2e-encryption",
    title: "Полное шифрование",
    description: "Сообщения шифруются E2E — только вы и собеседник можете их читать",
    targetSelector: "[data-tour-target=\"e2ee-badge\"]",
    position: "bottom",
  },
  {
    id: "global-search",
    title: "Быстрый поиск",
    description: "Используйте Ctrl+K для глобального поиска по сообщениям и контактам",
    targetSelector: "[data-tour-target=\"search\"]",
    position: "bottom",
  },
];

const STORAGE_KEY = "jimmix:onboarding-tour-completed";

// ── Hook: check / mark tour completion ─────────────────────────────────────────

export function useOnboardingTour() {
  const [isCompleted, setIsCompleted] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return localStorage.getItem(STORAGE_KEY) === "true";
  });

  const markCompleted = useCallback(() => {
    localStorage.setItem(STORAGE_KEY, "true");
    setIsCompleted(true);
  }, []);

  const reset = useCallback(() => {
    localStorage.removeItem(STORAGE_KEY);
    setIsCompleted(false);
  }, []);

  return { isCompleted, markCompleted, reset };
}

// ── Tooltip overlay component ──────────────────────────────────────────────────

interface TourTooltipProps {
  step: TourStep;
  currentStepIndex: number;
  totalSteps: number;
  onNext: () => void;
  onSkip: () => void;
  targetRect?: DOMRect | null;
}

function TourTooltip({ step, currentStepIndex, totalSteps, onNext, onSkip, targetRect }: TourTooltipProps) {
  const isLast = currentStepIndex === totalSteps - 1;
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [tooltipStyle, setTooltipStyle] = useState<React.CSSProperties>({});

  // Position tooltip relative to target element
  useEffect(() => {
    if (!targetRect) {
      // Center on screen if no target
      setTooltipStyle({
        position: "fixed",
        top: "50%",
        left: "50%",
        transform: "translate(-50%, -50%)",
        zIndex: 9999,
      });
      return;
    }

    const padding = 16;
    const tooltipWidth = 320;
    const tooltipHeight = 200;
    const position = step.position || "bottom";

    let top = 0;
    let left = 0;

    switch (position) {
      case "top":
        top = targetRect.top - tooltipHeight - padding;
        left = targetRect.left + targetRect.width / 2 - tooltipWidth / 2;
        break;
      case "bottom":
        top = targetRect.bottom + padding;
        left = targetRect.left + targetRect.width / 2 - tooltipWidth / 2;
        break;
      case "left":
        top = targetRect.top + targetRect.height / 2 - tooltipHeight / 2;
        left = targetRect.left - tooltipWidth - padding;
        break;
      case "right":
        top = targetRect.top + targetRect.height / 2 - tooltipHeight / 2;
        left = targetRect.right + padding;
        break;
    }

    // Keep within viewport
    top = Math.max(padding, Math.min(top, window.innerHeight - tooltipHeight - padding));
    left = Math.max(padding, Math.min(left, window.innerWidth - tooltipWidth - padding));

    setTooltipStyle({
      position: "fixed",
      top,
      left,
      width: tooltipWidth,
      zIndex: 9999,
    });
  }, [targetRect, step.position]);

  return (
    <div
      ref={tooltipRef}
      style={tooltipStyle}
      className="animate-tour-tooltip-in"
      role="dialog"
      aria-label={`Onboarding step ${currentStepIndex + 1} of ${totalSteps}`}
    >
      <div className="bg-popover text-popover-foreground rounded-2xl shadow-2xl border border-border overflow-hidden">
        {/* Header with close button */}
        <div className="flex items-center justify-between px-4 pt-4 pb-2">
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted-foreground bg-muted px-2 py-0.5 rounded-full">
              {currentStepIndex + 1} / {totalSteps}
            </span>
          </div>
          <button
            onClick={onSkip}
            className="min-h-[32px] min-w-[32px] p-1.5 rounded-lg hover:bg-muted transition flex items-center justify-center"
            aria-label="Пропустить тур"
          >
            <X className="w-4 h-4 text-muted-foreground" />
          </button>
        </div>

        {/* Content */}
        <div className="px-4 pb-4">
          <h3 className="text-base font-semibold text-foreground mb-1.5">{step.title}</h3>
          <p className="text-sm text-muted-foreground leading-relaxed">{step.description}</p>
        </div>

        {/* Footer with navigation */}
        <div className="flex items-center justify-between px-4 pb-4 pt-3 border-t border-border bg-muted/30">
          <button
            onClick={onSkip}
            className="text-sm text-muted-foreground hover:text-foreground transition min-h-[36px] px-3 rounded-lg"
          >
            Пропустить
          </button>
          <button
            onClick={onNext}
            className={cn(
              "flex items-center gap-1.5 text-sm font-medium min-h-[36px] px-4 rounded-xl transition",
              isLast
                ? "bg-green-500 text-white hover:bg-green-600"
                : "bg-primary text-primary-foreground hover:opacity-90"
            )}
          >
            {isLast ? (
              <>
                <Check className="w-4 h-4" />
                Готово
              </>
            ) : (
              <>
                Далее
                <ChevronRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Highlight overlay ──────────────────────────────────────────────────────────

function HighlightOverlay({ targetRect }: { targetRect: DOMRect | null }) {
  if (!targetRect) return null;

  const padding = 4;

  return (
    <div
      className="fixed inset-0 z-[9998] pointer-events-none"
      aria-hidden="true"
    >
      {/* Dark overlay with cutout */}
      <svg className="absolute inset-0 w-full h-full" aria-hidden="true">
        <defs>
          <mask id="tour-highlight">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            <rect
              x={targetRect.left - padding}
              y={targetRect.top - padding}
              width={targetRect.width + padding * 2}
              height={targetRect.height + padding * 2}
              rx={8}
              fill="black"
            />
          </mask>
        </defs>
        <rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill="rgba(0, 0, 0, 0.6)"
          mask="url(#tour-highlight)"
        />
      </svg>
      {/* Highlight border */}
      <div
        className="absolute border-2 border-primary rounded-xl animate-tour-highlight-pulse"
        style={{
          left: targetRect.left - padding,
          top: targetRect.top - padding,
          width: targetRect.width + padding * 2,
          height: targetRect.height + padding * 2,
        }}
      />
    </div>
  );
}

// ── Main Onboarding Tour component ─────────────────────────────────────────────

export function OnboardingTour() {
  const [currentStep, setCurrentStep] = useState(0);
  const [isActive, setIsActive] = useState(false);
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const initializedRef = useRef(false);

  const step = TOUR_STEPS[currentStep];

  // Start tour on mount (only once per session)
  useEffect(() => {
    if (initializedRef.current) return;
    initializedRef.current = true;

    const completed = localStorage.getItem(STORAGE_KEY);
    if (!completed) {
      // Small delay to ensure page is fully rendered
      const timer = setTimeout(() => {
        setIsActive(true);
        setCurrentStep(0);
      }, 800);
      return () => clearTimeout(timer);
    }
  }, []);

  // Update target element rect
  useEffect(() => {
    if (!isActive || !step?.targetSelector) {
      setTargetRect(null);
      return;
    }

    const updateRect = () => {
      const el = document.querySelector(step.targetSelector || "");
      if (el) {
        setTargetRect(el.getBoundingClientRect());
      } else {
        setTargetRect(null);
      }
    };

    updateRect();
    // Retry a few times in case element isn't ready yet
    const retries = [100, 300, 600].map((delay) => setTimeout(updateRect, delay));

    // Update on scroll / resize
    window.addEventListener("resize", updateRect);
    window.addEventListener("scroll", updateRect, true);

    return () => {
      retries.forEach(clearTimeout);
      window.removeEventListener("resize", updateRect);
      window.removeEventListener("scroll", updateRect, true);
    };
  }, [isActive, currentStep, step?.targetSelector]);

  const handleNext = useCallback(() => {
    if (currentStep < TOUR_STEPS.length - 1) {
      setCurrentStep((prev) => prev + 1);
    } else {
      // Tour completed
      localStorage.setItem(STORAGE_KEY, "true");
      setIsActive(false);
      // Dispatch event for other components
      window.dispatchEvent(new CustomEvent("jimmix:onboarding-tour-completed"));
    }
  }, [currentStep]);

  const handleSkip = useCallback(() => {
    localStorage.setItem(STORAGE_KEY, "true");
    setIsActive(false);
    window.dispatchEvent(new CustomEvent("jimmix:onboarding-tour-completed"));
  }, []);

  // Keyboard navigation
  useEffect(() => {
    if (!isActive) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleSkip();
      } else if (e.key === "ArrowRight" || e.key === "Enter") {
        handleNext();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [isActive, handleNext, handleSkip]);

  if (!isActive || !step) return null;

  return (
    <>
      {/* Dark overlay with highlight cutout */}
      <HighlightOverlay targetRect={targetRect} />

      {/* Tooltip */}
      <TourTooltip
        step={step}
        currentStepIndex={currentStep}
        totalSteps={TOUR_STEPS.length}
        onNext={handleNext}
        onSkip={handleSkip}
        targetRect={targetRect}
      />
    </>
  );
}
