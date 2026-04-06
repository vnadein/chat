import { NextRequest, NextResponse } from "next/server";
import { getPeerIdByUsername, getPeer } from "@/lib/database";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim();

  if (!query || query.length < 2) {
    return NextResponse.json({ found: false });
  }

  // Check if it's a username (short, no dashes) or peer ID (long, with dashes)
  const isUsername = !query.includes('-') && query.length < 32;

  if (isUsername) {
    // Search by username
    const peerId = getPeerIdByUsername(query.toLowerCase());
    
    if (!peerId) {
      return NextResponse.json({ 
        found: false, 
        type: "username",
        message: "User not found" 
      });
    }

    const peer = getPeer(peerId);
    if (!peer) {
      return NextResponse.json({ 
        found: false, 
        type: "username",
        message: "User not found" 
      });
    }

    return NextResponse.json({
      found: true,
      type: "username",
      peerId: peer.peerId,
      alias: peer.alias,
      publicKey: peer.publicKey,
      online: !!peer.socketId,
    });
  } else {
    // Search by peer ID
    const peer = getPeer(query);
    if (!peer) {
      return NextResponse.json({ 
        found: false, 
        type: "peerId",
        message: "User not found" 
      });
    }

    return NextResponse.json({
      found: true,
      type: "peerId",
      peerId: peer.peerId,
      alias: peer.alias,
      publicKey: peer.publicKey,
      online: !!peer.socketId,
    });
  }
}
