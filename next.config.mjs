/** @type {import('next').NextConfig} */
const nextConfig = {
  async headers() {
    return [
      {
        // Let the widget be embedded from any storefront.
        source: "/widget.js",
        headers: [
          { key: "Access-Control-Allow-Origin", value: "*" },
          { key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=86400" },
        ],
      },
    ];
  },
};

export default nextConfig;
