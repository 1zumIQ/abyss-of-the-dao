import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  typescript: {
    tsconfigPath: './tsconfig.next.json',
  },
  turbopack: {
    // The parent checkout has its own lockfile, so pin Turbopack to this worktree.
    resolveAlias: {
      // Turbopack does not resolve this package's style-only export from CSS.
      'tw-animate-css': './node_modules/tw-animate-css/dist/tw-animate.css',
    },
    root: projectRoot,
  },
};

export default nextConfig;
