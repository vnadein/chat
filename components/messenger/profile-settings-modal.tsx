"use client";
import { logger } from "@/lib/logger"

import { useState, useRef } from "react";
import { X, Camera, Upload, Check, AlertCircle } from "lucide-react";
import { useMessenger } from "@/lib/messenger-store";
import { peerManager } from "@/lib/peer";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Avatar } from "./sidebar";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerFooter,
} from "@/components/ui/drawer";

interface ProfileSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
}

function ProfileForm({ onClose }: { onClose: () => void }) {
  const { myAlias, myIdentity, updateProfile } = useMessenger();
  const [avatar, setAvatar] = useState<string | null>(myIdentity?.avatar || null);
  const [displayName, setDisplayName] = useState(myIdentity?.displayName || "");
  const [bio, setBio] = useState(myIdentity?.bio || "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const bioCharCount = bio.length;
  const bioMaxChars = 200;

  const broadcastProfileUpdate = (newAvatar?: string | null, newDisplayName?: string | null, newBio?: string) => {
    peerManager.updateProfile({ avatar: newAvatar ?? undefined, displayName: newDisplayName ?? undefined, bio: newBio ?? undefined });
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith("image/")) {
      setError("Please select an image file");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError("Image size should be less than 5MB");
      return;
    }

    const reader = new FileReader();
    reader.onload = (e) => {
      const result = e.target?.result as string;
      setAvatar(result);
      setError("");
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveAvatar = () => {
    setAvatar(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError("");

    try {
      const updates: { displayName?: string; avatar?: string | null; bio?: string } = {};

      const displayNameChanged = (displayName.trim() || myAlias) !== (myIdentity?.displayName || myAlias);
      const avatarChanged = avatar !== (myIdentity?.avatar || null);
      const bioChanged = bio !== (myIdentity?.bio || "");

      if (displayNameChanged) {
        updates.displayName = displayName.trim() || myAlias;
      }
      if (avatarChanged) {
        updates.avatar = avatar;
      }
      if (bioChanged) {
        updates.bio = bio.trim() || "";
      }

      await updateProfile(updates);

      if (displayNameChanged || avatarChanged || bioChanged) {
        broadcastProfileUpdate(
          avatarChanged ? avatar : undefined,
          displayNameChanged ? updates.displayName : undefined,
          bioChanged ? updates.bio : undefined
        );
      }

      onClose();
    } catch (err) {
      setError("Failed to save profile settings");
      logger.error("profile-settings-modal", String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="flex flex-col h-full">
      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 md:p-6 space-y-6">
        {/* Avatar Section */}
        <div>
          <label className="block text-sm font-medium text-foreground mb-3">
            Profile Picture
          </label>
          <div className="flex items-center gap-4">
            <div className="relative">
              {avatar ? (
                <img
                  src={avatar}
                  alt="Profile"
                  className="w-20 h-20 rounded-full object-cover border-2 border-border"
                />
              ) : (
                <Avatar alias={myAlias} size="lg" />
              )}
              <button
                onClick={() => fileInputRef.current?.click()}
                className="absolute bottom-0 right-0 p-2 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition shadow-lg min-w-[44px] min-h-[44px] flex items-center justify-center"
                type="button"
                title="Change avatar"
              >
                <Camera className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileSelect}
                className="hidden"
              />
              <Button
                variant="outline"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                className="mb-2 min-h-[44px]"
              >
                <Upload className="w-4 h-4" />
                Upload Image
              </Button>
              {avatar && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={handleRemoveAvatar}
                  className="text-destructive hover:text-destructive min-h-[44px]"
                >
                  Remove
                </Button>
              )}
              <p className="text-xs text-muted-foreground mt-1">
                JPG, PNG or GIF. Max 5MB.
              </p>
            </div>
          </div>
        </div>

        {/* Display Name Section */}
        <div>
          <label className="block text-sm font-medium text-foreground mb-1.5">
            Display Name
          </label>
          <input
            type="text"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            placeholder={myAlias}
            maxLength={30}
            className={cn(
              "w-full px-3 py-3 rounded-xl border bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 transition min-h-[44px]",
              error
                ? "border-destructive focus:ring-destructive/20"
                : "border-input focus:ring-primary/20 focus:border-primary"
            )}
          />
          <p className="text-xs text-muted-foreground mt-1">
            Your username is @{myAlias}. This display name will be shown to your contacts.
          </p>
        </div>

        {/* Bio Section */}
        <div>
          <label className="block text-sm font-medium text-foreground mb-1.5">
            About
          </label>
          <textarea
            value={bio}
            onChange={(e) => {
              if (e.target.value.length <= bioMaxChars) {
                setBio(e.target.value);
              }
            }}
            placeholder="Write a few words about yourself..."
            maxLength={bioMaxChars}
            rows={3}
            className={cn(
              "w-full px-3 py-3 rounded-xl border bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 transition resize-none",
              error
                ? "border-destructive focus:ring-destructive/20"
                : "border-input focus:ring-primary/20 focus:border-primary"
            )}
          />
          <div className="flex items-center justify-between mt-1">
            <p className="text-xs text-muted-foreground">
              This will be visible to your contacts.
            </p>
            <span className={cn(
              "text-xs tabular-nums",
              bioCharCount > bioMaxChars * 0.9
                ? "text-amber-500"
                : "text-muted-foreground"
            )}>
              {bioCharCount}/{bioMaxChars}
            </span>
          </div>
        </div>

        {/* Error */}
        {error && (
          <div className="flex items-start gap-2 text-sm text-destructive p-3 bg-destructive/10 rounded-xl border border-destructive/20">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="px-4 md:px-6 py-4 border-t border-border shrink-0 safe-bottom">
        <Button onClick={handleSave} disabled={saving} className="w-full min-h-[44px]">
          {saving ? (
            <>
              <Check className="w-4 h-4 animate-spin" />
              Saving...
            </>
          ) : (
            <>
              <Check className="w-4 h-4" />
              Save Changes
            </>
          )}
        </Button>
      </div>
    </div>
  );
}

export function ProfileSettingsModal({ isOpen, onClose }: ProfileSettingsModalProps) {
  const isMobile = useIsMobile();

  // Mobile: Drawer
  if (isMobile) {
    return (
      <Drawer open={isOpen} onOpenChange={(open) => { if (!open) onClose(); }}>
        <DrawerContent className="max-h-[90vh] safe-bottom">
          <DrawerHeader className="pb-3 flex flex-row items-center justify-between">
            <DrawerTitle className="text-base font-semibold flex items-center gap-2">
              <Camera className="w-5 h-5 text-primary" />
              Profile Settings
            </DrawerTitle>
            <button
              onClick={onClose}
              className="p-2 rounded-lg hover:bg-muted transition text-muted-foreground min-w-[44px] min-h-[44px] flex items-center justify-center"
              type="button"
              aria-label="Close profile settings"
            >
              <X className="w-5 h-5" />
            </button>
          </DrawerHeader>
          <ProfileForm onClose={onClose} />
        </DrawerContent>
      </Drawer>
    );
  }

  // Desktop: Modal
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-md mx-4 bg-card border border-border rounded-2xl shadow-xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Camera className="w-5 h-5 text-primary" />
            Profile Settings
          </h2>
          <button
            onClick={onClose}
            className="p-2 rounded-lg hover:bg-muted transition text-muted-foreground min-w-[44px] min-h-[44px] flex items-center justify-center"
            type="button"
            aria-label="Close profile settings"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <ProfileForm onClose={onClose} />
      </div>
    </div>
  );
}
