import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactCompiler: true,
  // PGlite ships its own WebAssembly and data files, which the bundler must
  // leave alone.
  serverExternalPackages: ['@electric-sql/pglite'],
};

export default nextConfig;
