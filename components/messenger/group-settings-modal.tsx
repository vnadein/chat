"use client";

import { useState, useRef, useCallback } from "react";
import { X, Camera, Upload, Check, AlertCircle, Users, UserPlus, LogOut, UserMinus, Crown } from "lucide-react";
import { useMessenger } from "@/lib/messenger-store";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";

interface GroupSettingsModalProps {
  groupId: string;
  isOpen: boolean;
  onClose: () => void;
}

export function GroupSettingsModal({ groupId, isOpen, onClose }: GroupSettingsModalProps) {
  const { groups, updateGroup, addGroupMember, removeGroupMember, leaveGroup, knownPeers, myId } = useMessenger();
  const group = groups.find(g => g.id === groupId);

  const [avatar, setAvatar] = useState<string | null>(null);
  const [groupName, setGroupName] = useState(group?.name || "");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [showAddMember, setShowAddMember] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [removingMember, setRemovingMember] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen || !group) return null;

  const isCreator = group.creator === myId;

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("Please select an image file"); return; }
    if (file.size > 5 * 1024 * 1024) { setError("Image size should be less than 5MB"); return; }
    const reader = new FileReader();
    reader.onload = (ev) => { setAvatar(ev.target?.result as string); setError(""); };
    reader.readAsDataURL(file);
  };

  const handleRemoveAvatar = () => {
    setAvatar(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleSave = async () => {
    setSaving(true);
    setError("");
    try {
      await updateGroup(groupId, { name: groupName.trim() || group.name, avatar });
      onClose();
    } catch {
      setError("Failed to save group settings");
    } finally {
      setSaving(false);
    }
  };

  const handleAddMember = async (peerId: string, alias: string) => {
    const result = await addGroupMember(groupId, peerId, alias);
    if (result) setShowAddMember(false);
    else setError("Failed to add member");
  };

  const handleRemoveMember = async (memberPeerId: string) => {
    setRemovingMember(memberPeerId);
    try { await removeGroupMember(groupId, memberPeerId); }
    catch { setError("Failed to remove member"); }
    finally { setRemovingMember(null); }
  };

  const handleLeaveGroup = async () => {
    try { await leaveGroup(groupId); onClose(); }
    catch { setError("Failed to leave group"); }
  };

  const getPeerAlias = (peerId: string) => {
    const kp = knownPeers.find(k => k.peerId === peerId);
    return kp ? (kp.username.startsWith("@") ? kp.username : `@${kp.username}`) : peerId.slice(0, 8);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm">
      <div className="w-full max-w-md mx-4 bg-card border border-border rounded-2xl shadow-xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-border shrink-0">
          <h2 className="text-lg font-semibold text-foreground flex items-center gap-2">
            <Users className="w-5 h-5 text-primary" />
            Group Settings
          </h2>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted transition text-muted-foreground" type="button">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* Avatar */}
          <div>
            <label className="block text-sm font-medium text-foreground mb-3">Group Picture</label>
            <div className="flex items-center gap-4">
              <div className="relative">
                {avatar ? (
                  <img src={avatar} alt="Group" className="w-20 h-20 rounded-full object-cover border-2 border-border" />
                ) : group?.avatar ? (
                  <img src={group.avatar} alt="Group" className="w-20 h-20 rounded-full object-cover border-2 border-border" />
                ) : (
                  <div className="w-20 h-20 rounded-full bg-violet-500 flex items-center justify-center text-white font-semibold text-xl">
                    <Users className="w-8 h-8" />
                  </div>
                )}
                <button onClick={() => fileInputRef.current?.click()} className="absolute bottom-0 right-0 p-1.5 rounded-full bg-primary text-primary-foreground hover:bg-primary/90 transition shadow-lg" type="button">
                  <Camera className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="flex-1">
                <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileSelect} className="hidden" />
                <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} className="mb-2">
                  <Upload className="w-4 h-4" /> Upload Image
                </Button>
                {(avatar || group?.avatar) && (
                  <Button variant="ghost" size="sm" onClick={handleRemoveAvatar} className="text-destructive hover:text-destructive">Remove</Button>
                )}
              </div>
            </div>
          </div>

          {/* Group Name */}
          <div>
            <label className="block text-sm font-medium text-foreground mb-1.5">Group Name</label>
            <input type="text" value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Enter group name..." maxLength={50}
              className={cn("w-full px-3 py-2.5 rounded-xl border bg-background text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 transition", error ? "border-destructive focus:ring-destructive/20" : "border-input focus:ring-primary/20 focus:border-primary")} />
          </div>

          {/* Members List */}
          <div>
            <div className="flex items-center justify-between mb-3">
              <label className="text-sm font-medium text-foreground flex items-center gap-2">
                <Users className="w-4 h-4 text-muted-foreground" />
                Members ({group.members.length})
              </label>
              <button onClick={() => setShowAddMember(true)} className="flex items-center gap-1 text-xs text-primary hover:text-primary/80 transition">
                <UserPlus className="w-3.5 h-3.5" /> Add Member
              </button>
            </div>

            {showAddMember && (
              <AddMemberInline
                existingMembers={group.members}
                onAdd={handleAddMember}
                onCancel={() => setShowAddMember(false)}
              />
            )}

            <div className="space-y-1">
              {group.members.map((memberId) => {
                const isMe = memberId === myId;
                const isGroupCreator = memberId === group.creator;
                const alias = getPeerAlias(memberId);
                return (
                  <div key={memberId} className="flex items-center justify-between px-3 py-2 rounded-lg bg-muted/50">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="w-7 h-7 rounded-full bg-violet-500/20 flex items-center justify-center text-violet-500 text-xs font-semibold shrink-0">
                        {alias.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm text-foreground truncate flex items-center gap-1">
                          {alias}
                          {isGroupCreator && <Crown className="w-3 h-3 text-amber-500" />}
                          {isMe && <span className="text-xxs text-muted-foreground">(you)</span>}
                        </div>
                        <div className="text-xxs text-muted-foreground font-mono">{memberId.slice(0, 12)}...</div>
                      </div>
                    </div>
                    {!isMe && !isGroupCreator && isCreator && (
                      <button
                        onClick={() => handleRemoveMember(memberId)}
                        disabled={removingMember === memberId}
                        className="p-1.5 rounded-lg hover:bg-destructive/10 text-muted-foreground hover:text-destructive transition shrink-0 disabled:opacity-50"
                        title="Remove member"
                      >
                        <UserMinus className="w-3.5 h-3.5" />
                      </button>
                    )}
                    {isGroupCreator && !isMe && (
                      <span className="text-xxs text-amber-500 shrink-0">Owner</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 text-sm text-destructive p-3 bg-destructive/10 rounded-xl border border-destructive/20">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-border shrink-0 space-y-2">
          {confirmLeave ? (
            <div className="space-y-2">
              <p className="text-sm text-destructive font-medium">Are you sure you want to leave this group?</p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setConfirmLeave(false)} className="flex-1">Cancel</Button>
                <Button variant="destructive" size="sm" onClick={handleLeaveGroup} className="flex-1">Leave</Button>
              </div>
            </div>
          ) : (
            <Button onClick={handleSave} disabled={saving} className="w-full">
              {saving ? <><Check className="w-4 h-4 animate-spin" /> Saving...</> : <><Check className="w-4 h-4" /> Save Changes</>}
            </Button>
          )}
          {!confirmLeave && (
            <button onClick={() => setConfirmLeave(true)} className="w-full text-sm text-destructive hover:text-destructive/80 transition py-2">
              Leave Group
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ── Add Member Inline Component ─────────────────────────────────────────────

function AddMemberInline({ existingMembers, onAdd, onCancel }: {
  existingMembers: string[];
  onAdd: (peerId: string, alias: string) => void;
  onCancel: () => void;
}) {
  const { peers, knownPeers } = useMessenger();
  const [search, setSearch] = useState("");

  type NormalizedPeer = { peerId: string; alias: string };
  const allPeers: NormalizedPeer[] = [
    ...peers.map(p => ({ peerId: p.peerId, alias: p.alias })),
    ...knownPeers.filter(kp => !peers.find(p => p.peerId === kp.peerId))
      .map(kp => ({ peerId: kp.peerId, alias: kp.username.startsWith("@") ? kp.username : `@${kp.username}` })),
  ];
  const filtered = allPeers.filter(p =>
    !existingMembers.includes(p.peerId) && p.alias.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <div className="mb-3 p-3 bg-background border border-border rounded-xl space-y-2">
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search peers..."
        className="w-full px-3 py-1.5 rounded-lg border bg-muted text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20"
        autoFocus
      />
      <div className="max-h-32 overflow-y-auto space-y-1">
        {filtered.length === 0 && <p className="text-xs text-muted-foreground py-1">No peers found</p>}
        {filtered.map(p => (
          <button key={p.peerId} onClick={() => onAdd(p.peerId, p.alias)} className="w-full flex items-center justify-between px-2 py-1.5 rounded-lg hover:bg-muted transition text-left">
            <span className="text-sm text-foreground truncate">{p.alias}</span>
            <UserPlus className="w-3.5 h-3.5 text-primary shrink-0" />
          </button>
        ))}
      </div>
      <button onClick={onCancel} className="text-xs text-muted-foreground hover:text-foreground transition">Cancel</button>
    </div>
  );
}
