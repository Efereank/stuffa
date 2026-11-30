import { notFound } from 'next/navigation';
import { headers } from 'next/headers';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createClient } from '@/lib/supabase/server';
import SiteHeader from '@/components/layout/SiteHeader';
import SiteFooter from '@/components/layout/Footer';
import PurchaseFlow from '@/components/purchase/PurchaseFlow';
import { getEventUrl } from '@/lib/urls';
import type { ConsumptionProduct, EventDetail, PaymentConfig } from '@/lib/types';

export const dynamic = 'force-dynamic';

async function getExchangeRate(supabase: SupabaseClient): Promise<number> {
  try {
    const { data } = await supabase
      .rpc('get_current_exchange_rate')
      .single<{ rate: number; updated_at: string }>();

    if (data?.rate && data.rate > 0) return data.rate;
  } catch (err) {
    console.error('[comprar] exchange rate fetch failed', err);
  }

  // Fallback por si Supabase falla
  return 40;
}

export default async function PurchasePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;

  const supabase = await createClient();

  // Las cuatro consultas son independientes: se lanzan en paralelo para
  // evitar una cascada de 4 round-trips a Supabase.
  const [eventResult, methodsResult, exchangeRate, productsResult] =
    await Promise.all([
      supabase.rpc('get_event_by_slug', { p_slug: slug }).single<EventDetail>(),
      supabase.rpc('get_active_payment_methods').single<PaymentConfig[]>(),
      getExchangeRate(supabase),
      supabase.rpc('get_event_consumption_products', {
        p_event_slug: slug,
      }),
    ]);

  const event = eventResult.data;

  if (!event || !event.ticket_types || event.ticket_types.length === 0) {
    notFound();
  }

  const methodsData = methodsResult.data;

  const methods: PaymentConfig[] = Array.isArray(methodsData)
    ? methodsData
    : [];

  const productsData = productsResult.data;

  const consumptionProducts: ConsumptionProduct[] = Array.isArray(productsData)
    ? productsData
    : [];

  const eventUrl = getEventUrl(event.slug);

  const host =
    (await headers()).get('host')?.split(':')[0]?.toLowerCase() ?? '';
  const ticketHost =
    process.env.NEXT_PUBLIC_TICKET_HOST?.trim().toLowerCase() ??
    'ticket.stuffaeventos.com';
  const isTicketHost = host === ticketHost || host === 'ticket.localhost';

  return (
    <>
      {!isTicketHost && <SiteHeader />}

      <main className={isTicketHost ? 'pt-8 sm:pt-10' : 'pt-24 sm:pt-28'}>
        <div className="mx-auto max-w-4xl px-4 pb-16 sm:px-6 lg:px-8">
          <a
            href={eventUrl}
            className="mb-6 inline-flex items-center gap-1 text-xs text-white/50 transition hover:text-white sm:text-sm"
          >
            ← Volver al evento
          </a>

          <PurchaseFlow
            event={event}
            eventUrl={eventUrl}
            paymentMethods={methods}
            exchangeRate={exchangeRate}
            consumptionProducts={consumptionProducts}
          />
        </div>
      </main>

      {!isTicketHost && <SiteFooter />}
    </>
  );
}
