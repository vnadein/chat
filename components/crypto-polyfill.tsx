"use client"

import { useEffect, useState } from "react"

export function CryptoPolyfill({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    // Check if crypto.subtle is available (requires HTTPS or localhost)
    if (typeof window !== "undefined" && !window.crypto?.subtle) {
      // Try to get it from the global scope (some browsers expose it differently)
      const globalCrypto = window.crypto || (window as unknown as { msCrypto?: Crypto }).msCrypto
      
      if (globalCrypto?.subtle) {
        // Polyfill: assign subtle to window.crypto
        Object.defineProperty(window.crypto, "subtle", {
          value: globalCrypto.subtle,
          writable: false,
          configurable: false,
        })
        setReady(true)
      } else {
        // Web Crypto API is not available - likely insecure context (HTTP + non-localhost)
        setError(
          "Web Crypto API is not available. " +
          "This app requires HTTPS or localhost to function. " +
          "Please access via https:// or use localhost for development."
        )
      }
    } else {
      setReady(true)
    }
  }, [])

  if (error) {
    return (
      <div style={{
        padding: "2rem",
        maxWidth: "600px",
        margin: "2rem auto",
        fontFamily: "system-ui, sans-serif",
      }}>
        <h1 style={{ color: "#e53e3e", marginBottom: "1rem" }}>
          Security Error
        </h1>
        <p style={{ marginBottom: "1rem", lineHeight: 1.6 }}>
          {error}
        </p>
        <div style={{
          background: "#f7fafc",
          border: "1px solid #e2e8f0",
          borderRadius: "8px",
          padding: "1rem",
          fontSize: "0.875rem",
        }}>
          <p><strong>For development:</strong></p>
          <ul style={{ marginTop: "0.5rem", paddingLeft: "1.5rem" }}>
            <li>Use <code>http://localhost:3000</code> instead of IP address</li>
            <li>Or set up HTTPS with a local certificate</li>
          </ul>
          <p style={{ marginTop: "0.5rem" }}><strong>For production:</strong></p>
          <ul style={{ marginTop: "0.5rem", paddingLeft: "1.5rem" }}>
            <li>Deploy behind a reverse proxy with SSL (nginx + Let&apos;s Encrypt)</li>
          </ul>
        </div>
      </div>
    )
  }

  if (!ready) return null

  return <>{children}</>
}
