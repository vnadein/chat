import { NextRequest, NextResponse } from "next/server";
import { removeContact } from "@/lib/database";

export async function POST(request: NextRequest) {
  try {
    const { ownerPeerId, contactPeerId } = await request.json();
    if (!ownerPeerId || !contactPeerId) {
      return NextResponse.json({ error: "Missing parameters" }, { status: 400 });
    }
    removeContact(ownerPeerId, contactPeerId);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
