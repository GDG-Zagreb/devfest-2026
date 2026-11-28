import FeaturedSpeakersSection from '@/components/featured-speakers-section';
import HomePage from '@/components/home-page';

// Speaker visibility can change over time (publishAt / unpublishAt), so the landing page is
// re-rendered at most once a minute instead of being frozen at build time.
export const revalidate = 60;

export default function Page() {
    return <HomePage featuredSpeakers={<FeaturedSpeakersSection />} />;
}
