import { fileURLToPath } from 'node:url';

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // Trace from the monorepo root so the standalone server includes workspace packages
  outputFileTracingRoot: fileURLToPath(new URL('../../', import.meta.url)),
  // argon2 is a native module: load it from node_modules at runtime instead of bundling it
  serverExternalPackages: ['argon2'],
};

export default nextConfig;
