import { NextRequest, NextResponse } from "next/server";
import { addContact, getContacts, removeContact, getPeer } from "@/lib/database";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const ownerPeerId = searchParams.get("ownerPeerId");

  if (!ownerPeerId) {
    return NextResponse.json({ error: "Missing ownerPeerId" }, { status: 400 });
  }

  const contacts = getContacts(ownerPeerId);
  
  // Enrich with online status
  const contactsWithStatus = contacts.map((c: any) => {
    const peer = getPeer(c.contactPeerId);
    return {
      peerId: c.contactPeerId,
      alias: c.contactAlias || c.alias,
      publicKey: c.contactPublicKey,
      online: !!peer?.socketId,
      lastSeen: peer?.lastSeen,
    };
  });

  return NextResponse.json({ contacts: contactsWithStatus });
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  const { ownerPeerId, contactPeerId, contactAlias, contactPublicKey } = body;

  if (!ownerPeerId || !contactPeerId) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }

  try {
    addContact(ownerPeerId, {
      peerId: contactPeerId,
      alias: contactAlias || contactPeerId,
      publicKey: contactPublicKey || "",
    });

    return NextResponse.json({ success: true });
  } catch (error: any) {
    if (error.message?.includes("UNIQUE constraint")) {
      return NextResponse.json({ error: "Contact already exists" }, { status: 409 });
    }
    return NextResponse.json({ error: "Failed to add contact" }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const body = await request.json();
  const { ownerPeerId, contactPeerId } = body;

  if (!ownerPeerId || !contactPeerId) {
    return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
  }

  try {
    removeContact(ownerPeerId, contactPeerId);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    return NextResponse.json({ error: "Failed to remove contact" }, { status: 500 });
  }
}
