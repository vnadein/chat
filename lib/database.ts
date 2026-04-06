/**
 * SQLite database for storing active peers and contacts
 */

import Database from 'better-sqlite3';
import path from 'path';

const DB_PATH = path.join(process.cwd(), 'data', 'peers.db');

// Ensure data directory exists
import { mkdirSync, existsSync } from 'fs';
const dataDir = path.dirname(DB_PATH);
if (!existsSync(dataDir)) {
  mkdirSync(dataDir, { recursive: true });
}

const db = new Database(DB_PATH);

// ── Performance & Reliability Optimizations ──────────────────────────────────
// WAL mode: allows concurrent readers and single writer (much better performance)
db.pragma('journal_mode = WAL');
// NORMAL synchronous: WAL mode is safe with this, better performance than FULL
db.pragma('synchronous = NORMAL');
// 64MB cache size (negative value = KB)
db.pragma('cache_size = -64000');
// Wait up to 5 seconds if database is locked (prevents busy errors)
db.pragma('busy_timeout = 5000');
// Enforce foreign keys (disabled by default in SQLite)
db.pragma('foreign_keys = ON');
// Optimize WAL checkpoint behavior
db.pragma('wal_autocheckpoint = 1000');

// Initialize tables
db.exec(`
  -- Active peers (signaling server registry)
  CREATE TABLE IF NOT EXISTS peers (
    peerId TEXT PRIMARY KEY,
    alias TEXT NOT NULL,
    publicKey TEXT NOT NULL,
    socketId TEXT,
    lastSeen INTEGER NOT NULL,
    createdAt INTEGER DEFAULT (strftime('%s', 'now'))
  );

  -- Contacts: users you've added
  CREATE TABLE IF NOT EXISTS contacts (
    ownerId TEXT NOT NULL,           -- Your peer ID
    contactPeerId TEXT NOT NULL,     -- Contact's peer ID
    contactAlias TEXT NOT NULL,      -- Contact's alias at time of adding
    contactPublicKey TEXT NOT NULL,  -- Contact's public key
    addedAt INTEGER DEFAULT (strftime('%s', 'now')),
    PRIMARY KEY (ownerId, contactPeerId)
  );

  -- Contact requests: incoming and outgoing
  CREATE TABLE IF NOT EXISTS contact_requests (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fromPeerId TEXT NOT NULL,        -- Who sent the request
    fromAlias TEXT NOT NULL,
    fromPublicKey TEXT NOT NULL,
    toPeerId TEXT NOT NULL,          -- Who should receive the request
    status TEXT DEFAULT 'pending',   -- pending, accepted, declined
    createdAt INTEGER DEFAULT (strftime('%s', 'now')),
    respondedAt INTEGER
  );

  -- Trusted contacts for social recovery
  CREATE TABLE IF NOT EXISTS trusted_contacts (
    ownerId TEXT NOT NULL,           -- Your peer ID
    trustedPeerId TEXT NOT NULL,     -- Trusted contact's peer ID
    trustedAlias TEXT NOT NULL,      -- Trusted contact's alias
    shareIndex INTEGER NOT NULL,     -- Which share (1-255) this contact holds
    shareBase64 TEXT NOT NULL,       -- The encrypted share
    createdAt INTEGER DEFAULT (strftime('%s', 'now')),
    PRIMARY KEY (ownerId, trustedPeerId)
  );

  -- Username registry: prevent duplicate usernames
  CREATE TABLE IF NOT EXISTS username_registry (
    username TEXT PRIMARY KEY,       -- lowercase, no @
    peerId TEXT UNIQUE NOT NULL,     -- deterministic SHA-256
    publicKey TEXT NOT NULL,
    registeredAt INTEGER DEFAULT (strftime('%s', 'now'))
  );

  -- Groups: group chats
  CREATE TABLE IF NOT EXISTS groups (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    creator TEXT NOT NULL,
    createdAt INTEGER DEFAULT (strftime('%s', 'now'))
  );

  -- Group members
  CREATE TABLE IF NOT EXISTS group_members (
    groupId TEXT NOT NULL,
    memberPeerId TEXT NOT NULL,
    memberAlias TEXT NOT NULL,
    joinedAt INTEGER DEFAULT (strftime('%s', 'now')),
    PRIMARY KEY (groupId, memberPeerId)
  );

  -- Group messages (stored temporarily for offline delivery)
  CREATE TABLE IF NOT EXISTS group_messages (
    id TEXT PRIMARY KEY,
    groupId TEXT NOT NULL,
    fromPeerId TEXT NOT NULL,
    fromAlias TEXT NOT NULL,
    content TEXT NOT NULL,
    createdAt INTEGER DEFAULT (strftime('%s', 'now')),
    delivered INTEGER DEFAULT 0
  );

  -- Group invites (pending invitations)
  CREATE TABLE IF NOT EXISTS group_invites (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    groupId TEXT NOT NULL,
    inviterPeerId TEXT NOT NULL,
    inviterAlias TEXT NOT NULL,
    inviteePeerId TEXT NOT NULL,
    groupName TEXT NOT NULL,
    memberList TEXT NOT NULL,
    encryptedKey TEXT NOT NULL,
    createdAt INTEGER DEFAULT (strftime('%s', 'now')),
    accepted INTEGER DEFAULT 0
  );

  CREATE INDEX IF NOT EXISTS idx_peers_lastSeen ON peers(lastSeen);
  CREATE INDEX IF NOT EXISTS idx_peers_alias ON peers(alias);
  CREATE INDEX IF NOT EXISTS idx_username_peer ON username_registry(peerId);
  CREATE INDEX IF NOT EXISTS idx_contacts_owner ON contacts(ownerId);
  CREATE INDEX IF NOT EXISTS idx_requests_to ON contact_requests(toPeerId);
  CREATE INDEX IF NOT EXISTS idx_requests_from ON contact_requests(fromPeerId);
  CREATE INDEX IF NOT EXISTS idx_requests_status ON contact_requests(status);
  CREATE INDEX IF NOT EXISTS idx_trusted_owner ON trusted_contacts(ownerId);
  CREATE INDEX IF NOT EXISTS idx_groups_creator ON groups(creator);
  CREATE INDEX IF NOT EXISTS idx_group_members_group ON group_members(groupId);
  CREATE INDEX IF NOT EXISTS idx_group_members_member ON group_members(memberPeerId);
  CREATE INDEX IF NOT EXISTS idx_group_messages_group ON group_messages(groupId);
  CREATE INDEX IF NOT EXISTS idx_group_messages_delivered ON group_messages(delivered);
  CREATE INDEX IF NOT EXISTS idx_group_invites_invitee ON group_invites(inviteePeerId);
`);

export interface PeerRecord {
  peerId: string;
  alias: string;
  publicKey: string;
  socketId?: string | null;
  lastSeen: number;
  createdAt: number;
}

export interface ContactRecord {
  ownerId: string;
  contactPeerId: string;
  contactAlias: string;
  contactPublicKey: string;
  addedAt: number;
}

export interface ContactRequestRecord {
  id?: number;
  fromPeerId: string;
  fromAlias: string;
  fromPublicKey: string;
  toPeerId: string;
  status: 'pending' | 'accepted' | 'declined';
  createdAt: number;
  respondedAt?: number;
}

export interface TrustedContactRecord {
  ownerId: string;
  trustedPeerId: string;
  trustedAlias: string;
  shareIndex: number;
  shareBase64: string;
  createdAt: number;
}

export interface GroupRecord {
  id: string;
  name: string;
  creator: string;
  createdAt: number;
}

export interface GroupMemberRecord {
  groupId: string;
  memberPeerId: string;
  memberAlias: string;
  joinedAt: number;
}

export interface GroupMessageRecord {
  id: string;
  groupId: string;
  fromPeerId: string;
  fromAlias: string;
  content: string;
  createdAt: number;
  delivered: number;
}

export interface GroupInviteRecord {
  id?: number;
  groupId: string;
  inviterPeerId: string;
  inviterAlias: string;
  inviteePeerId: string;
  groupName: string;
  memberList: string;
  encryptedKey: string;
  createdAt: number;
  accepted: number;
}

export interface UsernameRecord {
  username: string;
  peerId: string;
  publicKey: string;
  registeredAt: number;
}

export function insertPeer(peer: PeerRecord): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO peers (peerId, alias, publicKey, socketId, lastSeen)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(peer.peerId, peer.alias, peer.publicKey, peer.socketId || null, peer.lastSeen);
}

export function updatePeerSocket(peerId: string, socketId: string): void {
  const stmt = db.prepare(`
    UPDATE peers SET socketId = ?, lastSeen = ? WHERE peerId = ?
  `);
  stmt.run(socketId, Date.now(), peerId);
}

export function removePeerSocket(peerId: string): void {
  const stmt = db.prepare(`
    UPDATE peers SET socketId = NULL WHERE peerId = ?
  `);
  stmt.run(peerId);
}

export function getPeer(peerId: string): PeerRecord | undefined {
  const stmt = db.prepare('SELECT * FROM peers WHERE peerId = ?');
  const row = stmt.get(peerId) as PeerRecord | undefined;
  return row;
}

export function getAllPeers(): PeerRecord[] {
  const stmt = db.prepare('SELECT * FROM peers ORDER BY alias');
  return stmt.all() as PeerRecord[];
}

export function getOnlinePeers(): PeerRecord[] {
  const stmt = db.prepare('SELECT * FROM peers WHERE socketId IS NOT NULL ORDER BY alias');
  return stmt.all() as PeerRecord[];
}

export function updateLastSeen(peerId: string): void {
  const stmt = db.prepare('UPDATE peers SET lastSeen = ? WHERE peerId = ?');
  stmt.run(Date.now(), peerId);
}

export function deletePeer(peerId: string): void {
  const stmt = db.prepare('DELETE FROM peers WHERE peerId = ?');
  stmt.run(peerId);
}

export function deleteStalePeers(maxAge: number): number {
  const cutoff = Date.now() - maxAge;
  const stmt = db.prepare('DELETE FROM peers WHERE lastSeen < ?');
  const result = stmt.run(cutoff);
  return result.changes;
}

export function searchPeers(query: string, limit = 20): PeerRecord[] {
  const stmt = db.prepare(`
    SELECT * FROM peers
    WHERE alias LIKE ? OR peerId LIKE ?
    ORDER BY lastSeen DESC
    LIMIT ?
  `);
  const pattern = `%${query}%`;
  return stmt.all(pattern, pattern, limit) as PeerRecord[];
}

// ── Contact Management ────────────────────────────────────────────────────────

export function addContact(ownerId: string, contact: { peerId: string; alias: string; publicKey: string }): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO contacts (ownerId, contactPeerId, contactAlias, contactPublicKey, addedAt)
    VALUES (?, ?, ?, ?, ?)
  `);
  stmt.run(ownerId, contact.peerId, contact.alias, contact.publicKey, Math.floor(Date.now() / 1000));
}

export function getContacts(ownerId: string): ContactRecord[] {
  const stmt = db.prepare(`
    SELECT * FROM contacts WHERE ownerId = ? ORDER BY contactAlias
  `);
  return stmt.all(ownerId) as ContactRecord[];
}

export function removeContact(ownerId: string, contactPeerId: string): void {
  const stmt = db.prepare(`
    DELETE FROM contacts WHERE ownerId = ? AND contactPeerId = ?
  `);
  stmt.run(ownerId, contactPeerId);
}

export function isContact(ownerId: string, contactPeerId: string): boolean {
  const stmt = db.prepare(`
    SELECT 1 FROM contacts WHERE ownerId = ? AND contactPeerId = ? LIMIT 1
  `);
  const row = stmt.get(ownerId, contactPeerId) as { 1: number } | undefined;
  return !!row;
}

// ── Contact Requests ──────────────────────────────────────────────────────────

export function createContactRequest(request: Omit<ContactRequestRecord, 'id' | 'createdAt'>): boolean {
  try {
    const stmt = db.prepare(`
      INSERT INTO contact_requests (fromPeerId, fromAlias, fromPublicKey, toPeerId, status, createdAt)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    const result = stmt.run(
      request.fromPeerId,
      request.fromAlias,
      request.fromPublicKey,
      request.toPeerId,
      request.status,
      Math.floor(Date.now() / 1000)
    );
    return result.changes > 0;
  } catch (err) {
    // If INSERT fails (e.g., unique constraint), return false
    return false;
  }
}

export function getPendingContactRequests(toPeerId: string): ContactRequestRecord[] {
  const stmt = db.prepare(`
    SELECT * FROM contact_requests 
    WHERE toPeerId = ? AND status = 'pending'
    ORDER BY createdAt DESC
  `);
  return stmt.all(toPeerId) as ContactRequestRecord[];
}

export function getSentContactRequests(fromPeerId: string): ContactRequestRecord[] {
  const stmt = db.prepare(`
    SELECT * FROM contact_requests
    WHERE fromPeerId = ?
    ORDER BY createdAt DESC
  `);
  return stmt.all(fromPeerId) as ContactRequestRecord[];
}

export function hasSentContactRequestTo(fromPeerId: string, toPeerId: string): boolean {
  const row = db.prepare(`
    SELECT 1 FROM contact_requests
    WHERE fromPeerId = ? AND toPeerId = ? AND status IN ('pending', 'accepted')
    LIMIT 1
  `).get(fromPeerId, toPeerId) as { 1: number } | undefined;
  return !!row;
}

export function respondToContactRequest(
  fromPeerId: string,
  toPeerId: string,
  status: 'accepted' | 'declined'
): void {
  const stmt = db.prepare(`
    UPDATE contact_requests 
    SET status = ?, respondedAt = ?
    WHERE fromPeerId = ? AND toPeerId = ? AND status = 'pending'
  `);
  stmt.run(status, Math.floor(Date.now() / 1000), fromPeerId, toPeerId);
}

export function deleteContactRequest(id: number): void {
  const stmt = db.prepare(`
    DELETE FROM contact_requests WHERE id = ?
  `);
  stmt.run(id);
}

// ── Trusted Contacts for Social Recovery ──────────────────────────────────────

export function addTrustedContact(contact: TrustedContactRecord): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO trusted_contacts (ownerId, trustedPeerId, trustedAlias, shareIndex, shareBase64, createdAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  stmt.run(
    contact.ownerId,
    contact.trustedPeerId,
    contact.trustedAlias,
    contact.shareIndex,
    contact.shareBase64,
    contact.createdAt || Math.floor(Date.now() / 1000)
  );
}

export function getTrustedContacts(ownerId: string): TrustedContactRecord[] {
  const stmt = db.prepare(`
    SELECT * FROM trusted_contacts WHERE ownerId = ? ORDER BY trustedAlias
  `);
  return stmt.all(ownerId) as TrustedContactRecord[];
}

export function getTrustedContactShare(ownerId: string, trustedPeerId: string): TrustedContactRecord | undefined {
  const stmt = db.prepare(`
    SELECT * FROM trusted_contacts WHERE ownerId = ? AND trustedPeerId = ?
  `);
  return stmt.get(ownerId, trustedPeerId) as TrustedContactRecord | undefined;
}

export function removeTrustedContact(ownerId: string, trustedPeerId: string): void {
  const stmt = db.prepare(`
    DELETE FROM trusted_contacts WHERE ownerId = ? AND trustedPeerId = ?
  `);
  stmt.run(ownerId, trustedPeerId);
}

export function getTrustedContactsCount(ownerId: string): number {
  const stmt = db.prepare(`
    SELECT COUNT(*) as count FROM trusted_contacts WHERE ownerId = ?
  `);
  const result = stmt.get(ownerId) as { count: number };
  return result.count;
}

// ── Groups ────────────────────────────────────────────────────────────────────

export function createGroup(group: GroupRecord): void {
  const stmt = db.prepare(`
    INSERT INTO groups (id, name, creator, createdAt)
    VALUES (?, ?, ?, ?)
  `);
  stmt.run(group.id, group.name, group.creator, group.createdAt || Math.floor(Date.now() / 1000));
}

export function getGroup(groupId: string): GroupRecord | undefined {
  const stmt = db.prepare(`SELECT * FROM groups WHERE id = ?`);
  return stmt.get(groupId) as GroupRecord | undefined;
}

export function getGroupsByCreator(creator: string): GroupRecord[] {
  const stmt = db.prepare(`SELECT * FROM groups WHERE creator = ?`);
  return stmt.all(creator) as GroupRecord[];
}

export function addGroupMember(member: GroupMemberRecord): void {
  const stmt = db.prepare(`
    INSERT OR REPLACE INTO group_members (groupId, memberPeerId, memberAlias, joinedAt)
    VALUES (?, ?, ?, ?)
  `);
  stmt.run(member.groupId, member.memberPeerId, member.memberAlias, member.joinedAt || Math.floor(Date.now() / 1000));
}

export function getGroupMembers(groupId: string): GroupMemberRecord[] {
  const stmt = db.prepare(`SELECT * FROM group_members WHERE groupId = ?`);
  return stmt.all(groupId) as GroupMemberRecord[];
}

export function getGroupsByMember(memberPeerId: string): Array<GroupRecord & { members: GroupMemberRecord[] }> {
  const stmt = db.prepare(`
    SELECT g.*, GROUP_CONCAT(gm.memberPeerId) as memberIds, GROUP_CONCAT(gm.memberAlias) as memberAliases
    FROM groups g
    JOIN group_members gm ON g.id = gm.groupId
    WHERE gm.memberPeerId = ?
    GROUP BY g.id
  `);
  const rows = stmt.all(memberPeerId) as Array<GroupRecord & { memberIds: string; memberAliases: string }>;
  return rows.map(row => ({
    ...row,
    members: row.memberIds.split(',').map((id, i) => ({
      groupId: row.id,
      memberPeerId: id,
      memberAlias: row.memberAliases.split(',')[i],
      joinedAt: row.createdAt,
    })),
  }));
}

export function storeGroupInvite(invite: Omit<GroupInviteRecord, 'id'>): number {
  const stmt = db.prepare(`
    INSERT INTO group_invites (groupId, inviterPeerId, inviterAlias, inviteePeerId, groupName, memberList, encryptedKey, createdAt, accepted)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const result = stmt.run(
    invite.groupId,
    invite.inviterPeerId,
    invite.inviterAlias,
    invite.inviteePeerId,
    invite.groupName,
    invite.memberList,
    invite.encryptedKey,
    invite.createdAt || Math.floor(Date.now() / 1000),
    invite.accepted || 0
  );
  return result.lastInsertRowid as number;
}

export function getPendingGroupInvites(inviteePeerId: string): GroupInviteRecord[] {
  const stmt = db.prepare(`SELECT * FROM group_invites WHERE inviteePeerId = ? AND accepted = 0`);
  return stmt.all(inviteePeerId) as GroupInviteRecord[];
}

export function acceptGroupInvite(inviteId: number): void {
  const stmt = db.prepare(`UPDATE group_invites SET accepted = 1 WHERE id = ?`);
  stmt.run(inviteId);
}

export function storeGroupMessage(msg: Omit<GroupMessageRecord, 'delivered'>): void {
  const stmt = db.prepare(`
    INSERT INTO group_messages (id, groupId, fromPeerId, fromAlias, content, createdAt)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  stmt.run(msg.id, msg.groupId, msg.fromPeerId, msg.fromAlias, msg.content, msg.createdAt || Math.floor(Date.now() / 1000));
}

export function getUndeliveredGroupMessages(memberPeerId: string): GroupMessageRecord[] {
  const stmt = db.prepare(`
    SELECT gm.* FROM group_messages gm
    JOIN group_members gmem ON gm.groupId = gmem.groupId
    WHERE gmem.memberPeerId = ? AND gm.delivered = 0
    ORDER BY gm.createdAt ASC
  `);
  return stmt.all(memberPeerId) as GroupMessageRecord[];
}

export function markGroupMessagesDelivered(messageIds: string[]): void {
  if (messageIds.length === 0) return;
  const placeholders = messageIds.map(() => '?').join(',');
  const stmt = db.prepare(`UPDATE group_messages SET delivered = 1 WHERE id IN (${placeholders})`);
  stmt.run(...messageIds);
}

// ── Username Registry ─────────────────────────────────────────────────────────

export function registerUsername(username: string, peerId: string, publicKey: string): boolean {
  const existing = db.prepare('SELECT peerId, publicKey FROM username_registry WHERE username = ?').get(username) as { peerId: string; publicKey: string } | undefined;

  if (!existing) {
    db.prepare('INSERT INTO username_registry (username, peerId, publicKey, registeredAt) VALUES (?, ?, ?, ?)').run(
      username.toLowerCase(), peerId, publicKey, Math.floor(Date.now() / 1000)
    );
    return true;
  }

  // Same peerId reconnecting — allow
  if (existing.peerId === peerId) {
    db.prepare('UPDATE username_registry SET publicKey = ? WHERE username = ?').run(publicKey, username.toLowerCase());
    return true;
  }

  // Different peerId trying to claim same username — reject
  return false;
}

export function getPeerIdByUsername(username: string): string | undefined {
  const row = db.prepare('SELECT peerId FROM username_registry WHERE username = ?').get(username.toLowerCase()) as { peerId: string } | undefined;
  return row?.peerId;
}

export function getUsernameByPeerId(peerId: string): string | undefined {
  const row = db.prepare('SELECT username FROM username_registry WHERE peerId = ?').get(peerId) as { username: string } | undefined;
  return row?.username;
}

export function isUsernameTaken(username: string, excludePeerId?: string): boolean {
  const row = db.prepare(
    'SELECT 1 FROM username_registry WHERE username = ? AND peerId != ?'
  ).get(username.toLowerCase(), excludePeerId || '') as { 1: number } | undefined;
  return !!row;
}

// ── Contacts with online status ───────────────────────────────────────────────

export function getContactsWithStatus(ownerId: string): Array<ContactRecord & { online: boolean; alias: string; publicKey: string }> {
  const stmt = db.prepare(`
    SELECT c.*, p.alias, p.publicKey,
           CASE WHEN p.socketId IS NOT NULL THEN 1 ELSE 0 END as online
    FROM contacts c
    LEFT JOIN peers p ON c.contactPeerId = p.peerId
    WHERE c.ownerId = ?
    ORDER BY p.alias
  `);
  return stmt.all(ownerId) as Array<ContactRecord & { online: boolean; alias: string; publicKey: string }>;
}

// ── Groups for a member ──────────────────────────────────────────────────────

export function getGroupsForMember(memberPeerId: string): Array<{
  id: string;
  name: string;
  creator: string;
  members: string[];
  createdAt: number;
}> {
  const groups = db.prepare('SELECT * FROM groups WHERE id IN (SELECT groupId FROM group_members WHERE memberPeerId = ?)').all(memberPeerId) as GroupRecord[];
  return groups.map(g => {
    const members = db.prepare('SELECT memberPeerId FROM group_members WHERE groupId = ?').all(g.id) as GroupMemberRecord[];
    return {
      id: g.id,
      name: g.name,
      creator: g.creator,
      members: members.map(m => m.memberPeerId),
      createdAt: g.createdAt,
    };
  });
}

export function cleanup(): void {
  db.close();
}

// Export db for custom queries if needed
export { db };
