import { ImageResponse } from "next/og";

export const alt = "CostWall — Solana Whale Cost-Basis Observatory";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "1200px",
          height: "630px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          backgroundColor: "#090B0E",
          color: "#F4F1EA",
          borderTop: "6px solid #F59E0B",
          padding: "48px 64px 40px 64px",
          fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, sans-serif",
        }}
      >
        {/* Top Editorial Masthead */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottom: "1px solid #1D232C",
            paddingBottom: "22px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "16px" }}>
            <span
              style={{
                fontSize: "34px",
                fontWeight: 700,
                letterSpacing: "-0.025em",
                color: "#F4F1EA",
              }}
            >
              CostWall
            </span>
            <div
              style={{
                width: "1px",
                height: "22px",
                backgroundColor: "#28313E",
              }}
            />
            <span
              style={{
                fontSize: "14px",
                letterSpacing: "0.2em",
                textTransform: "uppercase",
                color: "#8B95A5",
              }}
            >
              Solana Whale Cost-Basis Observatory
            </span>
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "8px",
              border: "1px solid #28313E",
              backgroundColor: "#10141B",
              borderRadius: "4px",
              padding: "8px 14px",
              fontSize: "13px",
              letterSpacing: "0.12em",
              textTransform: "uppercase",
              color: "#CBD5E1",
            }}
          >
            <div
              style={{
                width: "8px",
                height: "8px",
                borderRadius: "9999px",
                backgroundColor: "#10B981",
              }}
            />
            <span>Solana Mainnet · Live Onchain</span>
          </div>
        </div>

        {/* Center Editorial Typographic Hero */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            flex: 1,
            gap: "24px",
            paddingTop: "20px",
            paddingBottom: "20px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
            <div
              style={{
                width: "28px",
                height: "2px",
                backgroundColor: "#F59E0B",
              }}
            />
            <span
              style={{
                fontSize: "13px",
                fontWeight: 600,
                letterSpacing: "0.22em",
                textTransform: "uppercase",
                color: "#FBBF24",
              }}
            >
              Onchain Supply Structure · Zero Mock Data
            </span>
          </div>

          <div
            style={{
              display: "flex",
              flexDirection: "column",
              fontSize: "62px",
              fontWeight: 600,
              lineHeight: 1.06,
              letterSpacing: "-0.03em",
              color: "#F4F1EA",
            }}
          >
            <span>Where Solana&apos;s top-40</span>
            <span>whales actually bought.</span>
          </div>

          <div
            style={{
              display: "flex",
              fontSize: "22px",
              lineHeight: 1.48,
              color: "#94A3B8",
              maxWidth: "940px",
            }}
          >
            Strip LP pools, burn addresses, and CEX vaults to map real in-profit
            dump overhang, underwater breakeven resistance walls, and personal
            wallet positioning.
          </div>

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "14px",
              marginTop: "6px",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "9px",
                border: "1px solid rgba(16,185,129,0.35)",
                backgroundColor: "rgba(16,185,129,0.08)",
                padding: "8px 14px",
                borderRadius: "4px",
                fontSize: "14px",
                fontWeight: 600,
                color: "#34D399",
              }}
            >
              <div
                style={{
                  width: "7px",
                  height: "7px",
                  borderRadius: "9999px",
                  backgroundColor: "#10B981",
                }}
              />
              <span>In-Profit Dump Overhang</span>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "9px",
                border: "1px solid rgba(245,158,11,0.4)",
                backgroundColor: "rgba(245,158,11,0.08)",
                padding: "8px 14px",
                borderRadius: "4px",
                fontSize: "14px",
                fontWeight: 600,
                color: "#FBBF24",
              }}
            >
              <div
                style={{
                  width: "7px",
                  height: "7px",
                  borderRadius: "9999px",
                  backgroundColor: "#F59E0B",
                }}
              />
              <span>Wallet Entry Benchmark</span>
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "9px",
                border: "1px solid rgba(239,68,68,0.35)",
                backgroundColor: "rgba(239,68,68,0.08)",
                padding: "8px 14px",
                borderRadius: "4px",
                fontSize: "14px",
                fontWeight: 600,
                color: "#F87171",
              }}
            >
              <div
                style={{
                  width: "7px",
                  height: "7px",
                  borderRadius: "9999px",
                  backgroundColor: "#EF4444",
                }}
              />
              <span>Underwater Breakeven Resistance</span>
            </div>
          </div>
        </div>

        {/* Bottom Attribution Strip */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            borderTop: "1px solid #1D232C",
            paddingTop: "20px",
            fontSize: "16px",
            color: "#8B95A5",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <span style={{ color: "#F4F1EA", fontWeight: 600 }}>
              Data powered by CoinGecko
            </span>
          </div>

          <span
            style={{
              color: "#CBD5E1",
              fontWeight: 500,
              letterSpacing: "0.04em",
            }}
          >
            costwall.vercel.app
          </span>
        </div>
      </div>
    ),
    {
      ...size,
    }
  );
}
