"use client";

import { cn } from "@/lib/utils";

// ── Step definitions ─────────────────────────────────────────────────────────

export const ONBOARDING_STEPS = [
  { key: "landing", label: "Welcome" },
  { key: "username", label: "Username" },
  { key: "save-key", label: "Save Key" },
  { key: "pin", label: "PIN Setup" },
] as const;

export type OnboardingStepKey = (typeof ONBOARDING_STEPS)[number]["key"];

interface OnboardingProgressStepperProps {
  currentStep: OnboardingStepKey;
  className?: string;
}

/**
 * Progress stepper for the onboarding flow.
 * Shows a progress bar at the top and dot indicators for each step.
 * Displays "Step X of 4" text.
 */
export function OnboardingProgressStepper({
  currentStep,
  className,
}: OnboardingProgressStepperProps) {
  const currentIndex = ONBOARDING_STEPS.findIndex((s) => s.key === currentStep);
  const progress = ((currentIndex + 1) / ONBOARDING_STEPS.length) * 100;

  return (
    <div className={cn("w-full mb-6", className)} role="progressbar" aria-valuenow={currentIndex + 1} aria-valuemin={1} aria-valuemax={ONBOARDING_STEPS.length}>
      {/* Step counter text */}
      <div className="flex items-center justify-between mb-2">
        <span className="text-xs font-medium text-muted-foreground">
          Step {currentIndex + 1} of {ONBOARDING_STEPS.length}
        </span>
        <span className="text-xs font-medium text-primary">
          {ONBOARDING_STEPS[currentIndex]?.label}
        </span>
      </div>

      {/* Progress bar */}
      <div className="relative h-1 bg-muted rounded-full overflow-hidden">
        <div
          className="absolute inset-y-0 left-0 bg-primary rounded-full animate-progress-fill"
          style={{
            width: `${progress}%`,
            transition: "width 400ms cubic-bezier(0.4, 0, 0.2, 1)",
          }}
        />
      </div>

      {/* Dot indicators */}
      <div className="flex items-center justify-center gap-3 mt-3">
        {ONBOARDING_STEPS.map((step, index) => {
          const isActive = index === currentIndex;
          const isCompleted = index < currentIndex;

          return (
            <div
              key={step.key}
              className="relative flex items-center"
              aria-label={`Step ${index + 1}: ${step.label}${isActive ? " (current)" : isCompleted ? " (completed)" : ""}`}
            >
              {/* Connector line */}
              {index < ONBOARDING_STEPS.length - 1 && (
                <div
                  className={cn(
                    "absolute left-full top-1/2 -translate-y-1/2 h-0.5 w-6 transition-colors duration-300",
                    isCompleted ? "bg-primary" : "bg-muted"
                  )}
                  style={{ left: "calc(50% + 4px)" }}
                />
              )}

              {/* Dot */}
              <div
                className={cn(
                  "w-2.5 h-2.5 rounded-full transition-all duration-300 ease-out",
                  isActive && "bg-primary scale-125 ring-2 ring-primary/30",
                  isCompleted && "bg-primary",
                  !isActive && !isCompleted && "bg-muted-foreground/30"
                )}
              />
            </div>
          );
        })}
      </div>
    </div>
  );
}
