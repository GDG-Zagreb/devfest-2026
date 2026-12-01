"use client";

import Image from "next/image";
import { Building2 } from "lucide-react";

type Sponsor = {
  name: string;
  logo: string;
  /** Without a website the card is shown but not clickable. */
  website?: string;
  /** Shown after all the others (the rest are sorted alphabetically). */
  last?: boolean;
};

export default function Sponsors() {
  // Card height - change this value to adjust all card heights
  const CARD_HEIGHT = "h-[200px]";

  const sponsors: Sponsor[] = [
    {
      name: "Ah-studio",
      logo: "/sponsors/2026/ah-studio-logo.svg",
      website: "https://ah-studio.net",
      last: true,
    },
    {
      name: "Playoff",
      logo: "/sponsors/2026/playoff-logo.svg",
      website: "https://theplayoff.app/",
    },
    {
      name: "SciPly",
      logo: "/sponsors/2026/sciply-logo.png",
      website: "https://sciply.com/",
    },
    { name: "TechStreams", logo: "/sponsors/2026/TechStreamsLogo.png" },
  ].sort(
    (a: Sponsor, b: Sponsor) =>
      Number(a.last ?? false) - Number(b.last ?? false) ||
      a.name.localeCompare(b.name),
  );

  // Helper function to determine grid columns based on sponsor count
  const getGridColumns = () => {
    const totalItems =
      sponsors.length +
      (sponsors.length < 3 ? Math.min(2, 3 - sponsors.length) : 0);
    if (totalItems === 1) return "grid-cols-1";
    if (totalItems === 2) return "grid-cols-1 md:grid-cols-2";
    // Four fit in one row on a wide screen; three columns would leave one card alone on a second row.
    if (totalItems === 4) return "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4";
    return "grid-cols-1 md:grid-cols-2 lg:grid-cols-3";
  };

  return (
    <section className="py-16">
      <div className="w-full max-w-[1020px] mx-auto space-y-6">
        {/* Header */}
        <div className="text-center space-y-1">
          <h2 className="text-xs md:text-sm uppercase tracking-widest font-semibold text-gray-500 dark:text-gray-500">
            Sponsors in 2026
          </h2>
          <p className="text-sm text-gray-600 dark:text-gray-400">
            Thank you to our amazing sponsors who make DevFest possible
          </p>
        </div>

        {/* Sponsor Grid */}
        <div className={`grid ${getGridColumns()} gap-4`}>
          {sponsors.map((sponsor) => {
            const content = (
              <div
                className={`group relative bg-white dark:bg-gray-200 rounded-2xl p-6 border border-gray-200 dark:border-gray-100 hover:border-gray-400 transition-colors flex items-center justify-center ${CARD_HEIGHT}`}
              >
                {/* The width cap keeps every logo the size it has in a four-column row, so a wide wordmark does not grow to
                    fill a full-width card on a phone. */}
                <div className="relative w-full max-w-[200px] h-24 flex items-center justify-center">
                  <Image
                    src={sponsor.logo}
                    alt={`${sponsor.name} logo`}
                    fill
                    className="object-contain p-4"
                    sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                  />
                </div>
              </div>
            );

            // If website is provided, wrap in link
            if (sponsor.website) {
              return (
                <a
                  key={sponsor.name}
                  href={sponsor.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block"
                >
                  {content}
                </a>
              );
            }

            // Otherwise, just render the card
            return <div key={sponsor.name}>{content}</div>;
          })}

          {/* Add CTA cards if we have less than 3 sponsors */}
          {sponsors.length < 3 && (
            <>
              {Array.from({ length: Math.min(2, 3 - sponsors.length) }).map(
                (_, index) => (
                  <a key={`cta-${index}`} href="#sponsors" className="block">
                    <div
                      className={`group relative rounded-2xl p-6 border-2 border-dashed border-gray-300 dark:border-gray-700 hover:border-accent-blue/60 transition-colors flex items-center justify-center ${CARD_HEIGHT}`}
                    >
                      <div className="text-center space-y-2">
                        <Building2 className="w-8 h-8 text-gray-500 dark:text-gray-500 mx-auto" />
                        <p className="text-sm font-semibold text-gray-700 dark:text-gray-300">
                          Become a Sponsor
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-500">
                          Join us at DevFest 2026
                        </p>
                      </div>
                    </div>
                  </a>
                ),
              )}
            </>
          )}
        </div>
      </div>
    </section>
  );
}
