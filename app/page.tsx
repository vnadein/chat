"use client";

import { MessengerProvider, useMessenger } from "@/lib/messenger-store";
import { MessengerLayout } from "@/components/messenger/messenger-layout";
import { Onboarding } from "@/components/messenger/onboarding";

function App() {
  const { initialized, myIdentity, pendingUsername } = useMessenger();
  // Show MessengerLayout only if initialized AND identity is set
  // pendingUsername means registration is in progress (awaiting key confirmation)
  return (initialized && myIdentity && !pendingUsername) ? <MessengerLayout /> : <Onboarding />;
}

export default function Page() {
  return (
    <MessengerProvider>
      <App />
    </MessengerProvider>
  );
}
