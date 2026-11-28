import FeaturedSpeakers from '@/components/featured-speakers';
import { getFeaturedSpeakers } from '@/lib/speakers';

/** Server wrapper: resolves which speakers are live right now and hands them to the client UI. */
export default async function FeaturedSpeakersSection() {
    const speakers = await getFeaturedSpeakers();
    return <FeaturedSpeakers speakers={speakers} />;
}
