/** @type {import('next').NextConfig} */
const nextConfig = {
  // A self-contained server for the Docker image (see Dockerfile)
  output: "standalone",
  async redirects() {
    return [
      // the cities page was "Generate" while only those who generate could open it
      { source: "/generate", destination: "/cities", permanent: true },
    ];
  },
};

export default nextConfig;
