import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['jsdom', 'unpdf', '@mozilla/readability'],
  images: {
    unoptimized: true,
  },
  turbopack: {
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
};

export default nextConfig;
