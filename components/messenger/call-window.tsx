"use client";

import { useState, useEffect, useRef, useCallback } from "react";
import { Phone, PhoneOff, Mic, MicOff, Volume2, VolumeX } from "lucide-react";
import { cn } from "@/lib/utils";
import { peerManager } from "@/lib/peer";

interface CallWindowProps {
  peerId: string;
  peerAlias: string;
  onClose: () => void;
}

export function CallWindow({ peerId, peerAlias, onClose }: CallWindowProps) {
  const [isConnected, setIsConnected] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [callDuration, setCallDuration] = useState(0);
  const [callStatus, setCallStatus] = useState<"ringing" | "connecting" | "connected" | "ended">("ringing");
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);

  const startCall = useCallback(async () => {
    try {
      setCallStatus("connecting");
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      localStreamRef.current = stream;

      const pc = new RTCPeerConnection({
        iceServers: [
          { urls: "stun:stun.l.google.com:19302" },
          { urls: "stun:stun1.l.google.com:19302" },
        ],
      });
      pcRef.current = pc;

      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      pc.ontrack = (e) => {
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = e.streams[0];
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          setIsConnected(true);
          setCallStatus("connected");
          timerRef.current = setInterval(() => setCallDuration((d) => d + 1), 1000);
        } else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
          endCall();
        }
      };

      const channel = pc.createDataChannel("call-signal");
      channelRef.current = channel;

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      // Send offer via signaling
      const signalingChannel = (peerManager as any).ws;
      if (signalingChannel?.readyState === WebSocket.OPEN) {
        signalingChannel.send(JSON.stringify({
          type: "call-offer",
          to: peerId,
          from: peerManager.myPeerId,
          sdp: offer.sdp,
        }));
      }

      // Wait for answer
      const answerHandler = async (e: MessageEvent) => {
        try {
          const msg = JSON.parse(e.data);
          if (msg.type === "call-answer" && msg.from === peerId) {
            await pc.setRemoteDescription({ type: "answer", sdp: msg.sdp });
            signalingChannel.removeEventListener("message", answerHandler);
          }
          if (msg.type === "call-ice" && msg.from === peerId) {
            await pc.addIceCandidate(msg.candidate);
          }
        } catch { /* */ }
      };
      signalingChannel?.addEventListener("message", answerHandler);

    } catch (err) {
      console.error("Failed to start call:", err);
      setCallStatus("ended");
      onClose();
    }
  }, [peerId, onClose]);

  const endCall = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    setIsConnected(false);
    setCallStatus("ended");
    onClose();
  }, [onClose]);

  const toggleMute = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = !t.enabled;
      });
      setIsMuted((m) => !m);
    }
  }, []);

  const toggleSpeaker = useCallback(() => {
    setIsSpeakerOn((s) => !s);
  }, []);

  useEffect(() => {
    startCall();
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (localStreamRef.current) localStreamRef.current.getTracks().forEach((t) => t.stop());
      if (pcRef.current) pcRef.current.close();
    };
  }, []);

  const formatDuration = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, "0")}`;
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md">
      <audio ref={remoteAudioRef} autoPlay muted={!isSpeakerOn} />

      <div className="flex flex-col items-center gap-8">
        {/* Avatar + name */}
        <div className="flex flex-col items-center gap-3">
          <div className="w-24 h-24 rounded-full bg-primary/20 flex items-center justify-center">
            <span className="text-3xl font-bold text-primary">{peerAlias.charAt(0).toUpperCase()}</span>
          </div>
          <div className="text-center">
            <p className="text-lg font-semibold text-white">{peerAlias}</p>
            <p className="text-sm text-white/60">
              {callStatus === "ringing" && "Ringing..."}
              {callStatus === "connecting" && "Connecting..."}
              {callStatus === "connected" && formatDuration(callDuration)}
              {callStatus === "ended" && "Call ended"}
            </p>
          </div>
        </div>

        {/* Controls */}
        {callStatus === "connected" && (
          <div className="flex items-center gap-4">
            <button
              onClick={toggleMute}
              className={cn(
                "w-14 h-14 rounded-full flex items-center justify-center transition",
                isMuted ? "bg-red-500/20 text-red-400" : "bg-white/10 text-white hover:bg-white/20"
              )}
            >
              {isMuted ? <MicOff className="w-6 h-6" /> : <Mic className="w-6 h-6" />}
            </button>
            <button
              onClick={toggleSpeaker}
              className={cn(
                "w-14 h-14 rounded-full flex items-center justify-center transition",
                isSpeakerOn ? "bg-white/10 text-white hover:bg-white/20" : "bg-white/10 text-white/60"
              )}
            >
              {isSpeakerOn ? <Volume2 className="w-6 h-6" /> : <VolumeX className="w-6 h-6" />}
            </button>
          </div>
        )}

        {/* End call */}
        <button
          onClick={endCall}
          className="w-16 h-16 rounded-full bg-red-500 text-white flex items-center justify-center hover:bg-red-600 active:scale-95 transition"
        >
          <PhoneOff className="w-7 h-7" />
        </button>
      </div>
    </div>
  );
}
