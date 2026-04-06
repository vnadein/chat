"use client";

import { useState } from "react";
import { Check, X, BarChart3, Plus } from "lucide-react";
import { cn } from "@/lib/utils";

export interface PollOption {
  id: string;
  text: string;
  votes: string[]; // peerIds
}

export interface Poll {
  id: string;
  question: string;
  options: PollOption[];
  createdBy: string;
  createdAt: number;
  multiple: boolean;
}

interface PollCardProps {
  poll: Poll;
  myPeerId: string;
  onVote: (pollId: string, optionId: string) => void;
}

export function PollCard({ poll, myPeerId, onVote }: PollCardProps) {
  const totalVotes = poll.options.reduce((sum, o) => sum + o.votes.length, 0);
  const hasVoted = poll.options.some((o) => o.votes.includes(myPeerId));

  return (
    <div className="bg-muted/50 rounded-xl border border-border p-4 min-w-[260px] max-w-sm">
      <div className="flex items-center gap-2 mb-3">
        <BarChart3 className="w-4 h-4 text-primary" />
        <h4 className="text-sm font-semibold text-foreground">{poll.question}</h4>
      </div>

      <div className="space-y-2">
        {poll.options.map((option) => {
          const voted = option.votes.includes(myPeerId);
          const percent = totalVotes > 0 ? Math.round((option.votes.length / totalVotes) * 100) : 0;

          return (
            <button
              key={option.id}
              onClick={() => !hasVoted && onVote(poll.id, option.id)}
              disabled={hasVoted}
              className={cn(
                "w-full text-left relative rounded-lg overflow-hidden transition",
                hasVoted ? "cursor-default" : "hover:bg-muted cursor-pointer"
              )}
            >
              {/* Progress bar background */}
              {hasVoted && (
                <div
                  className={cn(
                    "absolute inset-0 transition-all duration-300",
                    voted ? "bg-primary/20" : "bg-muted"
                  )}
                  style={{ width: `${percent}%` }}
                />
              )}

              <div className="relative flex items-center justify-between px-3 py-2">
                <div className="flex items-center gap-2">
                  {voted && <Check className="w-3.5 h-3.5 text-primary shrink-0" />}
                  <span className="text-sm text-foreground">{option.text}</span>
                </div>
                {hasVoted && (
                  <span className="text-xs text-muted-foreground font-mono">{percent}%</span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <div className="text-xs text-muted-foreground mt-3">
        {totalVotes} vote{totalVotes !== 1 ? "s" : ""} · {poll.multiple ? "Multiple choice" : "Single choice"}
      </div>
    </div>
  );
}

interface CreatePollModalProps {
  onCreate: (poll: Poll) => void;
  onClose: () => void;
}

export function CreatePollModal({ onCreate, onClose }: CreatePollModalProps) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [multiple, setMultiple] = useState(false);

  const addOption = () => {
    if (options.length < 10) setOptions([...options, ""]);
  };

  const removeOption = (index: number) => {
    if (options.length > 2) setOptions(options.filter((_, i) => i !== index));
  };

  const handleCreate = () => {
    const trimmedOptions = options.filter((o) => o.trim());
    if (!question.trim() || trimmedOptions.length < 2) return;

    const poll: Poll = {
      id: `poll-${Date.now()}`,
      question: question.trim(),
      options: trimmedOptions.map((text, i) => ({
        id: `opt-${i}`,
        text: text.trim(),
        votes: [],
      })),
      createdBy: "",
      createdAt: Date.now(),
      multiple,
    };
    onCreate(poll);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-md mx-4 bg-card border border-border rounded-2xl shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-border">
          <div className="flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-primary" />
            <h3 className="text-sm font-semibold text-foreground">Create Poll</h3>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted transition">
            <X className="w-5 h-5 text-muted-foreground" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">Question</label>
            <input
              type="text"
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="What's your question?"
              className="w-full px-3 py-2.5 rounded-xl bg-muted border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
              autoFocus
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-muted-foreground mb-1.5">Options</label>
            <div className="space-y-2">
              {options.map((opt, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={opt}
                    onChange={(e) => {
                      const newOpts = [...options];
                      newOpts[i] = e.target.value;
                      setOptions(newOpts);
                    }}
                    placeholder={`Option ${i + 1}`}
                    className="flex-1 px-3 py-2 rounded-xl bg-muted border border-border text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
                  />
                  {options.length > 2 && (
                    <button
                      onClick={() => removeOption(i)}
                      className="p-1.5 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
            {options.length < 10 && (
              <button
                onClick={addOption}
                className="mt-2 flex items-center gap-1.5 text-xs text-primary hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                Add option
              </button>
            )}
          </div>

          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={multiple}
              onChange={(e) => setMultiple(e.target.checked)}
              className="rounded accent-primary"
            />
            <span className="text-xs text-muted-foreground">Allow multiple choices</span>
          </label>
        </div>

        <div className="px-6 py-4 border-t border-border">
          <button
            onClick={handleCreate}
            disabled={!question.trim() || options.filter((o) => o.trim()).length < 2}
            className="w-full rounded-xl bg-primary py-2.5 text-sm font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-50 transition"
          >
            Create Poll
          </button>
        </div>
      </div>
    </div>
  );
}
