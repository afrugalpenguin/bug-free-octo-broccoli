import type { MetadataRoute } from 'next';

// This is what lets it go on a phone's home screen and open like an app.
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: 'Food Diary',
    short_name: 'Food Diary',
    start_url: '/',
    display: 'standalone',
    background_color: '#FAF7F2',
    theme_color: '#2C2416',
    icons: [
      { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
  };
}
