import { ImageResponse } from "next/og";

export const alt = "CostWall — Solana Whale Cost-Basis Observatory";
export const size = {
  width: 1200,
  height: 630,
};
export const contentType = "image/png";

const LEFT_WALL_BARS = [44, 72, 118, 92, 60];
const RIGHT_WALL_BARS = [54, 88, 132, 98, 48];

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
          padding: "46px 56px 38px 56px",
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
            paddingBottom: "20px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "14px" }}>
            <div
              style={{
                width: "34px",
                height: "34px",
                borderRadius: "4px",
                border: "1px solid #28313E",
                backgroundColor: "#10141B",
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "center",
                gap: "3px",
                padding: "6px 5px",
              }}
            >
              <div style={{ width: "5px", height: "11px", backgroundColor: "#10B981" }} />
              <div style={{ width: "5px", height: "20px", backgroundColor: "#F59E0B" }} />
              <div style={{ width: "5px", height: "15px", backgroundColor: "#EF4444" }} />
            </div>
            <span
              style={{
                fontSize: "30px",
                fontWeight: 600,
                letterSpacing: "-0.02em",
                color: "#F4F1EA",
              }}
            >
              CostWall
            </span>
            <div
              style={{
                width: "1px",
                height: "20px",
                backgroundColor: "#28313E",
                marginLeft: "4px",
                marginRight: "4px",
              }}
            />
            <span
              style={{
                fontSize: "14px",
                letterSpacing: "0.18em",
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
              padding: "7px 14px",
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

        {/* Center Hero + Schematic Cost-Basis Wall Visual */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "44px",
            flex: 1,
            paddingTop: "24px",
            paddingBottom: "24px",
          }}
        >
          {/* Left Copy Column */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              width: "560px",
              gap: "18px",
            }}
          >
            <div
              style={{
                fontSize: "48px",
                fontWeight: 600,
                lineHeight: 1.08,
                letterSpacing: "-0.025em",
                color: "#F4F1EA",
                display: "flex",
                flexDirection: "column",
              }}
            >
              <span>Where Solana&apos;s top-40</span>
              <span>whales actually bought.</span>
            </div>

            <div
              style={{
                fontSize: "20px",
                lineHeight: 1.45,
                color: "#8B95A5",
              }}
            >
              Strip LP pools, burn addresses, and CEX vaults to expose in-profit
              dump overhang, underwater breakeven resistance walls, and personal
              wallet positioning.
            </div>

            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "12px",
                marginTop: "6px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  border: "1px solid rgba(16,185,129,0.35)",
                  backgroundColor: "rgba(16,185,129,0.10)",
                  padding: "7px 12px",
                  borderRadius: "4px",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#34D399",
                }}
              >
                <span>In-Profit Overhang</span>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  border: "1px solid rgba(245,158,11,0.4)",
                  backgroundColor: "rgba(245,158,11,0.10)",
                  padding: "7px 12px",
                  borderRadius: "4px",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#FBBF24",
                }}
              >
                <span>Wallet Overlay</span>
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  border: "1px solid rgba(239,68,68,0.35)",
                  backgroundColor: "rgba(239,68,68,0.10)",
                  padding: "7px 12px",
                  borderRadius: "4px",
                  fontSize: "13px",
                  fontWeight: 600,
                  color: "#F87171",
                }}
              >
                <span>Underwater Wall</span>
              </div>
            </div>
          </div>

          {/* Right Structural Cost-Basis Wall Panel */}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "space-between",
              width: "484px",
              height: "310px",
              backgroundColor: "#10141B",
              border: "1px solid #1D232C",
              borderRadius: "8px",
              padding: "22px 24px",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: "11px",
                letterSpacing: "0.14em",
                textTransform: "uppercase",
              }}
            >
              <span style={{ color: "#10B981", fontWeight: 600 }}>
                Bought Below Spot
              </span>
              <span
                style={{
                  color: "#F59E0B",
                  border: "1px solid rgba(245,158,11,0.5)",
                  backgroundColor: "#151B24",
                  padding: "3px 10px",
                  borderRadius: "3px",
                  fontWeight: 700,
                }}
              >
                SPOT
              </span>
              <span style={{ color: "#EF4444", fontWeight: 600 }}>
                Bought Above Spot
              </span>
            </div>

            {/* Schematic Dual-Zone Histogram */}
            <div
              style={{
                display: "flex",
                alignItems: "flex-end",
                justifyContent: "space-between",
                height: "190px",
                borderBottom: "1px solid #28313E",
                paddingTop: "12px",
                paddingBottom: "0px",
                gap: "8px",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "flex-end",
                  gap: "8px",
                  flex: 1,
                }}
              >
                {LEFT_WALL_BARS.map((h, i) => (
                  <div
                    key={`l-${i}`}
                    style={{
                      flex: 1,
                      height: `${h}px`,
                      backgroundColor: "#10B981",
                      opacity: 0.78,
                      borderTop: "3px solid #34D399",
                      borderTopLeftRadius: "2px",
                      borderTopRightRadius: "2px",
                    }}
                  />
                ))}
              </div>

              {/* Vertical Spot Divider */}
              <div
                style={{
                  width: "2px",
                  height: "178px",
                  backgroundColor: "#F59E0B",
                  marginLeft: "4px",
                  marginRight: "4px",
                }}
              />

              <div
                style={{
                  display: "flex",
                  alignItems: "flex-end",
                  gap: "8px",
                  flex: 1,
                }}
              >
                {RIGHT_WALL_BARS.map((h, i) => (
                  <div
                    key={`r-${i}`}
                    style={{
                      flex: 1,
                      height: `${h}px`,
                      backgroundColor: "#EF4444",
                      opacity: 0.78,
                      borderTop: "3px solid #F87171",
                      borderTopLeftRadius: "2px",
                      borderTopRightRadius: "2px",
                    }}
                  />
                ))}
              </div>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: "12px",
                color: "#8B95A5",
              }}
            >
              <span>In-Profit Dump Overhang</span>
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
            paddingTop: "18px",
            fontSize: "15px",
            color: "#8B95A5",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: "10px" }}>
            <div
              style={{
                width: "18px",
                height: "18px",
                borderRadius: "9999px",
                backgroundColor: "#8DC63F",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <div
                style={{
                  width: "6px",
                  height: "6px",
                  borderRadius: "9999px",
                  backgroundColor: "#1A2E05",
                }}
              />
            </div>
            <span style={{ color: "#F4F1EA", fontWeight: 600 }}>
              Data powered by CoinGecko
            </span>
          </div>

          <span style={{ color: "#CBD5E1", letterSpacing: "0.04em" }}>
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
