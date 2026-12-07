import type { MetadataRoute } from "next";

const SITE_URL = "https://costwall.vercel.app";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/api/", "/embed/"],
    },
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
