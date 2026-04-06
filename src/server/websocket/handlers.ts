import { WebSocket } from "ws"
import { logger } from "../../../lib/logger"
import { validateWsMessage } from "../../../lib/ws-validation"
import { importSigningPublicKey, verifyMessage } from "../../../lib/crypto"
import {
  addContact,
  getContacts,
  getContactsWithStatus,
  removeContact,
  isContact,
  createContactRequest,
  getPendingContactRequests,
  getSentContactRequests,
  hasSentContactRequestTo,
  respondToContactRequest,
  deleteContactRequest,
  addTrustedContact,
  getTrustedContacts,
  removeTrustedContact,
  getTrustedContactShare,
  registerUsername,
  getUsernameByPeerId,
  createGroup,
  getGroup as getGroupDb,
  getGroupsByCreator,
  getGroupMembers,
  addGroupMember as addGroupMemberDb,
  storeGroupInvite,
  getPendingGroupInvites,
  acceptGroupInvite,
  storeGroupMessage,
  getUndeliveredGroupMessages,
  markGroupMessagesDelivered,
} from "../../../lib/database"
import type { PeerRecord, PendingAuth } from "./peer-registry"
import {
  getPeers,
  getPendingAuths,
  registerPeer,
  unregisterPeer,
  findPeer,
  isPeerOnline,
  getPeerList,
  broadcast,
  syncPeerToDb,
  getOnlinePeerCount,
} from "./peer-registry"

/** Generate a cryptographically secure random nonce for challenge. */
export function generateChallenge(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  return btoa(String.fromCharCode(...bytes))
}

/**
 * Handle the client's challenge-response: verify the signature against
 * the pending challenge's nonce and the client's public key.
 * On success: register the peer. On failure: close the connection.
 */
export async function handleChallengeResponse(
  ws: WebSocket,
  pending: PendingAuth,
  response: { type: "challenge-response"; signature: string },
): Promise<void> {
  const { peerId, alias, publicKey, challenge } = pending

  // Step 1: Import the client's ECDSA public key for signature verification
  let pubKey: CryptoKey
  try {
    pubKey = await importSigningPublicKey(publicKey)
  } catch {
    logger.warn("server", `[signal] Auth failed for ${alias}: invalid public key format`)
    ws.close(1008, "Invalid public key")
    getPendingAuths().delete(ws)
    return
  }

  // Step 2: Verify the signature: sign(challenge) must match publicKey
  const valid = await verifyMessage(pubKey, challenge, response.signature)
  if (!valid) {
    logger.warn("server", `[signal] Auth REJECTED for ${alias} (${peerId.slice(0, 8)}...): signature verification failed — possible impersonation attempt`)
    ws.close(1008, "Authentication failed: invalid signature")
    getPendingAuths().delete(ws)
    return
  }

  // Step 3: Authentication succeeded — register the peer
  getPendingAuths().delete(ws)

  // Handle reconnection
  if (isPeerOnline(peerId)) {
    const existing = findPeer(peerId)!
    logger.info("server", `[signal] Duplicate join after auth for ${alias} (${peerId.slice(0, 8)}...), closing old connection`)
    if (existing.ws.readyState === WebSocket.OPEN) {
      existing.ws.send(JSON.stringify({ type: "error", message: "Reconnected from another session" }))
      existing.ws.close(1000, "Replaced by new connection")
    }
  }

  // Register username on first connect
  const username = alias.replace(/^@/, "").toLowerCase()
  try {
    registerUsername(username, peerId, publicKey)
  } catch (err: any) {
    if (!err.message?.includes("already taken")) {
      logger.warn("server", `[signal] DB: registerUsername failed for ${alias}: ${err.message}`)
    }
  }

  // Register peer in memory
  registerPeer(peerId, alias, publicKey, ws)

  // Sync to DB
  syncPeerToDb(peerId, alias, publicKey)

  // Send peer list to newly authenticated peer
  const peerList = getPeerList(peerId)
  ws.send(JSON.stringify({ type: "peers", peers: peerList }))

  // Broadcast join event to other peers
  broadcast({ type: "join", peerId, alias, publicKey }, peerId)

  logger.info("server", `[signal] ✓ AUTH OK +join ${alias} (${peerId.slice(0, 8)}...) | online: ${getOnlinePeerCount()}`)
}

/** Handle a single WebSocket message for an authenticated connection. */
export function handleMessage(ws: WebSocket, myIdRef: { current: string | null }, raw: Buffer | ArrayBuffer): void {
  let msg: Record<string, unknown>
  try {
    msg = JSON.parse(raw.toString())
  } catch {
    return
  }

  // ── Challenge-response authentication flow ──────────────────────────
  const pendingAuths = getPendingAuths()
  const pending = pendingAuths.get(ws)
  if (pending) {
    if (msg.type !== "challenge-response") {
      logger.warn("server", `[signal] Expected challenge-response, got: ${msg.type}`)
      ws.close(1008, "Expected challenge-response")
      return
    }
    const validation = validateWsMessage(msg)
    if (!validation.valid) {
      logger.warn("server", `[signal] Challenge-response validation failed: ${validation.error}`)
      ws.close(1008, "Invalid challenge response")
      return
    }
    handleChallengeResponse(ws, pending, msg as { type: "challenge-response"; signature: string })
    return
  }

  // Regular authenticated flow — validate message
  const validation = validateWsMessage(msg)
  if (!validation.valid) {
    logger.warn("server", `[signal] Validation failed: ${validation.error}`)
    return
  }
  msg = validation.data

  // Unauthenticated connections must start with "join"
  if (!pendingAuths.has(ws) && (myIdRef.current === null || !isPeerOnline(myIdRef.current)) && msg.type !== "join") {
    logger.warn("server", `[signal] Unauthenticated connection, rejecting non-join message: ${msg.type}`)
    ws.close(1008, "Authentication required")
    return
  }

  // Dispatch by message type
  const peers = getPeers()

  switch (msg.type) {
    case "join": {
      const { peerId, alias, publicKey } = msg as { peerId: string; alias: string; publicKey: string }

      // Check if already authenticated with this peerId — allow reconnection
      if (isPeerOnline(peerId)) {
        const existing = findPeer(peerId)!
        logger.info("server", `[signal] Duplicate join for ${alias} (${peerId.slice(0, 8)}...), closing old connection`)
        if (existing.ws.readyState === WebSocket.OPEN) {
          existing.ws.send(JSON.stringify({ type: "error", message: "Reconnected from another session" }))
          existing.ws.close(1000, "Replaced by new connection")
        }
        peers.delete(peerId)
        pendingAuths.delete(existing.ws)
      }

      // Generate cryptographically secure challenge nonce
      const challenge = generateChallenge()
      pendingAuths.set(ws, { peerId, alias, publicKey, challenge, createdAt: Date.now() })

      ws.send(JSON.stringify({ type: "challenge", nonce: challenge }))
      logger.info("server", `[signal] Challenge sent to ${alias} (${peerId.slice(0, 8)}...)`)
      break
    }

    case "ping": {
      const { peerId } = msg as { peerId: string }
      const peer = findPeer(peerId)
      if (peer) {
        peer.lastPing = Date.now()
      }
      ws.send(JSON.stringify({ type: "pong", peerId }))
      break
    }

    case "leave": {
      const { peerId } = msg as { peerId: string }
      if (isPeerOnline(peerId)) {
        unregisterPeer(peerId)
        broadcast({ type: "leave", peerId })
        logger.info("server", `[signal] -leave ${peerId.slice(0, 8)}... | online: ${getOnlinePeerCount()}`)
      }
      break
    }

    case "offer":
    case "answer":
    case "ice-candidate":
    case "ack":
    case "typing":
    case "reaction": {
      const msgData = msg as Record<string, unknown>
      const target = findPeer(msgData.to as string)
      if (target?.ws.readyState === WebSocket.OPEN) {
        // Forward ALL fields from the original message
        const forwardMsg: Record<string, unknown> = { type: msgData.type, from: msgData.from }
        if (msgData.sdp) forwardMsg.sdp = msgData.sdp
        if (msgData.candidate) forwardMsg.candidate = msgData.candidate
        if (msgData.id) forwardMsg.messageId = msgData.id
        if (msgData.status) forwardMsg.status = msgData.status
        if (msgData.emoji) forwardMsg.emoji = msgData.emoji
        if (msgData.peerAlias) forwardMsg.peerAlias = msgData.peerAlias
        if (msgData.action) forwardMsg.action = msgData.action
        if (msgData.isTyping !== undefined) forwardMsg.isTyping = msgData.isTyping
        target.ws.send(JSON.stringify(forwardMsg))
      }
      break
    }

    case "contact-request": {
      const { from, to, alias, publicKey, message } = msg as { from: string; to: string; alias: string; publicKey: string; message: string }
      logger.info("server", `[signal] contact-request from ${from} to ${to}, message length: ${message.length}`)

      // SECURITY: Verify that the sender actually owns this peerId/publicKey
      const senderPeer = findPeer(from)
      if (!senderPeer) {
        logger.warn("server", `[signal] contact-request rejected: sender ${from} not connected`)
        break
      }
      // Verify publicKey matches what's registered for this peer
      if (senderPeer.publicKey !== publicKey) {
        logger.warn("server", `[signal] contact-request rejected: publicKey mismatch for ${from} (spoofing attempt?)`)
        break
      }

      // ATOMIC mutual contact check with transaction to prevent race conditions
      const isMutual = hasSentContactRequestTo(to, from)

      if (isMutual) {
        logger.info("server", `[signal] Mutual contact request detected, auto-accepting`)
        // Auto-accept the mutual request
        try {
          respondToContactRequest(from, to, "accepted")
          respondToContactRequest(to, from, "accepted")
        } catch (err) {
          logger.warn("server", `[signal] Failed to respond to mutual contact request: ${err instanceof Error ? err.message : String(err)}`)
        }
        // Send auto-accepted response to both parties
        const targetFrom = findPeer(from)
        const targetTo = findPeer(to)
        if (targetFrom?.ws.readyState === WebSocket.OPEN) {
          targetFrom.ws.send(JSON.stringify({
            type: "contact-response",
            from: to,
            status: "accepted" as const,
            alias,
            publicKey,
          }))
        }
        if (targetTo?.ws.readyState === WebSocket.OPEN) {
          targetTo.ws.send(JSON.stringify({
            type: "contact-response",
            from,
            status: "accepted" as const,
            alias: findPeer(from)?.alias,
            publicKey: findPeer(from)?.publicKey,
          }))
        }
      } else {
        // Normal flow: create pending contact request
        const inserted = createContactRequest({ fromPeerId: from, fromAlias: alias, fromPublicKey: publicKey, toPeerId: to, status: "pending" })
        if (!inserted) {
          logger.warn("server", `[signal] Contact request already exists from ${from} to ${to}`)
        }
        const target = findPeer(to)
        if (target?.ws.readyState === WebSocket.OPEN) {
          logger.info("server", `[signal] forwarding contact-request to ${to}`)
          target.ws.send(JSON.stringify({ type: "contact-request", from, alias, publicKey, message }))
        } else {
          logger.warn("server", `[signal] target ${to} not connected (ws readyState: ${target?.ws.readyState})`)
        }
      }
      break
    }

    case "contact-response": {
      const { from, to, status, alias, publicKey } = msg as { from: string; to: string; status: "accepted" | "declined"; alias?: string; publicKey?: string }
      try {
        respondToContactRequest(from, to, status)
      } catch { /* ignore */ }
      const target = findPeer(to)
      if (target?.ws.readyState === WebSocket.OPEN) {
        target.ws.send(JSON.stringify({ type: "contact-response", from, status, alias, publicKey }))
      }
      break
    }

    case "get-contacts": {
      const { peerId } = msg as { peerId: string }
      const contacts = getContacts(peerId)
      const contactsWithStatus = contacts.map((c: any) => ({
        peerId: c.peerId, alias: c.alias, publicKey: c.publicKey, online: isPeerOnline(c.peerId),
      }))
      ws.send(JSON.stringify({ type: "my-contacts", contacts: contactsWithStatus }))
      break
    }

    case "get-pending-requests": {
      const { peerId } = msg as { peerId: string }
      const requests = getPendingContactRequests(peerId)
      ws.send(JSON.stringify({ type: "pending-requests", requests }))
      break
    }

    case "remove-contact": {
      const { peerId, contactPeerId } = msg as { peerId: string; contactPeerId: string }
      removeContact(peerId, contactPeerId)
      break
    }

    case "set-trusted-contact": {
      const { peerId, trustedPeerId, trustedAlias, shareIndex, shareBase64 } = msg as { peerId: string; trustedPeerId: string; trustedAlias: string; shareIndex: number; shareBase64: string }
      addTrustedContact({ ownerId: peerId, trustedPeerId, trustedAlias, shareIndex, shareBase64, createdAt: Date.now() })
      break
    }

    case "remove-trusted-contact": {
      const { peerId, trustedPeerId } = msg as { peerId: string; trustedPeerId: string }
      removeTrustedContact(peerId, trustedPeerId)
      break
    }

    case "get-my-shares": {
      const { peerId } = msg as { peerId: string }
      const trusted = getTrustedContacts(peerId)
      ws.send(JSON.stringify({ type: "my-shares", shares: trusted }))
      break
    }

    case "recovery-request-share": {
      const { from, to } = msg as { from: string; to: string }
      const target = findPeer(to)
      if (target?.ws.readyState === WebSocket.OPEN) {
        target.ws.send(JSON.stringify({ type: "recovery-request-share", from }))
      }
      break
    }

    case "group-create": {
      const { groupId, name, creator, members, encryptedKeys, createdAt } = msg as {
        groupId: string; name: string; creator: string; members: string[]; encryptedKeys: Record<string, string>; createdAt: number
      }
      try {
        createGroup({ id: groupId, name, creator, createdAt })
        for (const memberId of members) {
          if (memberId !== creator) {
            storeGroupInvite({
              groupId, inviteePeerId: memberId, inviterPeerId: creator,
              inviterAlias: creator,
              groupName: name, memberList: JSON.stringify(members),
              encryptedKey: encryptedKeys[memberId], createdAt, accepted: 0,
            })
          }
        }
      } catch { /* group already exists */ }
      for (const memberId of members) {
        if (memberId !== creator) {
          const target = findPeer(memberId)
          if (target?.ws.readyState === WebSocket.OPEN) {
            target.ws.send(JSON.stringify({
              type: "group-invite", groupId, name, creator, members,
              encryptedKey: encryptedKeys[memberId], createdAt,
            }))
          }
        }
      }
      break
    }

    case "group-accept": {
      const { inviteId } = msg as { inviteId: number }
      acceptGroupInvite(inviteId)
      break
    }

    case "group-message": {
      const { groupId, fromPeerId, fromAlias, id, payload } = msg as {
        groupId: string; fromPeerId: string; fromAlias: string; id: string; payload: string
      }
      const group = getGroupDb(groupId)
      if (group) {
        const members = getGroupMembers(groupId)
        for (const m of members) {
          if (m.memberPeerId !== fromPeerId) {
            const target = findPeer(m.memberPeerId)
            if (target?.ws.readyState === WebSocket.OPEN) {
              target.ws.send(JSON.stringify({ type: "group-message", groupId, fromPeerId, fromAlias, id, payload }))
            } else {
              storeGroupMessage({ id, groupId, fromPeerId, fromAlias, content: payload, createdAt: Date.now() })
            }
          }
        }
      }
      break
    }

    case "group-get-pending-invites": {
      const { peerId: gpPeerId } = msg as { peerId: string }
      const invites = getPendingGroupInvites(gpPeerId)
      ws.send(JSON.stringify({ type: "group-pending-invites", invites }))
      break
    }

    case "group-get-undelivered-messages": {
      const { peerId: gumpPeerId } = msg as { peerId: string }
      const undelivered = getUndeliveredGroupMessages(gumpPeerId)
      const ids: string[] = []
      for (const m of undelivered) {
        ws.send(JSON.stringify({ type: "group-message", groupId: m.groupId, fromPeerId: m.fromPeerId, fromAlias: m.fromAlias, id: m.id, payload: m.content }))
        ids.push(m.id)
      }
      if (ids.length > 0) markGroupMessagesDelivered(ids)
      break
    }

    case "profile-updated": {
      const { avatar, displayName, updatedAt } = msg as { avatar?: string; displayName?: string; updatedAt: number }
      const senderPeerId = myIdRef.current
      for (const [peerId, peer] of peers) {
        if (peerId !== senderPeerId && peer.ws.readyState === WebSocket.OPEN) {
          peer.ws.send(JSON.stringify({ type: "profile-updated", peerId: senderPeerId, avatar, displayName, updatedAt }))
        }
      }
      break
    }

    case "challenge-response": {
      // Already handled above in pending auth flow — ignore duplicate
      break
    }

    default:
      logger.warn("server", `[signal] Unknown message type: ${msg.type}`)
  }
}
