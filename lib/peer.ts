import { logger } from "./logger"
import { generateId, encryptMessage, decryptMessage, encryptBinary, decryptBinary, importPublicKey, importSigningPublicKey, deriveSharedKey, encryptGroupKeyForMember, decryptGroupKeyForMember, exportPublicKeyRaw, signMessage, type KeyPair, type SigningKeyPair } from "./crypto"
import { saveMessage, getMessages, updateMessage, saveKnownPeer, getKnownPeers, saveGroup, getGroup, getGroups, saveGroupMessage, getGroupMessages, deleteGroupMessage, cleanupExpiredMessages, type StoredMessage } from "./history"
import { markReceived, isAlreadyReceived, cleanupExpiredDedupEntries } from "./dedup-store"
import { enqueueMessage, type QueuedMessage } from "./offline-queue"
import { getRatchetState, saveRatchetState, shouldRotate, incrementMessageCount, createInitialRatchetState, deriveRotationPayload } from "./key-rotation"

// Re-export crypto types for use in messenger-store
export type { KeyPair, SigningKeyPair } from "./crypto"

const SIGNAL_PORT = process.env.NEXT_PUBLIC_SIGNAL_PORT || "3001"
const SIGNAL_PROTOCOL = typeof window !== "undefined" && window.location.protocol === "https:" ? "wss" : "ws"
const SIGNAL_URL = process.env.NEXT_PUBLIC_SIGNAL_URL || `${SIGNAL_PROTOCOL}://localhost:${SIGNAL_PORT}/ws`
const CHUNK_SIZE = 16384

export interface PeerInfo {
  peerId: string
  alias: string
  publicKeyRaw: string
  online?: boolean
  lastSeen?: number
}

export interface ChatMessage {
  id: string
  peerId: string
  fromMe: boolean
  content: string
  type: "text" | "file" | "sticker" | "poll" | "location"
  fileName?: string
  fileSize?: number
  fileMimeType?: string
  fileDataUrl?: string
  timestamp: number
  status: "sent" | "delivered" | "read" | "failed" | "queued"
  isEdited?: boolean
  editedAt?: number
  isDeleted?: boolean
  deletedAt?: number
  replyTo?: {
    messageId: string
    content: string
    fromMe: boolean
    type?: "text" | "file" | "sticker" | "poll" | "location"
    fileName?: string
    fileDataUrl?: string
  }
  reactions?: Array<{ emoji: string; peerId: string; peerAlias: string }>
  forwardedFrom?: { peerId: string; alias?: string; originalPeerId?: string; originalTimestamp?: number }
  expiresAt?: number
  isForwarded?: boolean
  isPending?: boolean
  pendingContactRequest?: { fromPeerId: string; fromAlias: string; fromPublicKey: string }
}

export interface GroupInfo {
  id: string
  name: string
  creator: string
  members: string[]
  createdAt: number
  avatar?: string
}

export interface GroupMessage {
  id: string
  groupId: string
  fromPeerId: string
  fromAlias: string
  fromMe: boolean
  content: string
  type: "text" | "file" | "sticker" | "poll" | "location"
  fileName?: string
  fileMimeType?: string
  fileDataUrl?: string
  timestamp: number
  isEdited?: boolean
  editedAt?: number
  isDeleted?: boolean
  deletedAt?: number
}

interface FileTransferMeta {
  id: string
  type: "file-meta"
  fileName: string
  fileSize: number
  fileMimeType: string
  ts: number
}

type PeerEventType = "peers-updated" | "message" | "connection-state" | "file-progress" | "signal-state" | "typing" | "group-created" | "group-message" | "group-updated" | "contact-request" | "contact-response" | "contacts-list" | "pending-requests" | "message-pinned" | "message-unpinned" | "message-edited" | "message-deleted" | "profile-updated" | "groups-list" | "reaction" | "message-ack"
type Listener = (data: unknown) => void

function waitForBufferDrain(channel: RTCDataChannel): Promise<void> {
  if (channel.bufferedAmount <= channel.bufferedAmountLowThreshold) return Promise.resolve()
  return new Promise((resolve) => {
    channel.onbufferedamountlow = () => {
      channel.onbufferedamountlow = null
      resolve()
    }
  })
}

export class PeerManager {
  private ws: WebSocket | null = null
  private myId = ""
  private myAlias = ""
  private keyPair: KeyPair | null = null
  private signingKeyPair: SigningKeyPair | null = null
  private connections = new Map<string, RTCPeerConnection>()
  private channels = new Map<string, RTCDataChannel>()
  private sharedKeys = new Map<string, CryptoKey>()
  private groupKeys = new Map<string, CryptoKey>()
  private pendingIce = new Map<string, RTCIceCandidateInit[]>()
  private fileBuffers = new Map<string, { meta: FileTransferMeta; chunks: Uint8Array[]; received: number }>()
  private listeners = new Map<string, Set<Listener>>()
  private pingInterval: ReturnType<typeof setInterval> | null = null
  private dedupCleanupInterval: ReturnType<typeof setInterval> | null = null
  private expiredMsgCleanupInterval: ReturnType<typeof setInterval> | null = null
  private reconnectTimeout: ReturnType<typeof setTimeout> | null = null
  private reconnectDelay = 1000
  private destroyed = false
  private signalState: "disconnected" | "connecting" | "connected" | "error" = "disconnected"
  private authenticated = false  // Tracks challenge-response auth state
  private peers = new Map<string, { alias: string; publicKey: string; lastSeen: number }>()
  private pendingGroupInvites = new Map<string, Record<string, unknown>>()
  private receivedMessageIds = new Map<string, number>()
  private reconnectPeerIntervals = new Map<string, ReturnType<typeof setInterval>>()
  private _reconnectAttempts = 0

  on(event: PeerEventType, cb: Listener) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(cb)
  }

  off(event: PeerEventType, cb: Listener) {
    this.listeners.get(event)?.delete(cb)
  }

  private emit(event: PeerEventType, data: unknown) {
    this.listeners.get(event)?.forEach((cb) => cb(data))
  }

  get myPeerId() { return this.myId }
  get myPeerAlias() { return this.myAlias }
  get signalConnected() { return this.signalState === "connected" }
  get myPublicKey() { return this.keyPair?.publicKeyRaw || "" }

  async init(keyPair: KeyPair, signingKeyPair: SigningKeyPair, username?: string, peerId?: string) {
    this.keyPair = keyPair
    this.signingKeyPair = signingKeyPair
    this.myId = peerId || keyPair.publicKeyRaw
    this.myAlias = (username || keyPair.publicKeyRaw).startsWith("@") ? (username || keyPair.publicKeyRaw) : `@${username || keyPair.publicKeyRaw}`

    await this.loadKnownPeers()
    await this.loadGroupKeys()

    this.connectSignal()

    this.pingInterval = setInterval(() => {
      if (this.ws?.readyState === 1) {
        this.send({ type: "ping", peerId: this.myId })
      }
    }, 30_000)

    // Periodic cleanup of receivedMessageIds (keep last 5 min)
    this.dedupCleanupInterval = setInterval(() => {
      const cutoff = Date.now() - 5 * 60 * 1000
      for (const [id, ts] of this.receivedMessageIds.entries()) {
        if (ts < cutoff) this.receivedMessageIds.delete(id)
      }
    }, 60_000)

    // Periodic cleanup of expired messages
    this.expiredMsgCleanupInterval = setInterval(async () => {
      try { await cleanupExpiredMessages() } catch (err) {
        logger.error("peer", "expiredMsgCleanupInterval failed", err)
      }
    }, 5 * 60 * 1000)

    logger.info("peer", `Initialized as ${this.myAlias} (${this.myId.slice(0, 8)}...)`)
  }

  private async loadKnownPeers() {
    try {
      const known = await getKnownPeers()
      for (const kp of known) {
        this.peers.set(kp.peerId, { alias: kp.username, publicKey: kp.publicKeyRaw, lastSeen: kp.lastSeen })
      }
      this.emit("peers-updated", Array.from(this.peers.entries()).map(([peerId, p]) => ({ peerId, ...p })))
    } catch (err) {
      logger.error("peer", "Failed to load known peers", err)
    }
  }

  async loadGroupKeys(): Promise<void> {
    try {
      const groups = await getGroups()
      if (groups.length === 0) return

      let selfPubKey: CryptoKey | null = null

      // Try 1: Import from stored publicKeyRaw string
      try {
        selfPubKey = await importPublicKey(this.keyPair!.publicKeyRaw)
      } catch {
        // Try 2: Re-export from the CryptoKey object and re-import
        try {
          const exported = await crypto.subtle.exportKey("spki", this.keyPair!.publicKey)
          selfPubKey = await crypto.subtle.importKey(
            "spki",
            exported,
            { name: "ECDH", namedCurve: "P-256" },
            false,
            ["deriveKey"]
          )
          logger.info("peer", "loadGroupKeys: recovered self public key via re-export")
        } catch {
          // Try 3: Generate a temporary ECDH key just for group key loading
          try {
            const tempPair = await crypto.subtle.generateKey(
              { name: "ECDH", namedCurve: "P-256" },
              true,
              ["deriveKey", "deriveBits"]
            )
            selfPubKey = tempPair.publicKey
            logger.info("peer", "loadGroupKeys: using temporary ECDH key for group loading")
          } catch (finalErr) {
            logger.warn("peer", `loadGroupKeys: all key import attempts failed. Groups will work once peer connections are established. Error: ${finalErr instanceof Error ? finalErr.message : String(finalErr)}`)
            return
          }
        }
      }

      for (const group of groups) {
        if (group.encryptedGroupKey && group.creator !== this.myId) {
          const pairwiseKey = this.sharedKeys.get(group.creator)
          if (pairwiseKey) {
            try {
              const groupKey = await decryptGroupKeyForMember(group.encryptedGroupKey, pairwiseKey)
              this.groupKeys.set(group.id, groupKey)
            } catch (err) {
              logger.warn("peer", `Failed to decrypt group key for ${group.id}`, err)
            }
          }
        } else if (group.creator === this.myId && group.encryptedGroupKey) {
          const selfSharedKey = await deriveSharedKey(this.keyPair!.privateKey, selfPubKey!)
          try {
            const groupKey = await decryptGroupKeyForMember(group.encryptedGroupKey, selfSharedKey)
            this.groupKeys.set(group.id, groupKey)
          } catch (err) {
            logger.warn("peer", `Failed to decrypt own group key for ${group.id}`, err)
          }
        }
      }
    } catch (err) {
      // Non-fatal: group key loading failure should NEVER block app startup
      logger.error("peer", "Failed to load group keys (non-fatal, groups will work after peer connections)", err)
    }
  }

  // ── WebSocket signaling ─────────────────────────────────────────────────────

  private connectSignal() {
    if (this.ws) this.ws.close()
    this.signalState = "connecting"
    this.authenticated = false
    this.emit("signal-state", this.signalState)

    const ws = new WebSocket(SIGNAL_URL)
    this.ws = ws

    ws.onopen = () => {
      this.signalState = "connected"
      this.emit("signal-state", "connected")
      this._reconnectAttempts = 0
      this.reconnectDelay = 1000
      logger.info("peer", "Connected to signal server, sending join...")
      this.send({
        type: "join",
        peerId: this.myId,
        alias: this.myAlias,
        // Send ECDSA signing public key for challenge-response verification
        publicKey: this.signingKeyPair!.publicKeyRaw,
      })
    }

    ws.onclose = () => {
      if (this.destroyed) return
      this.signalState = "disconnected"
      this.authenticated = false
      this.emit("signal-state", "disconnected")
      logger.warn("peer", "Signal server disconnected, reconnecting...")
      this.scheduleReconnect()
    }

    ws.onerror = () => {
      this.signalState = "error"
      this.emit("signal-state", "error")
    }

    ws.onmessage = async (e) => {
      try {
        const msg = JSON.parse(e.data as string)

        // ── Challenge-response: intercept before handleSignal ──────────
        if (msg.type === "challenge") {
          const { nonce } = msg as { nonce: string }
          logger.info("peer", "Received challenge from server, signing...")
          try {
            // Use ECDSA signing key, NOT ECDH key
            const signature = await signMessage(this.signingKeyPair!.privateKey, nonce)
            this.send({ type: "challenge-response", signature })
            logger.info("peer", "Challenge response sent, awaiting authentication...")
          } catch (err) {
            logger.error("peer", "Failed to sign challenge:", err)
            ws.close(1008, "Challenge signing failed")
          }
          return  // Don't pass to handleSignal
        }

        logger.info("peer", `>>> ws.onmessage received, type: ${msg.type}, from: ${msg.from || 'N/A'}`)
        this.handleSignal(msg)
      } catch (err) {
        logger.error("peer", "Failed to parse signal message", err)
      }
    }
  }

  private scheduleReconnect() {
    if (this.destroyed) return
    const delay = Math.min(this.reconnectDelay, 30_000) + Math.random() * 2000
    this.reconnectDelay *= 2
    this._reconnectAttempts++
    this.reconnectTimeout = setTimeout(() => {
      this.connectSignal()
    }, delay)
  }

  private send(data: Record<string, unknown>) {
    if (this.ws?.readyState === 1) {
      this.ws.send(JSON.stringify(data))
    }
  }

  sendSignal(data: Record<string, unknown>) {
    this.send(data)
  }

  // ── Handle server → client signals ─────────────────────────────────────────

  private handleSignal(msg: Record<string, unknown>) {
    switch (msg.type) {
      case "peers": {
        const peerList = (msg.peers as Array<{ peerId: string; alias: string; publicKey: string }>) || []
        for (const p of peerList) {
          if (p.peerId !== this.myId) {
            this.peers.set(p.peerId, { alias: p.alias, publicKey: p.publicKey, lastSeen: Date.now() })
          }
        }
        this.emit("peers-updated", Array.from(this.peers.entries()).map(([peerId, p]) => ({ peerId, ...p })))
        break
      }

      case "my-contacts": {
        const contacts = (msg.contacts as Array<{ peerId: string; alias: string; publicKey: string; online?: boolean }>) || []
        for (const c of contacts) {
          if (c.peerId !== this.myId) {
            this.peers.set(c.peerId, { alias: c.alias, publicKey: c.publicKey, lastSeen: Date.now() })
          }
        }
        this.emit("contacts-list", contacts)
        break
      }

      case "my-groups": {
        const groups = (msg.groups as Array<{ id: string; name: string; members: string[]; ownerPeerId: string }>) || []
        this.emit("groups-list", groups)
        break
      }

      case "join": {
        const { peerId, alias, publicKey } = msg as { peerId: string; alias: string; publicKey: string }
        if (peerId !== this.myId) {
          this.peers.set(peerId, { alias, publicKey, lastSeen: Date.now() })
          this.emit("peers-updated", Array.from(this.peers.entries()).map(([pid, p]) => ({ peerId: pid, ...p })))
        }
        break
      }

      case "leave": {
        const { peerId } = msg as { peerId: string }
        this.peers.delete(peerId)
        this.emit("peers-updated", Array.from(this.peers.entries()).map(([pid, p]) => ({ peerId: pid, ...p })))
        break
      }

      case "offer":
      case "answer": {
        const { from, sdp } = msg as { from: string; sdp: RTCSessionDescriptionInit }
        this.handleSdp(from, sdp)
        break
      }

      case "ice-candidate": {
        const { from, candidate } = msg as { from: string; candidate: RTCIceCandidateInit }
        this.handleIce(from, candidate)
        break
      }

      case "pong": {
        const { peerId } = msg as { peerId: string }
        if (this.peers.has(peerId)) {
          this.peers.set(peerId, { ...this.peers.get(peerId)!, lastSeen: Date.now() })
        }
        break
      }

      case "profile-updated": {
        const { peerId, avatar, displayName, updatedAt } = msg as { peerId: string; avatar?: string; displayName?: string; updatedAt: number }
        logger.info("peer", `Profile update received from ${peerId}`)
        this.emit("profile-updated", { peerId, avatar, displayName, updatedAt })
        break
      }

      case "typing": {
        const { from, isTyping } = msg as { from: string; isTyping: boolean }
        this.emit("typing", { peerId: from, isTyping })
        break
      }

      case "reaction": {
        const { peerId, messageId, emoji, peerAlias, action } = msg as { peerId: string; messageId: string; emoji: string; peerAlias: string; action: "add" | "remove" }
        this.emit("reaction", { peerId, messageId, emoji, peerAlias, action })
        break
      }

      case "ack":
      case "message-ack": {
        const { messageId, status } = msg as { messageId?: string; status?: "delivered" | "read" }
        if (messageId && status) {
          logger.info("peer", `>>> handleSignal: ack received for message ${messageId.slice(0,8)}..., status: ${status}`)
          this.emit("message-ack", { messageId, status })
        }
        break
      }

      case "contact-request": {
        const { from, alias, publicKey, message } = msg as { from: string; alias: string; publicKey: string; message: string }
        logger.info("peer", `>>> handleSignal: contact-request from ${from} (${alias}), publicKey length: ${publicKey.length}`)
        this.peers.set(from, { alias, publicKey, lastSeen: Date.now() })
        logger.info("peer", `>>> peer added to this.peers, map size: ${this.peers.size}`)
        import("./history").then(({ saveKnownPeer }) => {
          saveKnownPeer({ peerId: from, username: alias, publicKeyRaw: publicKey, lastSeen: Date.now() })
          logger.info("peer", `>>> saveKnownPeer completed for ${from}`)
        })
        this.emit("contact-request", { fromPeerId: from, fromAlias: alias, fromPublicKey: publicKey, message })
        logger.info("peer", `>>> emitted contact-request event`)
        break
      }

      case "contact-response": {
        const { from, status, alias, publicKey } = msg as { from: string; status: "accepted" | "declined"; alias?: string; publicKey?: string }
        if (status === "accepted" && alias && publicKey) {
          this.peers.set(from, { alias, publicKey, lastSeen: Date.now() })
          // Auto-save to IndexedDB for persistent storage
          import("./history").then(({ saveKnownPeer }) => {
            saveKnownPeer({ peerId: from, username: alias, publicKeyRaw: publicKey, lastSeen: Date.now() })
            logger.info("peer", `>>> Auto-saved accepted contact ${from} to IndexedDB`)
          })
          // Auto-connect to the accepted peer
          this.connectTo(from)
        }
        this.emit("contact-response", { from, status, alias, publicKey })
        break
      }

      case "my-contacts": {
        const contacts = (msg.contacts as Array<{ peerId: string; alias: string; publicKey: string; online: boolean }>) || []
        this.emit("contacts-list", contacts)
        break
      }

      case "pending-requests": {
        const requests = (msg.requests as Array<{ id: number; fromPeerId: string; fromAlias: string; fromPublicKey: string; toPeerId: string; status: string }>) || []
        this.emit("pending-requests", requests)
        break
      }

      case "error": {
        const { message } = msg as { message: string }
        logger.error("peer", `Server error: ${message}`)
        // If authentication failed, the server will close the connection
        // Log it clearly for debugging
        if (message?.includes("Authentication failed") || message?.includes("Invalid public key")) {
          logger.error("peer", "Authentication failed — check identity key pair consistency")
        }
        break
      }
    }
  }

  // ── Peer registry ─────────────────────────────────────────────────────────

  getPeerList() {
    return Array.from(this.peers.entries()).map(([peerId, p]) => ({ peerId, ...p }))
  }

  // ── WebRTC connection ──────────────────────────────────────────────────────

  private getRtcConfig(): RTCConfiguration {
    const config: RTCConfiguration = {
      iceServers: [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
        { urls: "stun:stun2.l.google.com:19302" },
        { urls: "stun:stun3.l.google.com:19302" },
      ],
    }
    const turnUrl = process.env.NEXT_PUBLIC_TURN_URL
    const turnUser = process.env.NEXT_PUBLIC_TURN_USER
    const turnPass = process.env.NEXT_PUBLIC_TURN_PASS
    if (turnUrl && turnUser && turnPass) {
      config.iceServers!.push({ urls: turnUrl, username: turnUser, credential: turnPass })
    }
    return config
  }

  async connectTo(peerId: string) {
    if (this.connections.has(peerId)) {
      const existing = this.connections.get(peerId)
      const connState = existing?.connectionState
      const sigState = existing?.signalingState

      // Don't reconnect if already connected or actively negotiating
      if (connState === "connected") {
        logger.info("peer", `connectTo(${peerId}): already connected, skipping`)
        return
      }
      if (connState === "connecting" && (sigState === "have-local-offer" || sigState === "have-remote-offer")) {
        logger.info("peer", `connectTo(${peerId}): already negotiating (state=${sigState}), skipping`)
        return
      }

      // Don't close a PC that's already negotiating a remote offer (glare scenario)
      if (sigState === "have-remote-offer") {
        logger.info("peer", `connectTo(${peerId}): already processing remote offer, skipping`)
        return
      }

      logger.info("peer", `connectTo(${peerId}): closing existing connection (connState=${connState}, sigState=${sigState})`)
      if (existing) {
        existing.onconnectionstatechange = null
        existing.onicecandidate = null
        existing.close()
        this.connections.delete(peerId)
        this.channels.delete(peerId)
        this.sharedKeys.delete(peerId)
      }
    }

    // GLARE NOTE: If both peers call connectTo() at the same time, both create offers.
    // When the remote offer arrives while we already have a local offer,
    // handleSdp() will rollback our offer and accept theirs.
    // This is the standard WebRTC glare resolution via "rollback".

    logger.info("peer", `connectTo(${peerId}): creating new RTCPeerConnection`)
    this.emit("connection-state", { peerId, state: "connecting" })

    const pc = new RTCPeerConnection(this.getRtcConfig())
    this.connections.set(peerId, pc)

    const channel = pc.createDataChannel("messages", { ordered: true })
    this.setupChannel(peerId, channel)

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.send({ type: "ice-candidate", to: peerId, from: this.myId, candidate: e.candidate })
      }
    }

    pc.onconnectionstatechange = () => {
      const state = pc.connectionState
      logger.info("peer", `onconnectionstatechange for ${peerId} (outgoing): ${state}`)
      if (state === "connected") {
        this.stopPeerReconnect(peerId)
        this.emit("connection-state", { peerId, state: "connected" })
        this.sendPendingGroupInvites(peerId)
      } else if (state === "failed" || state === "closed") {
        this.connections.delete(peerId)
        this.channels.delete(peerId)
        this.sharedKeys.delete(peerId)
        this.emit("connection-state", { peerId, state: state === "failed" ? "failed" : "disconnected" })
        this.startPeerReconnect(peerId)
      } else if (state === "disconnected") {
        this.startPeerReconnect(peerId)
      }
    }

    const offer = await pc.createOffer()
    await pc.setLocalDescription(offer)
    this.send({ type: "offer", to: peerId, from: this.myId, sdp: offer })
  }

  private async handleSdp(from: string, sdp: RTCSessionDescriptionInit) {
    let pc: RTCPeerConnection | undefined = this.connections.get(from)

    // If we already have a connected connection, ignore stale signaling
    if (pc && pc.connectionState === "connected") {
      logger.info("peer", `handleSdp(${from}): already connected, ignoring ${sdp.type}`)
      return
    }

    // GLARE DETECTION: We have a local offer AND receive a remote offer.
    // Both peers sent offers simultaneously. Resolve by peerId comparison:
    //   - Higher peerId = winner (keeps their offer, waits for answer)
    //   - Lower peerId = loser  (closes their PC, accepts winner's offer, sends answer)
    if (pc && sdp.type === "offer" && pc.signalingState === "have-local-offer") {
      logger.info("peer", `Glare with ${from}: myId=${this.myId.slice(0,8)}... peerId=${from.slice(0,8)}...`)

      if (this.myId < from) {
        // I lost — close my PC and accept the remote offer
        logger.info("peer", `Glare: I lost, accepting remote offer from ${from.slice(0,8)}...`)
        pc.onconnectionstatechange = null
        pc.onicecandidate = null
        pc.ondatachannel = null
        pc.close()
        this.connections.delete(from)
        this.channels.delete(from)
        this.sharedKeys.delete(from)
        pc = undefined
      } else {
        // I won — keep my offer, ignore remote offer, wait for answer
        logger.info("peer", `Glare: I won, keeping my offer, ignoring remote offer from ${from.slice(0,8)}...`)
        return
      }
    }

    // Discard stale answers (answer to rolled-back offer)
    if (pc && sdp.type === "answer" && pc.signalingState !== "have-local-offer") {
      logger.warn("peer", `Discarding stale answer from ${from}: signalingState is "${pc.signalingState}"`)
      return
    }

    if (!pc) {
      // Create fresh PC to accept remote offer
      pc = new RTCPeerConnection(this.getRtcConfig())
      this.connections.set(from, pc)

      pc.ondatachannel = (e) => {
        logger.info("peer", `ondatachannel from ${from}: label=${e.channel.label} id=${e.channel.id}`)
        this.setupChannel(from, e.channel)
      }

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          this.send({ type: "ice-candidate", to: from, from: this.myId, candidate: e.candidate })
        }
      }

      pc.onconnectionstatechange = () => {
        const state = pc!.connectionState
        logger.info("peer", `onconnectionstatechange for ${from}: ${state}`)
        if (state === "connected") {
          this.stopPeerReconnect(from)
          this.emit("connection-state", { peerId: from, state: "connected" })
          this.sendPendingGroupInvites(from)
        } else if (state === "failed" || state === "closed") {
          this.connections.delete(from)
          this.channels.delete(from)
          this.sharedKeys.delete(from)
          this.emit("connection-state", { peerId: from, state: state === "failed" ? "failed" : "disconnected" })
          this.startPeerReconnect(from)
        } else if (state === "disconnected") {
          this.startPeerReconnect(from)
        }
      }

      const pending = this.pendingIce.get(from)
      if (pending) {
        for (const c of pending) {
          try { await pc.addIceCandidate(c) } catch (err) {
            logger.error("peer", `Failed to add pending ICE candidate for ${from}`, err)
          }
        }
        this.pendingIce.delete(from)
      }
    }

    if (sdp.type === "offer") {
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp))
        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        this.send({ type: "answer", to: from, from: this.myId, sdp: answer })
        logger.info("peer", `Accepted offer from ${from}, sent answer`)
      } catch (err) {
        logger.warn("peer", `Failed to process offer from ${from}:`, err)
        this.connections.delete(from)
        pc.close()
      }
    } else if (sdp.type === "answer") {
      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp))
        logger.info("peer", `Accepted answer from ${from}`)
      } catch (err) {
        logger.warn("peer", `Failed to process answer from ${from}:`, err)
        this.connections.delete(from)
        pc.close()
      }
    }
  }

  private async handleIce(from: string, candidate: RTCIceCandidateInit) {
    const pc = this.connections.get(from)
    if (pc?.remoteDescription) {
      try { await pc.addIceCandidate(candidate) } catch (err) {
        logger.error("peer", `Failed to add ICE candidate from ${from}`, err)
      }
    } else {
      const pending = this.pendingIce.get(from) || []
      pending.push(candidate)
      this.pendingIce.set(from, pending)
    }
  }

  private setupChannel(peerId: string, channel: RTCDataChannel) {
    channel.binaryType = "arraybuffer"
    const channelLabel = channel.id !== null ? `#${channel.id}` : 'pending'
    logger.info("peer", `setupChannel: ${peerId} channel=${channelLabel} label=${channel.label} negotiated=${channel.negotiated}`)
    this.channels.set(peerId, channel)

    // RAW debug logging
    channel.onmessage = (e) => {
      const rawData = typeof e.data === 'string' ? e.data.slice(0, 100) : `[binary ${e.data.byteLength} bytes]`
      logger.info("peer", `RAW message received on channel ${channelLabel} from ${peerId}: ${rawData}`)
    }

    channel.onopen = async () => {
      logger.info("peer", `Channel OPENED: ${peerId} channel=${channelLabel} id=${channel.id} readyState=${channel.readyState}`)
      this.emit("connection-state", { peerId, state: "connected" })

      try {
        let peerInfo = this.peers.get(peerId)
        if (!peerInfo) {
          logger.warn("peer", `Peer ${peerId} not in in-memory map, waiting for contact-request...`)
          // Wait up to 5 seconds for the contact-request to arrive
          for (let i = 0; i < 50; i++) {
            await new Promise(r => setTimeout(r, 100))
            peerInfo = this.peers.get(peerId)
            if (peerInfo) break
          }
        }
        if (!peerInfo) {
          logger.warn("peer", `Peer ${peerId} still not in map, checking IndexedDB...`)
          const { getKnownPeers } = await import("./history")
          const known = await getKnownPeers()
          const kp = known.find(k => k.peerId === peerId)
          if (kp && kp.publicKeyRaw) {
            peerInfo = { alias: kp.username, publicKey: kp.publicKeyRaw, lastSeen: kp.lastSeen }
            this.peers.set(peerId, peerInfo)
            logger.info("peer", `Restored peer ${peerId} from IndexedDB`)
          } else {
            logger.error("peer", `No peer info found for ${peerId} in memory or IndexedDB, cannot establish shared key`)
            return
          }
        }
        if (!peerInfo.publicKey) {
          logger.warn("peer", `Peer ${peerId} has no publicKey yet (pending contact), skipping shared key setup`)
          return
        }
        const peerPubKey = await importPublicKey(peerInfo.publicKey)
        const sharedKey = await deriveSharedKey(this.keyPair!.privateKey, peerPubKey)
        this.sharedKeys.set(peerId, sharedKey)
        logger.info("peer", `Shared key established for ${peerId}`)
        await this.sendHistorySync(peerId)
      } catch (err) {
        logger.error("peer", "Failed to establish shared key", err)
      }
    }

    channel.onclose = () => {
      for (const [key] of this.fileBuffers.entries()) {
        if (key.startsWith(`${peerId}-`)) this.fileBuffers.delete(key)
      }
      this.emit("connection-state", { peerId, state: "disconnected" })
    }

    channel.onmessage = async (e) => {
      try {
        const data = e.data
        if (typeof data === "string") {
          const raw = JSON.parse(data)
          if (raw.type === "file-meta") {
            const meta = raw as FileTransferMeta
            this.fileBuffers.set(`${peerId}-${meta.id}`, { meta, chunks: [], received: 0 })
            return
          }
          if (raw.type === "file-done") {
            const bufKey = `${peerId}-${raw.id}`
            const buf = this.fileBuffers.get(bufKey)
            if (!buf) return
            const totalLength = buf.chunks.reduce((sum, c) => sum + c.byteLength, 0)
            const combined = new Uint8Array(totalLength)
            let offset = 0
            for (const chunk of buf.chunks) {
              combined.set(chunk, offset)
              offset += chunk.byteLength
            }
            this.fileBuffers.delete(bufKey)

            const sharedKey = this.sharedKeys.get(peerId)
            if (!sharedKey) return
            const decrypted = await decryptBinary(sharedKey, combined.buffer.slice(combined.byteOffset, combined.byteOffset + combined.byteLength))
            const blob = new Blob([decrypted], { type: buf.meta.fileMimeType })

            // Convert blob to data URL for persistent storage (blob URLs expire on reload)
            const fileDataUrl = await new Promise<string>((resolve) => {
              const reader = new FileReader()
              reader.onloadend = () => resolve(reader.result as string)
              reader.readAsDataURL(blob)
            })

            const msg: ChatMessage = {
              id: raw.id, peerId, fromMe: false, content: buf.meta.fileName,
              type: "file", fileName: buf.meta.fileName, fileSize: buf.meta.fileSize,
              fileMimeType: buf.meta.fileMimeType, fileDataUrl, timestamp: buf.meta.ts,
              status: "delivered",
            }
            await saveMessage(msg as StoredMessage)
            this.emit("message", msg)

            // Clear progress indicator
            this.emit("file-progress", { peerId, progress: -1, id: raw.id })
            return
          }
          if (raw.type === "file-progress") {
            this.emit("file-progress", { peerId, progress: raw.progress, id: raw.id })
            return
          }
          if (raw.type === "typing") {
            this.emit("typing", { peerId, isTyping: raw.isTyping })
            return
          }

          if (raw.type === "msg") {
            const key = this.sharedKeys.get(peerId)
            if (!key) {
              logger.error("peer", `No shared key for ${peerId} — cannot decrypt incoming message`)
              return
            }
            const msgId = raw.id as string
            logger.info("peer", `Processing incoming message ${msgId.slice(0, 8)}... from ${peerId}`)

            // ATOMIC dedup: check in-memory first (synchronous, no race in single-threaded JS)
            if (this.receivedMessageIds.has(msgId)) {
              logger.info("peer", `Message ${msgId.slice(0, 8)}... duplicate (in-memory), skipping`)
              return
            }

            // Set immediately as a "lock" BEFORE any async calls to prevent race condition
            this.receivedMessageIds.set(msgId, Date.now())

            // Now check persistent store (other tabs/sessions)
            const alreadyReceived = await isAlreadyReceived(msgId)
            if (alreadyReceived) {
              this.receivedMessageIds.delete(msgId) // Release the lock
              logger.info("peer", `Message ${msgId.slice(0, 8)}... duplicate (persistent store), skipping`)
              return
            }

            // Mark as received in persistent store
            await markReceived(msgId)
            const plaintext = await decryptMessage(key, raw.payload as string)

            let replyToContent: { messageId: string; content: string; fromMe: boolean; type?: "text" | "file" | "sticker" | "poll" | "location"; fileName?: string; fileDataUrl?: string } | undefined
            if (raw.replyTo) {
              const msgs = await getMessages(peerId)
              const replyMsg = msgs.find(m => m.id === raw.replyTo)
              if (replyMsg) {
                replyToContent = { messageId: replyMsg.id, content: replyMsg.content, fromMe: replyMsg.fromMe, type: replyMsg.type, fileName: replyMsg.fileName, fileDataUrl: replyMsg.fileDataUrl }
              }
            }

            const expiresAt = raw.expiresAt as number | undefined
            const msg: ChatMessage = {
              id: raw.id, peerId, fromMe: false, content: plaintext,
              type: "text", timestamp: raw.ts, status: "delivered",
              replyTo: replyToContent, expiresAt,
            }
            await saveMessage(msg as StoredMessage)
            this.emit("message", msg)
            this.send({ type: "ack", to: peerId, id: raw.id, status: "delivered" as const })
            logger.info("peer", `Sent delivered ack for message ${raw.id.slice(0,8)}... to ${peerId}`)

            // Schedule local auto-delete for self-destructing messages
            if (expiresAt) {
              setTimeout(async () => {
                await updateMessage(msgId, { isDeleted: true, content: '', deletedAt: Date.now() })
                this.emit("message-deleted", { messageId: msgId, peerId })
              }, expiresAt - raw.ts)
            }
            return
          }

          if (raw.type === "group-msg") {
            await this.handleGroupMessage(peerId, raw)
            return
          }

          if (raw.type === "group-invite") {
            await this.handleGroupInvite(raw)
            return
          }

          if (raw.type === "group-member-joined" || raw.type === "group-member-left") {
            const { groupId } = raw as { groupId: string }
            this.emit("group-updated", { id: groupId })
            return
          }

          if (raw.type === "message-pinned") {
            this.emit("message-pinned", { peerId, ...raw })
            return
          }
          if (raw.type === "message-unpinned") {
            this.emit("message-unpinned", { peerId, ...raw })
            return
          }
          if (raw.type === "message-edited") {
            const { messageId, payload, editedAt } = raw as { messageId: string; payload: string; editedAt: number }
            const key = this.sharedKeys.get(peerId)
            if (key && payload) {
              decryptMessage(key, payload).then((newContent) => {
                // Check if newContent is a JSON command (from old format) or plain text
                let content = newContent
                try {
                  const cmd = JSON.parse(newContent)
                  if (cmd.newContent) content = cmd.newContent
                } catch { /* plain text */ }
                this.emit("message-edited", { peerId, messageId, newContent: content, editedAt })
              }).catch(() => {
                // Fallback: emit as-is if decryption fails
                this.emit("message-edited", { peerId, messageId, newContent: "", editedAt })
              })
            } else {
              // Already has newContent from local emit
              this.emit("message-edited", { peerId, ...raw })
            }
            return
          }
          if (raw.type === "message-deleted") {
            this.emit("message-deleted", { peerId, ...raw })
            return
          }
        } else {
          const buffer = data as ArrayBuffer
          if (buffer.byteLength < 36) return
          const fileId = new TextDecoder().decode(new Uint8Array(buffer.slice(0, 36))).replace(/\0/g, "")
          const bufKey = `${peerId}-${fileId}`
          const buf = this.fileBuffers.get(bufKey)
          if (!buf) return
          const chunk = new Uint8Array(buffer.slice(36))
          buf.chunks.push(chunk)
          buf.received += chunk.byteLength
          const progress = buf.received / buf.meta.fileSize // 0.0 to 1.0
          this.emit("file-progress", { peerId, progress, id: fileId })
        }
      } catch (err) {
        logger.error("peer", "Channel message error", err)
      }
    }
  }

  // ── History sync ───────────────────────────────────────────────────────────

  private async sendHistorySync(peerId: string) {
    const channel = this.channels.get(peerId)
    const key = this.sharedKeys.get(peerId)
    if (!channel || channel.readyState !== "open" || !key) return

    try {
      const msgs = await getMessages(peerId)
      const historyMsgs = msgs.filter(m => m.type === "text" || m.type === "file")
      for (const m of historyMsgs) {
        const encrypted = await encryptMessage(key, m.content)
        channel.send(JSON.stringify({ type: "history-msg", id: m.id, payload: encrypted, ts: m.timestamp, fromMe: m.fromMe, msgType: m.type, fileName: m.fileName, replyTo: m.replyTo?.messageId }))
      }
      channel.send(JSON.stringify({ type: "history-done" }))
    } catch (err) {
      logger.error("peer", "History sync failed", err)
    }
  }

  private async handleHistoryMsg(peerId: string, raw: Record<string, unknown>) {
    const key = this.sharedKeys.get(peerId)
    if (!key) return
    try {
      const plaintext = await decryptMessage(key, raw.payload as string)
      let replyToContent: { messageId: string; content: string; fromMe: boolean; type?: "text" | "file" | "sticker" | "poll" | "location"; fileName?: string; fileDataUrl?: string } | undefined
      if (raw.replyTo) {
        const msgs = await getMessages(peerId)
        const replyMsg = msgs.find(m => m.id === raw.replyTo)
        if (replyMsg) {
          replyToContent = { messageId: replyMsg.id, content: replyMsg.content, fromMe: replyMsg.fromMe, type: replyMsg.type, fileName: replyMsg.fileName, fileDataUrl: replyMsg.fileDataUrl }
        }
      }
      const msg: ChatMessage = {
        id: raw.id as string, peerId, fromMe: false, content: plaintext,
        type: (raw.type as "text" | "file") || "text", timestamp: raw.ts as number,
        status: "delivered", replyTo: replyToContent,
        fileName: raw.fileName as string | undefined,
      }
      await saveMessage(msg as StoredMessage)
      this.emit("message", msg)
    } catch (err) {
      logger.error("peer", `Failed to decrypt history message from ${peerId}`, err)
    }
  }

  // ── Messaging ──────────────────────────────────────────────────────────────

  /** Send read receipt for all unread messages from a peer */
  sendReadReceipt(peerId: string, messageIds: string[]) {
    for (const msgId of messageIds) {
      this.send({ type: "ack", to: peerId, id: msgId, status: "read" as const })
      logger.info("peer", `Sent read receipt for message ${msgId.slice(0,8)}... to ${peerId}`)
    }
    logger.info("peer", `Sent ${messageIds.length} read receipts to ${peerId}`)
  }

  async sendMessage(peerId: string, content: string, replyToId?: string, expiresAt?: number): Promise<ChatMessage | null> {
    const channel = this.channels.get(peerId)
    let key = this.sharedKeys.get(peerId)
    if (!key) return null

    let ratchetState = await getRatchetState(peerId)
    if (!ratchetState) {
      ratchetState = createInitialRatchetState(peerId)
    }
    ratchetState = incrementMessageCount(ratchetState)

    if (shouldRotate(ratchetState) && this.keyPair) {
      const peerInfo = this.peers.get(peerId)
      if (peerInfo) {
        try {
          const rotatedKey = await deriveRotationPayload(this.keyPair.privateKey, peerInfo.publicKey, ratchetState.generation + 1)
          key = rotatedKey
          this.sharedKeys.set(peerId, rotatedKey)
          ratchetState.generation += 1
          ratchetState.messageCount = 0
          ratchetState.lastRotation = Date.now()
        } catch (err) {
          // Key rotation failed — fallback to the original shared key
          // This happens if the key pair was generated before deriveBits was added.
          // User needs to re-register for full key rotation support.
          logger.warn("peer", `Key rotation failed for ${peerId} (falling back to base key). Re-register for full forward secrecy support.`, err)
          // Reset rotation state so we don't retry on every message
          ratchetState.generation = 0
          ratchetState.messageCount = 0
          ratchetState.lastRotation = Date.now() + 365 * 24 * 60 * 60 * 1000 // far future
        }
      }
    }
    await saveRatchetState(ratchetState)

    if (!channel || channel.readyState !== "open") {
      const id = generateId()
      const queued: QueuedMessage = { id, peerId, payload: JSON.stringify({ type: "msg", content, replyToId, expiresAt }), timestamp: Date.now(), attempts: 0 }
      await enqueueMessage(queued)
      logger.warn("peer", `Channel to ${peerId} not open (state: ${channel?.readyState}), message queued`)
      return { id, peerId, fromMe: true, content, type: "text", timestamp: Date.now(), status: "sent" }
    }

    const id = generateId()
    const ts = Date.now()
    const encrypted = await encryptMessage(key, content)

    let replyToContent: { messageId: string; content: string; fromMe: boolean; type?: "text" | "file" | "sticker" | "poll" | "location"; fileName?: string; fileDataUrl?: string } | undefined
    if (replyToId) {
      const msgs = await getMessages(peerId)
      const replyMsg = msgs.find(m => m.id === replyToId)
      if (replyMsg) {
        replyToContent = { messageId: replyMsg.id, content: replyMsg.content, fromMe: replyMsg.fromMe, type: replyMsg.type, fileName: replyMsg.fileName, fileDataUrl: replyMsg.fileDataUrl }
      }
    }

    try {
      const msgStr = JSON.stringify({ type: "msg", id, payload: encrypted, ts, replyTo: replyToId, expiresAt })
      logger.info("peer", `SEND via channel to ${peerId}: channel.readyState=${channel.readyState}, channel.id=${channel.id}, msgLen=${msgStr.length}`)
      channel.send(msgStr)
      logger.info("peer", `Message ${id.slice(0, 8)}... sent to ${peerId}`)
    } catch (err) {
      logger.error("peer", `Failed to send message to ${peerId}:`, err)
      // Queue the message for retry
      const queued: QueuedMessage = { id, peerId, payload: JSON.stringify({ type: "msg", content, replyToId, expiresAt }), timestamp: Date.now(), attempts: 0 }
      await enqueueMessage(queued)
      return { id, peerId, fromMe: true, content, type: "text", timestamp: ts, status: "sent" }
    }

    const msg: ChatMessage = {
      id, peerId, fromMe: true, content, type: "text", timestamp: ts,
      status: "sent", replyTo: replyToContent, expiresAt,
    }
    await saveMessage(msg as StoredMessage)
    this.emit("message", msg)

    if (expiresAt) {
      setTimeout(async () => {
        await updateMessage(id, { isDeleted: true, content: '', deletedAt: Date.now() })
        this.emit("message-deleted", { messageId: id, peerId })
      }, expiresAt - ts)
    }

    return msg
  }

  async sendFile(peerId: string, file: File, replyToId?: string): Promise<ChatMessage | null> {
    const channel = this.channels.get(peerId)
    const sharedKey = this.sharedKeys.get(peerId)
    if (!channel || channel.readyState !== "open" || !sharedKey) return null

    const id = generateId()
    const ts = Date.now()
    const raw = await file.arrayBuffer()
    const encrypted = await encryptBinary(sharedKey, raw)

    let replyToContent: { messageId: string; content: string; fromMe: boolean; type?: "text" | "file" | "sticker" | "poll" | "location"; fileName?: string; fileDataUrl?: string } | undefined
    if (replyToId) {
      const msgs = await getMessages(peerId)
      const replyMsg = msgs.find(m => m.id === replyToId)
      if (replyMsg) {
        replyToContent = { messageId: replyMsg.id, content: replyMsg.content, fromMe: replyMsg.fromMe, type: replyMsg.type, fileName: replyMsg.fileName, fileDataUrl: replyMsg.fileDataUrl }
      }
    }

    const meta: FileTransferMeta = {
      id, type: "file-meta", fileName: file.name, fileSize: encrypted.byteLength,
      fileMimeType: file.type, ts,
    }
    channel.send(JSON.stringify(meta))

    const idBytes = new TextEncoder().encode(id.padEnd(36, "\0"))
    const encArr = new Uint8Array(encrypted)
    let offset = 0
    while (offset < encArr.byteLength) {
      await waitForBufferDrain(channel)
      const slice = encArr.slice(offset, offset + CHUNK_SIZE)
      const packet = new Uint8Array(36 + slice.byteLength)
      packet.set(idBytes, 0)
      packet.set(slice, 36)
      channel.send(packet.buffer)
      offset += CHUNK_SIZE
      // Emit progress for sender (0.0 to 1.0, capped at 1.0)
      const progress = Math.min(offset / encArr.byteLength, 1.0)
      this.emit("file-progress", { peerId, progress, id })
    }
    channel.send(JSON.stringify({ type: "file-done", id }))

    // Convert file to data URL for persistent storage (blob URLs expire on reload)
    const fileDataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader()
      reader.onloadend = () => resolve(reader.result as string)
      reader.readAsDataURL(file)
    })

    const msg: ChatMessage = {
      id, peerId, fromMe: true, content: file.name, type: "file",
      fileName: file.name, fileSize: file.size, fileMimeType: file.type,
      fileDataUrl, timestamp: ts, status: "sent", replyTo: replyToContent,
    }
    await saveMessage(msg as StoredMessage)
    this.emit("message", msg)

    // Clear progress after a short delay
    setTimeout(() => {
      this.emit("file-progress", { peerId, progress: -1, id })
    }, 500)

    return msg
  }

  // ── Group messaging ────────────────────────────────────────────────────────

  async sendGroupText(groupId: string, text: string): Promise<GroupMessage | null> {
    const groupKey = this.groupKeys.get(groupId)
    if (!groupKey) return null
    const group = await getGroup(groupId)
    if (!group) return null

    const id = generateId()
    const ts = Date.now()
    const encrypted = await encryptMessage(groupKey, text)

    const msg: GroupMessage = {
      id, groupId, fromPeerId: this.myId, fromAlias: this.myAlias,
      fromMe: true, content: text, type: "text", timestamp: ts,
    }

    for (const memberId of group.members) {
      if (memberId !== this.myId) {
        const channel = this.channels.get(memberId)
        if (channel?.readyState === "open") {
          channel.send(JSON.stringify({
            type: "group-msg", groupId, id, fromPeerId: this.myId,
            fromAlias: this.myAlias, ts, payload: encrypted,
          }))
        }
      }
    }

    await saveGroupMessage({
      id: msg.id, groupId: msg.groupId, fromPeerId: msg.fromPeerId,
      fromAlias: msg.fromAlias, content: encrypted, type: "text" as const,
      timestamp: msg.timestamp,
    })

    this.emit("group-message", msg)
    return msg
  }

  async sendGroupFile(groupId: string, file: File): Promise<GroupMessage | null> {
    const groupKey = this.groupKeys.get(groupId)
    if (!groupKey) return null
    const group = await getGroup(groupId)
    if (!group) return null

    const id = generateId()
    const ts = Date.now()
    const raw = await file.arrayBuffer()
    const encrypted = await encryptBinary(groupKey, raw)

    const msg: GroupMessage = {
      id, groupId, fromPeerId: this.myId, fromAlias: this.myAlias,
      fromMe: true, content: file.name, type: "file",
      fileName: file.name, fileMimeType: file.type, timestamp: ts,
    }

    const meta: FileTransferMeta = {
      id, type: "file-meta", fileName: file.name, fileSize: encrypted.byteLength,
      fileMimeType: file.type, ts,
    }

    for (const memberId of group.members) {
      if (memberId !== this.myId) {
        const channel = this.channels.get(memberId)
        if (channel?.readyState === "open") {
          channel.send(JSON.stringify(meta))
          const idBytes = new TextEncoder().encode(id.padEnd(36, "\0"))
          let offset = 0
          const encArr = new Uint8Array(encrypted)
          while (offset < encArr.byteLength) {
            await waitForBufferDrain(channel)
            const slice = encArr.slice(offset, offset + CHUNK_SIZE)
            const packet = new Uint8Array(36 + slice.byteLength)
            packet.set(idBytes, 0)
            packet.set(slice, 36)
            channel.send(packet.buffer)
            offset += CHUNK_SIZE
          }
          channel.send(JSON.stringify({ type: "file-done", id }))
        }
      }
    }

    await saveGroupMessage({
      id: msg.id, groupId: msg.groupId, fromPeerId: msg.fromPeerId,
      fromAlias: msg.fromAlias,
      content: btoa(String.fromCharCode(...new Uint8Array(encrypted))),
      type: "file", fileName: file.name, fileMimeType: file.type,
      timestamp: msg.timestamp,
    })

    this.emit("group-message", msg)
    return msg
  }

  async editGroupMessage(groupId: string, messageId: string, newContent: string): Promise<boolean> {
    const groupKey = this.groupKeys.get(groupId)
    if (!groupKey) return false
    const group = await getGroup(groupId)
    if (!group) return false

    const encrypted = await encryptMessage(groupKey, JSON.stringify({ type: "edit", messageId, newContent, editedAt: Date.now() }))
    for (const memberId of group.members) {
      if (memberId !== this.myId) {
        const channel = this.channels.get(memberId)
        if (channel?.readyState === "open") {
          channel.send(JSON.stringify({ type: "group-msg", groupId, id: `edit-${messageId}`, fromPeerId: this.myId, fromAlias: this.myAlias, ts: Date.now(), payload: encrypted }))
        }
      }
    }
    const stored = await getGroupMessages(groupId)
    const target = stored.find(m => m.id === messageId)
    if (target) {
      const newEncrypted = await encryptMessage(groupKey, newContent)
      await saveGroupMessage({ ...target, content: newEncrypted, isEdited: true, editedAt: Date.now() })
    }
    return true
  }

  async deleteGroupMessage(groupId: string, messageId: string): Promise<boolean> {
    const groupKey = this.groupKeys.get(groupId)
    if (!groupKey) return false
    const group = await getGroup(groupId)
    if (!group) return false

    const encrypted = await encryptMessage(groupKey, JSON.stringify({ type: "delete", messageId }))
    for (const memberId of group.members) {
      if (memberId !== this.myId) {
        const channel = this.channels.get(memberId)
        if (channel?.readyState === "open") {
          channel.send(JSON.stringify({ type: "group-msg", groupId, id: `del-${messageId}`, fromPeerId: this.myId, fromAlias: this.myAlias, ts: Date.now(), payload: encrypted }))
        }
      }
    }
    await deleteGroupMessage(messageId)
    return true
  }

  async addGroupMember(groupId: string, memberPeerId: string, memberAlias: string): Promise<GroupInfo | null> {
    const group = await getGroup(groupId)
    if (!group) return null
    if (group.members.includes(memberPeerId)) {
      return { id: group.id, name: group.name, creator: group.creator, members: group.members, createdAt: group.createdAt, avatar: group.avatar }
    }

    group.members.push(memberPeerId)
    await saveGroup(group)

    const groupKey = this.groupKeys.get(groupId)
    if (groupKey) {
      const selfPubKey = await importPublicKey(this.keyPair!.publicKeyRaw)
      const selfSharedKey = await deriveSharedKey(this.keyPair!.privateKey, selfPubKey)
      const encryptedKey = await encryptGroupKeyForMember(groupKey, selfSharedKey)
      const pairwiseKey = this.sharedKeys.get(memberPeerId)
      const memberEncryptedKey = pairwiseKey ? await encryptGroupKeyForMember(groupKey, pairwiseKey) : undefined

      const channel = this.channels.get(memberPeerId)
      if (channel?.readyState === "open" && memberEncryptedKey) {
        channel.send(JSON.stringify({
          type: "group-invite", groupId, name: group.name, creator: this.myId,
          members: group.members, encryptedKey: memberEncryptedKey, createdAt: group.createdAt,
        }))
      }

      for (const memberId of group.members) {
        if (memberId !== this.myId && memberId !== memberPeerId) {
          const ch = this.channels.get(memberId)
          if (ch?.readyState === "open") {
            ch.send(JSON.stringify({ type: "group-member-joined", groupId, memberPeerId, memberAlias }))
          }
        }
      }
    }

    const groupInfo: GroupInfo = { id: group.id, name: group.name, creator: group.creator, members: group.members, createdAt: group.createdAt, avatar: group.avatar }
    this.emit("group-updated", groupInfo)
    return groupInfo
  }

  async removeGroupMember(groupId: string, memberPeerId: string): Promise<GroupInfo | null> {
    const group = await getGroup(groupId)
    if (!group || memberPeerId === this.myId) return null
    group.members = group.members.filter(m => m !== memberPeerId)
    await saveGroup(group)

    for (const memberId of group.members) {
      if (memberId !== this.myId) {
        const channel = this.channels.get(memberId)
        if (channel?.readyState === "open") {
          channel.send(JSON.stringify({ type: "group-member-left", groupId, memberPeerId }))
        }
      }
    }

    const groupInfo: GroupInfo = { id: group.id, name: group.name, creator: group.creator, members: group.members, createdAt: group.createdAt, avatar: group.avatar }
    this.emit("group-updated", groupInfo)
    return groupInfo
  }

  async leaveGroup(groupId: string): Promise<void> {
    const group = await getGroup(groupId)
    if (!group) return
    group.members = group.members.filter(m => m !== this.myId)
    await saveGroup(group)
    this.groupKeys.delete(groupId)

    for (const memberId of group.members) {
      const channel = this.channels.get(memberId)
      if (channel?.readyState === "open") {
        channel.send(JSON.stringify({ type: "group-member-left", groupId, memberPeerId: this.myId }))
      }
    }

    const { deleteGroup } = await import("./history")
    await deleteGroup(groupId)
    this.emit("group-updated", { id: groupId, name: "", creator: "", members: [], createdAt: 0 })
  }

  private async handleGroupInvite(msg: Record<string, unknown>) {
    const { groupId, name, creator, members, encryptedKey, createdAt } = msg as {
      groupId: string; name: string; creator: string; members: string[]; encryptedKey: string; createdAt: number
    }
    if (this.groupKeys.has(groupId)) return

    const creatorSharedKey = this.sharedKeys.get(creator)
    if (!creatorSharedKey) {
      logger.warn("peer", `Cannot decrypt group invite for ${groupId}: no shared key with creator ${creator}`)
      this.pendingGroupInvites.set(creator, msg)
      return
    }

    try {
      const groupKey = await decryptGroupKeyForMember(encryptedKey, creatorSharedKey)
      this.groupKeys.set(groupId, groupKey)
    } catch (err) {
      logger.error("peer", `Failed to decrypt group key for ${groupId}`, err)
      return
    }

    const existing = await getGroup(groupId)
    if (!existing) {
      await saveGroup({ id: groupId, name, creator, members, createdAt })
    }

    this.emit("group-created", { id: groupId, name, creator, members, createdAt })
  }

  private async handleGroupMessage(peerId: string, msg: Record<string, unknown>) {
    const { groupId, id, fromPeerId, fromAlias, ts, payload } = msg as {
      groupId: string; id: string; fromPeerId: string; fromAlias: string; ts: number; payload: string
    }

    const groupKey = this.groupKeys.get(groupId)
    if (!groupKey) {
      logger.warn("peer", `No group key for ${groupId}`)
      return
    }

    try {
      const plaintext = await decryptMessage(groupKey, payload)

      // Handle edit/delete commands
      try {
        const cmd = JSON.parse(plaintext)
        if (cmd.type === "edit" && cmd.messageId && cmd.newContent) {
          const stored = await getGroupMessages(groupId)
          const target = stored.find(m => m.id === cmd.messageId)
          if (target) {
            const newEncrypted = await encryptMessage(groupKey, cmd.newContent)
            await saveGroupMessage({ ...target, content: newEncrypted })
          }
          this.emit("group-message", {
            id: cmd.messageId, groupId, fromPeerId, fromAlias, fromMe: fromPeerId === this.myId,
            content: cmd.newContent, type: "text", timestamp: ts, isEdited: true, editedAt: ts,
          })
          return
        }
        if (cmd.type === "delete" && cmd.messageId) {
          await deleteGroupMessage(cmd.messageId)
          this.emit("group-message", {
            id: cmd.messageId, groupId, fromPeerId, fromAlias, fromMe: fromPeerId === this.myId,
            content: "", type: "text", timestamp: ts, isDeleted: true, deletedAt: ts,
          })
          return
        }
      } catch (cmdErr) {
        // Not a command, treat as regular message — log unexpected parse errors
        logger.debug("peer", `Group message payload not JSON for ${groupId}`, cmdErr)
      }

      const existing = await getGroupMessages(groupId)
      if (existing.find(m => m.id === id)) return

      await saveGroupMessage({
        id, groupId, fromPeerId, fromAlias, content: payload, type: "text", timestamp: ts,
      })

      const groupMsg: GroupMessage = {
        id, groupId, fromPeerId, fromAlias, fromMe: fromPeerId === this.myId,
        content: plaintext, type: "text", timestamp: ts,
      }
      this.emit("group-message", groupMsg)
    } catch (err) {
      logger.error("peer", `Failed to decrypt group message`, err)
    }
  }

  // ── Contact Management ──────────────────────────────────────────────────────

  sendContactRequest(toPeerId: string, message: string) {
    logger.info("peer", `>>> sendContactRequest to ${toPeerId}, message: "${message.slice(0, 50)}"`)
    this.send({
      type: "contact-request",
      from: this.myId,
      to: toPeerId,
      alias: this.myAlias,
      publicKey: this.keyPair!.publicKeyRaw,
      message,
    })
    logger.info("peer", `>>> contact-request sent via signaling WS`)
  }

  respondToContactRequest(toPeerId: string, status: "accepted" | "declined") {
    this.send({
      type: "contact-response",
      from: this.myId,
      to: toPeerId,
      status,
      alias: this.myAlias,
      publicKey: this.keyPair!.publicKeyRaw,
    })
    if (status === "accepted") {
      this.connectTo(toPeerId)
    }
  }

  addKnownPeer(peerId: string, alias: string, publicKey: string, lastSeen: number) {
    this.peers.set(peerId, { alias, publicKey, lastSeen })
    saveKnownPeer({ peerId, username: alias, publicKeyRaw: publicKey, lastSeen })
    this.emit("peers-updated", Array.from(this.peers.entries()).map(([pid, p]) => ({ peerId: pid, ...p })))
  }

  async removeKnownPeer(peerId: string) {
    this.peers.delete(peerId)
    this.emit("peers-updated", Array.from(this.peers.entries()).map(([pid, p]) => ({ peerId: pid, ...p })))
  }

  async getContacts() {
    this.send({
      type: "get-contacts",
      peerId: this.myId,
    })
  }

  sendPinMessage(messageId: string, content: string, fromMe: boolean, timestamp: number, messageType: "text" | "file" | "sticker" | "poll" | "location", fileName?: string) {
    const payload = JSON.stringify({
      type: "message-pinned", messageId, content, fromMe, timestamp, messageType, fileName,
    })

    let sentViaWebRTC = false
    for (const [peerId, channel] of this.channels.entries()) {
      if (channel.readyState === "open") {
        channel.send(payload)
        sentViaWebRTC = true
      }
    }

    if (!sentViaWebRTC) {
      this.send({ type: "message-pinned", messageId, content, fromMe, timestamp, messageType, fileName })
    }
  }

  sendUnpinMessage(messageId: string) {
    const payload = JSON.stringify({ type: "message-unpinned", messageId })

    let sentViaWebRTC = false
    for (const [peerId, channel] of this.channels.entries()) {
      if (channel.readyState === "open") {
        channel.send(payload)
        sentViaWebRTC = true
      }
    }

    if (!sentViaWebRTC) {
      this.send({ type: "message-unpinned", messageId })
    }
  }

  sendEditMessage(messageId: string, newContent: string, peerId: string) {
    const channel = this.channels.get(peerId)
    const key = this.sharedKeys.get(peerId)
    if (!channel || channel.readyState !== "open" || !key) return

    const editedAt = Date.now()
    // Send newContent in plain text within the event metadata (payload stays encrypted for wire)
    encryptMessage(key, newContent).then(async (encrypted: string) => {
      channel.send(JSON.stringify({ type: "message-edited", messageId, payload: encrypted, editedAt }))
    })

    // Also emit locally so the sender's UI updates immediately
    this.emit("message-edited", { peerId, messageId, newContent, editedAt })
  }

  sendDeleteMessage(messageId: string, peerId: string) {
    const channel = this.channels.get(peerId)
    if (!channel || channel.readyState !== "open") return
    channel.send(JSON.stringify({ type: "message-deleted", messageId }))
  }

  async updateProfile(updates: { displayName?: string; avatar?: string | null; bio?: string | null }) {
    if (!this.keyPair) return
    const { saveProfileUpdate, loadStoredIdentity } = await import("./identity")
    const current = loadStoredIdentity()
    if (!current) return

    const updated = {
      ...current,
      displayName: updates.displayName ?? current.displayName,
      avatar: updates.avatar === null ? undefined : (updates.avatar ?? current.avatar),
      bio: updates.bio === null ? undefined : (updates.bio ?? current.bio),
      updatedAt: Date.now(),
    }
    saveProfileUpdate({ avatar: updated.avatar, displayName: updated.displayName, bio: updated.bio })
    this.myAlias = updated.displayName || this.myAlias

    this.send({
      type: "profile-updated",
      peerId: this.myId,
      avatar: updated.avatar,
      displayName: updated.displayName,
      bio: updated.bio,
      updatedAt: updated.updatedAt,
    })
  }

  async updateGroup(groupId: string, updates: { name?: string; avatar?: string | null }): Promise<GroupInfo | null> {
    const group = await getGroup(groupId)
    if (!group) return null

    const updated = {
      ...group,
      name: updates.name ?? group.name,
      avatar: updates.avatar === null ? undefined : (updates.avatar ?? group.avatar),
    }
    await saveGroup(updated)

    this.emit("group-updated", { id: updated.id, name: updated.name, creator: updated.creator, members: updated.members, createdAt: updated.createdAt, avatar: updated.avatar })
    return { id: updated.id, name: updated.name, creator: updated.creator, members: updated.members, createdAt: updated.createdAt, avatar: updated.avatar }
  }

  async createGroup(name: string, memberPeerIds: string[]): Promise<GroupInfo | null> {
    const id = `group-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    const group: GroupInfo = {
      id, name, creator: this.myId,
      members: [this.myId, ...memberPeerIds],
      createdAt: Date.now(),
    }

    // Generate group key
    const groupKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]) as CryptoKey
    const exportedKey = await crypto.subtle.exportKey("raw", groupKey)
    const selfPubKey = await importPublicKey(this.keyPair!.publicKeyRaw)
    const selfSharedKey = await deriveSharedKey(this.keyPair!.privateKey, selfPubKey)
    const encryptedKey = await encryptGroupKeyForMember(groupKey, selfSharedKey)

    // Save group with encrypted key
    await saveGroup({ ...group, encryptedGroupKey: btoa(String.fromCharCode(...new Uint8Array(exportedKey))) })
    this.groupKeys.set(id, groupKey)

    // Send invites to members
    for (const memberId of memberPeerIds) {
      const channel = this.channels.get(memberId)
      const pairwiseKey = this.sharedKeys.get(memberId)
      const memberEncryptedKey = pairwiseKey ? await encryptGroupKeyForMember(groupKey, pairwiseKey) : undefined

      if (channel?.readyState === "open" && memberEncryptedKey) {
        channel.send(JSON.stringify({
          type: "group-invite", groupId: id, name, creator: this.myId,
          members: group.members, encryptedKey: memberEncryptedKey, createdAt: group.createdAt,
        }))
      }
    }

    this.emit("group-created", group)
    return group
  }

  async getGroupMessages(groupId: string): Promise<GroupMessage[]> {
    const stored = await getGroupMessages(groupId)
    const groupKey = this.groupKeys.get(groupId)
    if (!groupKey) return stored.map(s => ({
      id: s.id, groupId: s.groupId, fromPeerId: s.fromPeerId, fromAlias: s.fromAlias,
      fromMe: s.fromPeerId === this.myId, content: s.content, type: s.type,
      fileName: s.fileName, fileMimeType: s.fileMimeType, fileDataUrl: s.fileDataUrl,
      timestamp: s.timestamp,
    }))

    const messages: GroupMessage[] = []
    for (const s of stored) {
      try {
        const content = await decryptMessage(groupKey, s.content)
        messages.push({
          id: s.id, groupId: s.groupId, fromPeerId: s.fromPeerId, fromAlias: s.fromAlias,
          fromMe: s.fromPeerId === this.myId, content, type: s.type,
          fileName: s.fileName, fileMimeType: s.fileMimeType, fileDataUrl: s.fileDataUrl,
          timestamp: s.timestamp,
        })
      } catch (err) {
        logger.error("peer", `Failed to decrypt group message ${s.id}`, err)
        messages.push({
          id: s.id, groupId: s.groupId, fromPeerId: s.fromPeerId, fromAlias: s.fromAlias,
          fromMe: s.fromPeerId === this.myId, content: "[Unable to decrypt]", type: s.type,
          fileName: s.fileName, fileMimeType: s.fileMimeType, fileDataUrl: s.fileDataUrl,
          timestamp: s.timestamp,
        })
      }
    }
    return messages.sort((a, b) => a.timestamp - b.timestamp)
  }

  private sendPendingGroupInvites(peerId: string) {
    const pending = this.pendingGroupInvites.get(peerId)
    if (!pending) return
    const channel = this.channels.get(peerId)
    if (!channel || channel.readyState !== "open") return
    channel.send(JSON.stringify(pending))
    this.pendingGroupInvites.delete(peerId)
  }

  sendTyping(peerId: string, isTyping: boolean) {
    const channel = this.channels.get(peerId)
    if (channel?.readyState === "open") {
      channel.send(JSON.stringify({ type: "typing", isTyping }))
    }
  }

  // ── Reconnection helpers ────────────────────────────────────────────────────

  private startPeerReconnect(peerId: string) {
    this.stopPeerReconnect(peerId)
    const interval = setInterval(() => {
      const pc = this.connections.get(peerId)
      if (!pc || pc.connectionState === "connected" || pc.connectionState === "connecting") {
        this.stopPeerReconnect(peerId)
        return
      }
      this.connectTo(peerId)
    }, 5000)
    this.reconnectPeerIntervals.set(peerId, interval)
  }

  private stopPeerReconnect(peerId: string) {
    const interval = this.reconnectPeerIntervals.get(peerId)
    if (interval) {
      clearInterval(interval)
      this.reconnectPeerIntervals.delete(peerId)
    }
  }

  disconnectFrom(peerId: string) {
    const pc = this.connections.get(peerId)
    if (pc) {
      pc.close()
      this.connections.delete(peerId)
      this.channels.delete(peerId)
      this.sharedKeys.delete(peerId)
    }
  }

  destroy() {
    this.destroyed = true
    if (this.pingInterval) clearInterval(this.pingInterval)
    if (this.dedupCleanupInterval) clearInterval(this.dedupCleanupInterval)
    if (this.expiredMsgCleanupInterval) clearInterval(this.expiredMsgCleanupInterval)
    if (this.reconnectTimeout) clearTimeout(this.reconnectTimeout)
    for (const interval of this.reconnectPeerIntervals.values()) {
      clearInterval(interval)
    }
    this.reconnectPeerIntervals.clear()

    if (this.ws) {
      this.send({ type: "leave", peerId: this.myId })
      this.ws.close()
      this.ws = null
    }
    this.connections.forEach((pc) => pc.close())
    this.connections.clear()
    this.channels.clear()
    this.sharedKeys.clear()
    this.groupKeys.clear()
    this.fileBuffers.clear()
    this.pendingIce.clear()
    this.pendingGroupInvites.clear()
    this.receivedMessageIds.clear()
    this.listeners.clear()
    this.peers.clear()
  }
}

export const peerManager = new PeerManager()
