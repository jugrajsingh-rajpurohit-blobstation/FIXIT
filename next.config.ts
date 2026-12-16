import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['jsdom', 'unpdf', '@mozilla/readability'],
  outputFileTracingIncludes: {
    '/': ['supabase/migrations/*.sql'],
    '/sections': ['supabase/migrations/*.sql'],
    '/sections/[sectionId]': ['supabase/migrations/*.sql'],
    '/devices/[deviceId]': ['supabase/migrations/*.sql'],
  },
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
