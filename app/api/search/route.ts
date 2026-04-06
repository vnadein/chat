import { NextRequest, NextResponse } from "next/server";
import { searchPeers, getAllPeers } from "@/lib/database";

export async function GET(request: NextRequest) {
  const query = request.nextUrl.searchParams.get("q")?.trim();
  
  if (!query || query.length < 2) {
    return NextResponse.json({ peers: [] });
  }

  const results = searchPeers(query, 20);
  const allPeers = getAllPeers();
  
  console.log(`[search] Query: "${query}", Found: ${results.length}, Total in DB: ${allPeers.length}`);
  if (results.length === 0) {
    console.log(`[search] All peers in DB:`, allPeers.map(p => ({ peerId: p.peerId.slice(0, 16) + '...', alias: p.alias })));
  }
  
  return NextResponse.json({
    peers: results.map(p => ({
      peerId: p.peerId,
      alias: p.alias,
      online: p.socketId !== null,
      lastSeen: p.lastSeen,
    })),
  });
}
