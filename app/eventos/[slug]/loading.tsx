import SiteHeader from '@/components/layout/SiteHeader';

export default function Loading() {
  return (
    <>
      <SiteHeader />

      <main className="pt-24 sm:pt-28">
        <div className="mx-auto max-w-4xl px-4 pb-16 sm:px-6 lg:px-8">
          {/* Volver a eventos */}
          <div className="mb-6 h-4 w-32 animate-pulse rounded bg-white/10" />

          {/* Cover */}
          <div className="aspect-[16/10] w-full animate-pulse rounded-2xl border border-red-950/60 bg-white/[0.04]" />

          {/* Info del evento */}
          <div className="mt-8 space-y-4">
            <div className="h-3 w-48 animate-pulse rounded bg-white/10" />
            <div className="h-9 w-3/4 animate-pulse rounded bg-white/10 sm:h-12" />
            <div className="h-4 w-full animate-pulse rounded bg-white/5" />
            <div className="h-4 w-2/3 animate-pulse rounded bg-white/5" />

            <div className="flex flex-wrap gap-2 pt-2">
              <div className="h-8 w-28 animate-pulse rounded-full bg-white/5" />
              <div className="h-8 w-24 animate-pulse rounded-full bg-white/5" />
              <div className="h-8 w-32 animate-pulse rounded-full bg-white/5" />
            </div>
          </div>

          {/* Entradas */}
          <div className="mt-10">
            <div className="h-5 w-24 animate-pulse rounded bg-white/10" />
            <div className="mt-4 h-56 animate-pulse rounded-2xl border border-red-950/60 bg-white/[0.03]" />
          </div>
        </div>
      </main>
    </>
  );
}
