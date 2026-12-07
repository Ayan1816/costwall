import type { MetadataRoute } from "next";
import { cacheLife } from "next/cache";

const SITE_URL = "https://costwall.vercel.app";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  "use cache";
  cacheLife("days");

  return [
    {
      url: SITE_URL,
      lastModified: new Date(),
      changeFrequency: "hourly",
      priority: 1,
    },
  ];
}
