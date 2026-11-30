import { createPublicClient } from '@/lib/supabase/public';
import SiteHeader from '@/components/layout/SiteHeader';
import Hero from '@/components/landing/Hero';
import EventsSection from '@/components/landing/EventsSection';
import ExperienceSection from '@/components/landing/ExperienceSection';
import ContactSection from '@/components/landing/ContactSection';
import type { EventSummary } from '@/lib/types';
import Footer from '@/components/layout/Footer';

// La landing es pública: se sirve desde el CDN y se revalida cada 30s.
export const revalidate = 30;

export default async function HomePage() {
  const supabase = createPublicClient();

  const { data } = await supabase
    .rpc('get_upcoming_events', { p_limit: 6 })
    .returns<EventSummary[]>();

  const events: EventSummary[] = Array.isArray(data) ? data : [];

  return (
    <>
      <SiteHeader />

        <main className="relative bg-black">
        <Hero />
        <EventsSection events={events} />
        <ExperienceSection />
        <ContactSection />
      </main>

      <Footer />
    </>
  );
}