/** @type {import('next').NextConfig} */

// Sent with every response. None of these change how the site looks or works.
const baseSecurityHeaders = [
  // A response is never reinterpreted as another type (an uploaded photo can never run as a script).
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  // Other sites only learn the origin of a link that was clicked here, not the path.
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  // The site uses none of these browser features, so nothing embedded in it can ask for them either.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(), usb=()' },
];

// The organizer screens must not be embeddable in another site (clickjacking). COOP "same-origin-allow-popups" is what
// Firebase recommends for Google sign-in in a popup: the popup can still report back, and the page stays isolated from
// other windows (it also removes the "window.closed would be blocked" console warning).
const adminSecurityHeaders = [
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Content-Security-Policy', value: "frame-ancestors 'none'" },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
];

// The edit link of a submitted project is a secret in the URL. These keep it out of search engines, caches and the
// Referer header of any link followed from the page.
const editLinkHeaders = [
  { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
  { key: 'Cache-Control', value: 'no-store' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
];

const nextConfig = {
  transpilePackages: ['lucide-react'],
  images: {
    // Qualities used by image-gallery.tsx / image-marquee.tsx (plus the 75 default)
    qualities: [75, 80, 85, 90],
  },
  // Lets a phone on the LAN load dev JS/HMR (dev-only, no effect on production)
  allowedDevOrigins: ['192.168.1.186'],
  // /admin has no page of its own: send it to the first section (a real 307, before any page renders).
  async redirects() {
    return [{ source: '/admin', destination: '/admin/speakers', permanent: false }];
  },
  async headers() {
    return [
      { source: '/:path*', headers: baseSecurityHeaders },
      { source: '/admin/:path*', headers: adminSecurityHeaders },
      { source: '/submit/edit/:path*', headers: editLinkHeaders },
    ];
  },
  experimental: {
    agentUpgrade: 'security',
  },
};

module.exports = nextConfig;
